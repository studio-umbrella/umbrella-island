use rodio::{Decoder, OutputStream, Sink};
use serde_json::json;
use std::collections::VecDeque;
use std::io::{self, Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

struct StreamRing {
    buf: VecDeque<u8>,
    eof: bool,
    aborted: bool,
}

/// Non-seekable continuous live HTTP byte stream reader with a tiny 48 KB initial lookback
/// so Symphonia's MP3 format probe can seek within the opening header and then stream infinitely!
struct LiveHttpByteStream {
    inner: Arc<(Mutex<StreamRing>, Condvar)>,
    head_probe: Vec<u8>,
    pos: u64,
    probing_phase: bool,
}

impl LiveHttpByteStream {
    fn new(inner: Arc<(Mutex<StreamRing>, Condvar)>) -> Self {
        Self {
            inner,
            head_probe: Vec::with_capacity(65_536),
            pos: 0,
            probing_phase: true,
        }
    }
}

impl Read for LiveHttpByteStream {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if out.is_empty() {
            return Ok(0);
        }

        // Replay already-buffered opening bytes if Symphonia seeked back during header probe
        if (self.pos as usize) < self.head_probe.len() {
            let avail = self.head_probe.len() - (self.pos as usize);
            let n = out.len().min(avail);
            let start = self.pos as usize;
            out[..n].copy_from_slice(&self.head_probe[start..start + n]);
            self.pos += n as u64;
            return Ok(n);
        }

        // Once we read past 64 KB, Symphonia is safely inside steady-state frame decoding — drop probe cache
        if self.probing_phase && self.pos >= 65_536 {
            self.probing_phase = false;
            self.head_probe.clear();
            self.head_probe.shrink_to_fit();
        }

        let (lock, cvar) = &*self.inner;
        let mut ring = lock.lock().unwrap();
        loop {
            if ring.aborted {
                return Ok(0);
            }
            if !ring.buf.is_empty() {
                let n = out.len().min(ring.buf.len());
                let (s1, s2) = ring.buf.as_slices();
                if n <= s1.len() {
                    out[..n].copy_from_slice(&s1[..n]);
                } else {
                    let first = s1.len();
                    out[..first].copy_from_slice(s1);
                    out[first..n].copy_from_slice(&s2[..n - first]);
                }
                ring.buf.drain(..n);
                cvar.notify_all();

                if self.probing_phase {
                    self.head_probe.extend_from_slice(&out[..n]);
                }
                self.pos += n as u64;
                return Ok(n);
            }
            if ring.eof {
                return Ok(0);
            }
            ring = cvar.wait(ring).unwrap();
        }
    }
}

impl Seek for LiveHttpByteStream {
    fn seek(&mut self, style: SeekFrom) -> io::Result<u64> {
        if !self.probing_phase {
            return Err(io::Error::new(
                io::ErrorKind::Unsupported,
                "live stream is non-seekable",
            ));
        }
        let target: i64 = match style {
            SeekFrom::Start(p) => p as i64,
            SeekFrom::Current(off) => (self.pos as i64) + off,
            SeekFrom::End(_) => {
                return Err(io::Error::new(
                    io::ErrorKind::Unsupported,
                    "live stream has unbounded end",
                ))
            }
        };
        if target < 0 || (target as usize) > self.head_probe.len() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "seek outside probe window",
            ));
        }
        self.pos = target as u64;
        Ok(self.pos)
    }
}

enum RadioCmd {
    Play {
        url: String,
        session_id: u64,
        app: AppHandle,
    },
    SetVolume(f32),
    Stop,
}

pub struct NativeRadioPlayer {
    tx: std::sync::mpsc::Sender<RadioCmd>,
    gen: Arc<AtomicU64>,
    vol_bits: Arc<AtomicU32>,
}

impl NativeRadioPlayer {
    pub fn new(http_client: reqwest::Client) -> Self {
        let (tx, rx) = std::sync::mpsc::channel::<RadioCmd>();
        let gen = Arc::new(AtomicU64::new(0));
        let vol_bits = Arc::new(AtomicU32::new((0.15_f32).to_bits()));

        let gen_worker = gen.clone();
        let vol_worker = vol_bits.clone();

        std::thread::Builder::new()
            .name("umbrella-native-radio".into())
            .spawn(move || {
                run_audio_thread(rx, http_client, gen_worker, vol_worker);
            })
            .expect("failed to spawn native radio thread");

        Self { tx, gen, vol_bits }
    }

    pub fn play(&self, app: AppHandle, url: String, session_id: u64, initial_gain: f32) {
        self.vol_bits
            .store(initial_gain.clamp(0.0, 1.0).to_bits(), Ordering::SeqCst);
        self.gen.fetch_add(1, Ordering::SeqCst);
        let _ = self.tx.send(RadioCmd::Play {
            url,
            session_id,
            app,
        });
    }

    pub fn set_volume(&self, gain: f32) {
        let clamped = gain.clamp(0.0, 1.0);
        self.vol_bits.store(clamped.to_bits(), Ordering::SeqCst);
        let _ = self.tx.send(RadioCmd::SetVolume(clamped));
    }

    pub fn stop(&self) {
        self.gen.fetch_add(1, Ordering::SeqCst);
        let _ = self.tx.send(RadioCmd::Stop);
    }
}

fn run_audio_thread(
    rx: std::sync::mpsc::Receiver<RadioCmd>,
    http_client: reqwest::Client,
    gen: Arc<AtomicU64>,
    vol_bits: Arc<AtomicU32>,
) {
    let mut _stream_opt: Option<OutputStream> = None;
    let mut stream_handle_opt = None;
    let mut active_sink: Option<Arc<Sink>> = None;
    let mut active_ring: Option<Arc<(Mutex<StreamRing>, Condvar)>> = None;

    let abort_ring = |ring_opt: &mut Option<Arc<(Mutex<StreamRing>, Condvar)>>| {
        if let Some(pair) = ring_opt.take() {
            let (lock, cvar) = &*pair;
            if let Ok(mut g) = lock.lock() {
                g.aborted = true;
                g.buf.clear();
            }
            cvar.notify_all();
        }
    };

    while let Ok(cmd) = rx.recv() {
        match cmd {
            RadioCmd::Stop => {
                abort_ring(&mut active_ring);
                if let Some(sink) = active_sink.take() {
                    sink.stop();
                }
            }
            RadioCmd::SetVolume(v) => {
                if let Some(ref sink) = active_sink {
                    sink.set_volume(v);
                }
            }
            RadioCmd::Play {
                url,
                session_id,
                app,
            } => {
                abort_ring(&mut active_ring);
                if let Some(sink) = active_sink.take() {
                    sink.stop();
                }

                // Lazily initialize WASAPI output stream once and keep it alive for instant switching
                if stream_handle_opt.is_none() {
                    match OutputStream::try_default() {
                        Ok((os, handle)) => {
                            _stream_opt = Some(os);
                            stream_handle_opt = Some(handle);
                        }
                        Err(e) => {
                            let _ = app.emit(
                                "radio:error",
                                json!({ "sessionId": session_id, "error": format!("WASAPI init: {e}") }),
                            );
                            continue;
                        }
                    }
                }

                let Some(ref handle) = stream_handle_opt else {
                    continue;
                };
                let Ok(sink) = Sink::try_new(handle) else {
                    let _ = app.emit(
                        "radio:error",
                        json!({ "sessionId": session_id, "error": "Failed to create audio sink" }),
                    );
                    continue;
                };

                let cur_vol = f32::from_bits(vol_bits.load(Ordering::SeqCst));
                sink.set_volume(cur_vol);
                let arc_sink = Arc::new(sink);

                let pair = Arc::new((
                    Mutex::new(StreamRing {
                        buf: VecDeque::with_capacity(512 * 1024),
                        eof: false,
                        aborted: false,
                    }),
                    Condvar::new(),
                ));
                active_ring = Some(pair.clone());
                active_sink = Some(arc_sink.clone());

                let my_gen = gen.load(Ordering::SeqCst);
                let gen_net = gen.clone();
                let client_c = http_client.clone();
                let pair_net = pair.clone();
                let app_net = app.clone();
                let prebuffered_flag = Arc::new(AtomicBool::new(false));
                let prebuf_net = prebuffered_flag.clone();

                // Spawn continuous network pump on Tokio reactor (1 persistent HTTP connection, auto-reconnect on drop)
                tauri::async_runtime::spawn(async move {
                    use futures_util::StreamExt;
                    let mut retries = 0u32;

                    while gen_net.load(Ordering::SeqCst) == my_gen {
                        let resp = match client_c.get(&url).send().await {
                            Ok(r) if r.status().is_success() => {
                                retries = 0;
                                r
                            }
                            Ok(r) => {
                                let (lock, cvar) = &*pair_net;
                                if let Ok(mut g) = lock.lock() {
                                    g.eof = true;
                                }
                                cvar.notify_all();
                                let _ = app_net.emit(
                                    "radio:error",
                                    json!({ "sessionId": session_id, "error": format!("HTTP {}", r.status().as_u16()) }),
                                );
                                return;
                            }
                            Err(e) => {
                                retries += 1;
                                if retries >= 3 {
                                    let (lock, cvar) = &*pair_net;
                                    if let Ok(mut g) = lock.lock() {
                                        g.eof = true;
                                    }
                                    cvar.notify_all();
                                    let _ = app_net.emit(
                                        "radio:error",
                                        json!({ "sessionId": session_id, "error": format!("{e}") }),
                                    );
                                    return;
                                }
                                tokio::time::sleep(Duration::from_millis(450)).await;
                                continue;
                            }
                        };

                        let mut byte_stream = resp.bytes_stream();
                        while gen_net.load(Ordering::SeqCst) == my_gen {
                            let piece =
                                tokio::time::timeout(Duration::from_secs(12), byte_stream.next())
                                    .await;
                            match piece {
                                Ok(Some(Ok(chunk))) => {
                                    let (lock, cvar) = &*pair_net;
                                    let mut g = lock.lock().unwrap();
                                    if g.aborted {
                                        return;
                                    }
                                    // Backpressure cap at 1.5 MB (~95s of 128kbps audio) so RAM stays tiny
                                    while g.buf.len() > 1_572_864 && !g.aborted {
                                        g = cvar
                                            .wait_timeout(g, Duration::from_millis(200))
                                            .unwrap()
                                            .0;
                                    }
                                    if g.aborted {
                                        return;
                                    }
                                    g.buf.extend(&chunk);
                                    if g.buf.len() >= 40_960 {
                                        prebuf_net.store(true, Ordering::SeqCst);
                                    }
                                    cvar.notify_all();
                                }
                                _ => break,
                            }
                        }
                        if gen_net.load(Ordering::SeqCst) != my_gen {
                            return;
                        }
                        tokio::time::sleep(Duration::from_millis(250)).await;
                    }
                });

                // Decode & feed WASAPI sink on a dedicated OS decoder thread so `rx` responds to volume/stop in 0ms!
                let pair_dec = pair.clone();
                let gen_dec = gen.clone();
                let app_dec = app.clone();
                let vol_dec = vol_bits.clone();

                std::thread::Builder::new()
                    .name("umbrella-mp3-decoder".into())
                    .spawn(move || {
                        // Wait briefly for initial 40 KB prebuffer (~1.8s jitter cushion) so stream never underruns
                        let deadline = std::time::Instant::now() + Duration::from_millis(6500);
                        while !prebuffered_flag.load(Ordering::SeqCst) {
                            if gen_dec.load(Ordering::SeqCst) != my_gen
                                || std::time::Instant::now() >= deadline
                            {
                                break;
                            }
                            let (lock, _) = &*pair_dec;
                            if let Ok(g) = lock.lock() {
                                if g.aborted || g.eof {
                                    break;
                                }
                            }
                            std::thread::sleep(Duration::from_millis(25));
                        }

                        if gen_dec.load(Ordering::SeqCst) != my_gen {
                            arc_sink.stop();
                            return;
                        }

                        let reader = LiveHttpByteStream::new(pair_dec.clone());
                        match Decoder::new_mp3(reader) {
                            Ok(source) => {
                                let v = f32::from_bits(vol_dec.load(Ordering::SeqCst));
                                arc_sink.set_volume(v);
                                arc_sink.append(source);
                                let _ = app_dec.emit(
                                    "radio:live",
                                    json!({ "sessionId": session_id }),
                                );
                            }
                            Err(e) => {
                                let _ = app_dec.emit(
                                    "radio:error",
                                    json!({
                                        "sessionId": session_id,
                                        "error": format!("MP3 decode: {e}"),
                                    }),
                                );
                            }
                        }
                    })
                    .ok();
            }
        }
    }
}
