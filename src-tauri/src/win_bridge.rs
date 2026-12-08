use base64::Engine;
use image::{DynamicImage, ImageFormat, RgbaImage};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::Cursor;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

use windows::core::{HSTRING, PCWSTR, PWSTR};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession,
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};
use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};
use windows::Win32::Foundation::{FILETIME, HANDLE, HGLOBAL, HWND, POINT, RECT};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE, DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_DONOTROUND,
};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    GetMonitorInfoW, GetPixel, MonitorFromWindow, ReleaseDC, SelectObject, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, MONITORINFO, MONITOR_DEFAULTTONEAREST, SRCCOPY,
};
use windows::Win32::Media::Audio::Endpoints::{IAudioEndpointVolume, IAudioMeterInformation};
use windows::Win32::Media::Audio::{
    eConsole, eMultimedia, eRender, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IDataObject, CLSCTX_ALL,
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_MULTITHREADED,
};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardSequenceNumber,
    IsClipboardFormatAvailable, OpenClipboard, SetClipboardData,
};
use windows::Win32::System::Memory::{
    GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE,
};
use windows::Win32::System::Ole::{OleInitialize, OleUninitialize, DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
};
use windows::Win32::System::SystemInformation::{
    GetSystemTimeAsFileTime, GlobalMemoryStatusEx, MEMORYSTATUSEX,
};
use windows::Win32::System::Threading::{GetCurrentThreadId, GetSystemTimes};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, keybd_event, KEYEVENTF_KEYUP, VK_ESCAPE, VK_LBUTTON, VK_MEDIA_NEXT_TRACK,
    VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK, VK_RBUTTON, VK_RETURN, VK_SPACE,
};
use windows::Win32::UI::Shell::{
    BHID_DataObject, FileOpenDialog, IFileOpenDialog, ILCreateFromPathW, ILFree, IShellItem,
    SHCreateItemFromParsingName, SHDoDragDrop, SHOpenFolderAndSelectItems, ShellExecuteW,
    FOS_ALLOWMULTISELECT, FOS_FILEMUSTEXIST, FOS_PATHMUSTEXIST, SIGDN_FILESYSPATH,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
    GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed, SetWindowLongPtrW, SetWindowPos,
    ShowWindow, GWL_EXSTYLE, GWL_STYLE, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SW_HIDE, SW_SHOWNA, SW_SHOWNORMAL, WS_CAPTION, WS_EX_LAYERED, WS_EX_TOOLWINDOW,
    WS_EX_TRANSPARENT, WS_THICKFRAME,
};

#[link(name = "user32")]
extern "system" {
    fn LockWorkStation() -> i32;
    fn AttachThreadInput(idAttach: u32, idAttachTo: u32, fAttach: i32) -> i32;
}

#[link(name = "shell32")]
extern "system" {
    fn SHQueryUserNotificationState(pquns: *mut i32) -> i32;
}

#[link(name = "kernel32")]
extern "system" {
    fn SetThreadExecutionState(esFlags: u32) -> u32;
}

const ES_CONTINUOUS: u32 = 0x8000_0000;
const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;
const ES_DISPLAY_REQUIRED: u32 = 0x0000_0002;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct HitRegion {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShelfFile {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub is_directory: bool,
    pub ext: String,
    pub preview: Option<String>,
}

pub struct BridgeShared {
    pub hwnd_raw: Mutex<isize>,
    pub hit_regions: Mutex<Vec<HitRegion>>,
    pub last_prox: Mutex<(i32, i32, bool, bool)>,
    pub force_interactive: AtomicBool,
    pub ignore_mouse: AtomicBool,
    pub capturing_screenshot: AtomicBool,
    pub manual_hidden: AtomicBool,
    pub auto_hide_fullscreen: AtomicBool,
    pub game_fullscreen: AtomicBool,
    pub keep_awake: AtomicBool,
    pub eyedropper_active: AtomicBool,
    pub cmd_tx: std::sync::mpsc::Sender<Value>,
}

impl BridgeShared {
    pub fn new(cmd_tx: std::sync::mpsc::Sender<Value>) -> Self {
        Self {
            hwnd_raw: Mutex::new(0),
            hit_regions: Mutex::new(vec![HitRegion {
                x: 210.0,
                y: 6.0,
                width: 180.0,
                height: 42.0,
            }]),
            last_prox: Mutex::new((-99_999, -99_999, false, false)),
            force_interactive: AtomicBool::new(false),
            ignore_mouse: AtomicBool::new(true),
            capturing_screenshot: AtomicBool::new(false),
            manual_hidden: AtomicBool::new(false),
            auto_hide_fullscreen: AtomicBool::new(true),
            game_fullscreen: AtomicBool::new(false),
            keep_awake: AtomicBool::new(false),
            eyedropper_active: AtomicBool::new(false),
            cmd_tx,
        }
    }

    pub fn is_effectively_hidden(&self) -> bool {
        if self.eyedropper_active.load(Ordering::SeqCst) {
            return false;
        }
        self.manual_hidden.load(Ordering::SeqCst)
            || (self.auto_hide_fullscreen.load(Ordering::SeqCst)
                && self.game_fullscreen.load(Ordering::SeqCst))
    }

    pub fn emit_visibility(&self, app: &AppHandle) {
        let manual = self.manual_hidden.load(Ordering::SeqCst);
        let game = self.game_fullscreen.load(Ordering::SeqCst)
            && self.auto_hide_fullscreen.load(Ordering::SeqCst);
        let _ = app.emit(
            "bridge:visibility",
            json!({
                "manualHidden": manual,
                "gameFullscreen": game,
                "effectiveHidden": manual || game,
            }),
        );
    }

    pub fn set_hwnd(&self, hwnd: HWND) {
        if let Ok(mut g) = self.hwnd_raw.lock() {
            *g = hwnd.0 as isize;
        }
        unsafe {
            // Keep DWM hardware composition + per-pixel alpha intact!
            // Never set DWMNCRP_DISABLED (which triggers the legacy Windows Basic non-client frame).
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let _ = SetWindowLongPtrW(
                hwnd,
                GWL_EXSTYLE,
                ex | (WS_EX_LAYERED.0 as isize)
                    | (WS_EX_TRANSPARENT.0 as isize)
                    | (WS_EX_TOOLWINDOW.0 as isize),
            );
            // Suppress any 1px Windows 11 DWM border or outer rectangle rounding around the transparent canvas
            let border_none: u32 = DWMWA_COLOR_NONE;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                &border_none as *const _ as *const _,
                std::mem::size_of_val(&border_none) as u32,
            );
            let corner = DWMWCP_DONOTROUND;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner as *const _ as *const _,
                std::mem::size_of_val(&corner) as u32,
            );
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }

    pub fn get_hwnd(&self) -> Option<HWND> {
        let raw = self.hwnd_raw.lock().ok().map(|g| *g).unwrap_or(0);
        if raw == 0 {
            None
        } else {
            Some(HWND(raw as *mut _))
        }
    }

    pub fn apply_ignore_mouse(&self, ignore: bool) {
        let prev = self.ignore_mouse.swap(ignore, Ordering::SeqCst);
        if prev == ignore {
            return;
        }
        if let Some(hwnd) = self.get_hwnd() {
            unsafe {
                let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                let next = if ignore {
                    ex | (WS_EX_LAYERED.0 as isize) | (WS_EX_TRANSPARENT.0 as isize)
                } else {
                    (ex | (WS_EX_LAYERED.0 as isize)) & !(WS_EX_TRANSPARENT.0 as isize)
                };
                let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next);
            }
        }
    }

    pub fn sync_passthrough_now(&self, app: &AppHandle) -> bool {
        let Some(hwnd) = self.get_hwnd() else {
            return false;
        };
        if self.is_effectively_hidden() {
            self.apply_ignore_mouse(true);
            return false;
        }
        if self.eyedropper_active.load(Ordering::SeqCst) {
            // During eyedropper sampling, let clicks pass or read globally without Island blocking pixels
            self.apply_ignore_mouse(true);
            return true;
        }
        if self.force_interactive.load(Ordering::SeqCst) {
            self.apply_ignore_mouse(false);
            return true;
        }

        unsafe {
            let mut pt = POINT::default();
            let mut rect = RECT::default();
            if GetCursorPos(&mut pt).is_err() || GetWindowRect(hwnd, &mut rect).is_err() {
                return false;
            }

            let dpi = GetDpiForWindow(hwnd);
            let scale = if dpi > 0 { dpi as f64 / 96.0 } else { 1.0 };
            let win_w = (rect.right - rect.left) as f64 / scale;
            let win_h = (rect.bottom - rect.top) as f64 / scale;
            let lx = (pt.x - rect.left) as f64 / scale;
            let ly = (pt.y - rect.top) as f64 / scale;

            if lx < -40.0 || lx > win_w + 40.0 || ly < -20.0 || ly > win_h + 40.0 {
                self.apply_ignore_mouse(true);
                return false;
            }

            let left_down = (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0;
            let regions = self
                .hit_regions
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default();

            let mut inside = false;
            let mut near_island = false;
            for r in &regions {
                if lx >= r.x - 8.0
                    && lx <= r.x + r.width + 8.0
                    && ly >= r.y - 6.0
                    && ly <= r.y + r.height + 8.0
                {
                    inside = true;
                }
                if lx >= r.x - 72.0
                    && lx <= r.x + r.width + 72.0
                    && ly >= r.y - 45.0
                    && ly <= r.y + r.height + 72.0
                {
                    near_island = true;
                }
            }

            let primary = regions.first().cloned().unwrap_or(HitRegion {
                x: 210.0,
                y: 6.0,
                width: 180.0,
                height: 42.0,
            });
            let in_drag_wake = left_down
                && lx >= primary.x - 65.0
                && lx <= primary.x + primary.width + 65.0
                && ly >= 0.0
                && ly <= (primary.y + primary.height + 34.0).max(68.0);

            let should_capture = inside || in_drag_wake;
            self.apply_ignore_mouse(!should_capture);

            if near_island || in_drag_wake {
                let mut should_emit = true;
                if let Ok(mut lp) = self.last_prox.lock() {
                    let next_sig = (pt.x, pt.y, left_down, in_drag_wake);
                    if *lp == next_sig {
                        should_emit = false;
                    } else {
                        *lp = next_sig;
                    }
                }
                if should_emit {
                    let _ = app.emit(
                        "bridge:proximity",
                        json!({
                            "lx": lx,
                            "ly": ly,
                            "leftDown": left_down,
                            "inDragWakeZone": in_drag_wake,
                        }),
                    );
                }
            }
            near_island || should_capture
        }
    }
}

struct AudioBind {
    dev_id: String,
    vol: IAudioEndpointVolume,
    meter: IAudioMeterInformation,
    meter2: Option<IAudioMeterInformation>,
}

unsafe fn bind_default_audio() -> Option<AudioBind> {
    let enumerator: IMMDeviceEnumerator =
        CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
    let device: IMMDevice = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
    let raw_id: PWSTR = device.GetId().ok()?;
    let dev_id = raw_id.to_string().unwrap_or_default();
    CoTaskMemFree(Some(raw_id.0 as *const _));

    let vol: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).ok()?;
    let meter: IAudioMeterInformation = device.Activate(CLSCTX_ALL, None).ok()?;

    let meter2 = enumerator
        .GetDefaultAudioEndpoint(eRender, eMultimedia)
        .ok()
        .and_then(|mm| mm.Activate::<IAudioMeterInformation>(CLSCTX_ALL, None).ok());

    Some(AudioBind {
        dev_id,
        vol,
        meter,
        meter2,
    })
}

unsafe fn current_default_audio_id() -> Option<String> {
    let enumerator: IMMDeviceEnumerator =
        CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
    let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
    let raw_id: PWSTR = device.GetId().ok()?;
    let s = raw_id.to_string().unwrap_or_default();
    CoTaskMemFree(Some(raw_id.0 as *const _));
    Some(s)
}

pub fn start_background_workers(
    app: AppHandle,
    shared: Arc<BridgeShared>,
    cmd_rx: std::sync::mpsc::Receiver<Value>,
) {
    // 1. High-precision 60Hz Cursor + Audio + Clipboard + System Telemetry worker
    let app_fast = app.clone();
    let shared_fast = shared.clone();
    std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);

        let mut audio_bind = bind_default_audio();
        let mut last_vol: i32 = -1;
        let mut last_mute: Option<bool> = None;
        let mut last_sent_peak: f32 = -1.0;
        let mut last_clip_seq: u32 = 0;
        let mut last_clip_text = String::new();
        let mut was_near = false;
        let mut last_audio_emit = Instant::now() - Duration::from_millis(100);

        let mut prev_idle: u64 = 0;
        let mut prev_kernel: u64 = 0;
        let mut prev_user: u64 = 0;
        let mut last_telemetry = Instant::now() - Duration::from_secs(5);
        let mut last_clip_check = Instant::now();
        let mut last_fs_check = Instant::now() - Duration::from_secs(2);
        let mut applied_awake: Option<bool> = None;
        let mut eyedropper_was_active = false;
        let mut eyedropper_armed = false;
        let mut last_eye_pt = (-99_999i32, -99_999i32);
        let mut last_eye_hex = String::from("#8B5CF6");

        loop {
            // Keep-Awake (Caffeine) execution state sync on persistent OS thread
            let want_awake = shared_fast.keep_awake.load(Ordering::SeqCst);
            if applied_awake != Some(want_awake) {
                applied_awake = Some(want_awake);
                let flags = if want_awake {
                    ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
                } else {
                    ES_CONTINUOUS
                };
                let _ = SetThreadExecutionState(flags);
            }

            // Live 60Hz Screen Color Eyedropper
            let eye_on = shared_fast.eyedropper_active.load(Ordering::SeqCst);
            if eye_on {
                if !eyedropper_was_active {
                    eyedropper_was_active = true;
                    eyedropper_armed = false;
                    last_eye_pt = (-99_999, -99_999);
                }
                let ldown = (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0;
                let rdown = (GetAsyncKeyState(VK_RBUTTON.0 as i32) as u16 & 0x8000) != 0;
                let esc = (GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8000) != 0;
                let enter = (GetAsyncKeyState(VK_RETURN.0 as i32) as u16 & 0x8000) != 0;
                let space = (GetAsyncKeyState(VK_SPACE.0 as i32) as u16 & 0x8000) != 0;

                if !ldown {
                    eyedropper_armed = true;
                }

                let mut pt = POINT::default();
                if GetCursorPos(&mut pt).is_ok() && (pt.x, pt.y) != last_eye_pt {
                    last_eye_pt = (pt.x, pt.y);
                    let hdc = GetDC(HWND::default());
                    if !hdc.is_invalid() {
                        let col = GetPixel(hdc, pt.x, pt.y);
                        let _ = ReleaseDC(HWND::default(), hdc);
                        if col.0 != 0xFFFF_FFFF {
                            let r = (col.0 & 0xFF) as u8;
                            let g = ((col.0 >> 8) & 0xFF) as u8;
                            let b = ((col.0 >> 16) & 0xFF) as u8;
                            last_eye_hex = format!("#{:02X}{:02X}{:02X}", r, g, b);
                            let _ = app_fast.emit(
                                "bridge:eyedropper",
                                json!({
                                    "active": true,
                                    "hex": last_eye_hex,
                                    "r": r,
                                    "g": g,
                                    "b": b,
                                    "x": pt.x,
                                    "y": pt.y,
                                }),
                            );
                        }
                    }
                }

                if esc || rdown {
                    shared_fast.eyedropper_active.store(false, Ordering::SeqCst);
                    eyedropper_was_active = false;
                    let _ = app_fast.emit(
                        "bridge:eyedropper",
                        json!({ "active": false, "picked": false, "hex": last_eye_hex }),
                    );
                } else if eyedropper_armed && (ldown || enter || space) {
                    shared_fast.eyedropper_active.store(false, Ordering::SeqCst);
                    eyedropper_was_active = false;
                    write_clipboard_text(&last_eye_hex);
                    let _ = app_fast.emit(
                        "bridge:eyedropper",
                        json!({ "active": false, "picked": true, "hex": last_eye_hex }),
                    );
                }
            } else if eyedropper_was_active {
                eyedropper_was_active = false;
            }

            // Fullscreen Game / Video Auto-Hide Detection (~450ms cadence)
            if last_fs_check.elapsed() >= Duration::from_millis(450) {
                last_fs_check = Instant::now();
                let is_fs = if shared_fast.auto_hide_fullscreen.load(Ordering::SeqCst) {
                    if let Some(hwnd) = shared_fast.get_hwnd() {
                        detect_fullscreen_game_or_app(hwnd)
                    } else {
                        false
                    }
                } else {
                    false
                };
                let prev_fs = shared_fast.game_fullscreen.swap(is_fs, Ordering::SeqCst);
                if prev_fs != is_fs {
                    if is_fs {
                        shared_fast.apply_ignore_mouse(true);
                    }
                    shared_fast.emit_visibility(&app_fast);
                }
            }

            let near = shared_fast.sync_passthrough_now(&app_fast);
            if was_near && !near {
                if let Ok(mut lp) = shared_fast.last_prox.lock() {
                    *lp = (-99_999, -99_999, false, false);
                }
                // Send one final far proximity packet so magnet offset resets cleanly
                let _ = app_fast.emit(
                    "bridge:proximity",
                    json!({ "lx": -500.0, "ly": -500.0, "leftDown": false, "inDragWakeZone": false }),
                );
            }
            was_near = near;

            // Read CoreAudio volume & stereo peaks (~30Hz cadence so we don't spam IPC at 60Hz)
            let mut is_silent = last_sent_peak <= 0.0;
            if last_audio_emit.elapsed() >= Duration::from_millis(30) {
                last_audio_emit = Instant::now();
                let mut cur_vol = if last_vol >= 0 { last_vol } else { 50 };
                let mut cur_mute = last_mute.unwrap_or(false);
                let mut peak = 0.0f32;
                let mut left = 0.0f32;
                let mut right = 0.0f32;

                if let Some(ref ab) = audio_bind {
                    if let (Ok(lvl), Ok(m)) = (ab.vol.GetMasterVolumeLevelScalar(), ab.vol.GetMute()) {
                        cur_vol = (lvl.clamp(0.0, 1.0) * 100.0).round() as i32;
                        cur_mute = m.as_bool();
                    } else {
                        audio_bind = bind_default_audio();
                    }

                    if let Some(ref ab2) = audio_bind {
                        if let Ok(p) = ab2.meter.GetPeakValue() {
                            peak = p;
                            if let Ok(ch) = ab2.meter.GetMeteringChannelCount() {
                                if ch >= 2 {
                                    let mut vals = vec![0.0f32; ch as usize];
                                    if ab2.meter.GetChannelsPeakValues(&mut vals).is_ok() {
                                        left = vals[0];
                                        right = vals[1];
                                    }
                                } else {
                                    left = p;
                                    right = p;
                                }
                            }
                        }
                        if peak < 0.002 {
                            if let Some(ref m2) = ab2.meter2 {
                                if let Ok(p2) = m2.GetPeakValue() {
                                    if p2 > peak {
                                        peak = p2;
                                        if let Ok(ch2) = m2.GetMeteringChannelCount() {
                                            if ch2 >= 2 {
                                                let mut vals2 = vec![0.0f32; ch2 as usize];
                                                if m2.GetChannelsPeakValues(&mut vals2).is_ok() {
                                                    left = vals2[0];
                                                    right = vals2[1];
                                                }
                                            } else {
                                                left = p2;
                                                right = p2;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                let vol_changed = last_vol != -1 && (cur_vol != last_vol || Some(cur_mute) != last_mute);
                is_silent = peak < 0.003;
                let clean_peak = if is_silent { 0.0 } else { (peak * 1000.0).round() / 1000.0 };

                if vol_changed || !is_silent || last_sent_peak != 0.0 {
                    last_vol = cur_vol;
                    last_mute = Some(cur_mute);
                    last_sent_peak = clean_peak;
                    let _ = app_fast.emit(
                        "bridge:audio",
                        json!({
                            "volume": cur_vol,
                            "muted": cur_mute,
                            "peak": clean_peak,
                            "leftPeak": if is_silent { 0.0 } else { (left * 1000.0).round() / 1000.0 },
                            "rightPeak": if is_silent { 0.0 } else { (right * 1000.0).round() / 1000.0 },
                            "volChanged": vol_changed,
                        }),
                    );
                } else if last_vol == -1 {
                    last_vol = cur_vol;
                    last_mute = Some(cur_mute);
                }
            }

            // Clipboard sequence check every ~650ms (zero alloc unless sequence changed)
            if last_clip_check.elapsed() >= Duration::from_millis(650) {
                last_clip_check = Instant::now();
                let seq = GetClipboardSequenceNumber();
                if seq != last_clip_seq {
                    last_clip_seq = seq;
                    if let Some(txt) = read_clipboard_text_bounded(4000) {
                        let trimmed = txt.trim().to_string();
                        if !trimmed.is_empty() && trimmed != last_clip_text {
                            let is_first = last_clip_text.is_empty();
                            last_clip_text = trimmed.clone();
                            let _ = app_fast.emit(
                                "bridge:clipboard",
                                json!({ "text": trimmed, "silent": is_first }),
                            );
                        }
                    }
                }
            }

            // System + Privacy + Audio device switch check every ~1600ms
            if last_telemetry.elapsed() >= Duration::from_millis(1600) {
                last_telemetry = Instant::now();
                if let Some(cur_id) = current_default_audio_id() {
                    let need_rebind = match &audio_bind {
                        Some(ab) => ab.dev_id != cur_id,
                        None => true,
                    };
                    if need_rebind {
                        audio_bind = bind_default_audio();
                    }
                } else if audio_bind.is_none() {
                    audio_bind = bind_default_audio();
                }

                let sys = read_system_snapshot(&mut prev_idle, &mut prev_kernel, &mut prev_user);
                let privacy = read_privacy_snapshot();
                let _ = app_fast.emit("bridge:telemetry", json!({ "sys": sys, "privacy": privacy }));
            }

            // Responsive 16ms (~60Hz) when near Island, 30ms when music plays, 45ms when idle
            let sleep_ms = if near {
                16
            } else if !is_silent {
                30
            } else {
                45
            };
            std::thread::sleep(Duration::from_millis(sleep_ms));
        }
    });

    // 2. Dedicated WinRT GSMTC Media Poller + Command Executor OS Thread (never blocks Tokio!)
    std::thread::spawn(move || {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let mut manager: Option<GlobalSystemMediaTransportControlsSessionManager> =
            GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                .ok()
                .and_then(|op| op.get().ok());
        let mut cached_key = String::new();
        let mut cached_art: Option<String> = None;
        let mut had_active_media = false;
        let mut last_poll = Instant::now() - Duration::from_secs(2);

        loop {
            let wait = Duration::from_millis(650).saturating_sub(last_poll.elapsed());
            match cmd_rx.recv_timeout(wait) {
                Ok(cmd_val) => {
                    let mut touched_media = false;
                    let first_cmd = cmd_val.get("cmd").and_then(|v| v.as_str()).unwrap_or("");
                    if first_cmd.starts_with("media_") {
                        touched_media = true;
                    }
                    handle_bridge_command(first_cmd, &cmd_val, manager.as_ref());

                    while let Ok(extra) = cmd_rx.try_recv() {
                        let c = extra.get("cmd").and_then(|v| v.as_str()).unwrap_or("");
                        if c.starts_with("media_") {
                            touched_media = true;
                        }
                        handle_bridge_command(c, &extra, manager.as_ref());
                    }

                    if touched_media {
                        std::thread::sleep(Duration::from_millis(90));
                        last_poll = Instant::now() - Duration::from_secs(2);
                    }
                }
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            }

            if last_poll.elapsed() >= Duration::from_millis(650) {
                last_poll = Instant::now();
                if manager.is_none() {
                    manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                        .ok()
                        .and_then(|op| op.get().ok());
                }
                let snap = if let Some(ref mgr) = manager {
                    read_media_snapshot(mgr, &mut cached_key, &mut cached_art)
                } else {
                    None
                };
                if snap.is_some() || had_active_media {
                    had_active_media = snap.is_some();
                    let _ = app.emit("bridge:media", snap);
                }
            }
        }
    });
}

fn get_active_session(
    mgr: &GlobalSystemMediaTransportControlsSessionManager,
) -> Option<GlobalSystemMediaTransportControlsSession> {
    mgr.GetCurrentSession().ok()
}

fn read_media_snapshot(
    mgr: &GlobalSystemMediaTransportControlsSessionManager,
    cached_key: &mut String,
    cached_art: &mut Option<String>,
) -> Option<Value> {
    let session = match get_active_session(mgr) {
        Some(s) => s,
        None => {
            cached_key.clear();
            *cached_art = None;
            return None;
        }
    };

    let props = session.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
    let title = props.Title().ok()?.to_string();
    let artist = props.Artist().ok().map(|s| s.to_string()).unwrap_or_default();
    let album = props.AlbumTitle().ok().map(|s| s.to_string()).unwrap_or_default();

    if title.trim().is_empty() && artist.trim().is_empty() {
        cached_key.clear();
        *cached_art = None;
        return None;
    }

    let is_playing = session
        .GetPlaybackInfo()
        .ok()
        .and_then(|p| p.PlaybackStatus().ok())
        .map(|st| st == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
        .unwrap_or(false);

    let (mut pos_sec, dur_sec) = session
        .GetTimelineProperties()
        .ok()
        .map(|tl| {
            let start = tl.StartTime().ok().map(|d| d.Duration as f64 / 10_000_000.0).unwrap_or(0.0);
            let mut p = tl.Position().ok().map(|d| d.Duration as f64 / 10_000_000.0).unwrap_or(0.0) - start;
            let e = tl.EndTime().ok().map(|d| d.Duration as f64 / 10_000_000.0).unwrap_or(0.0) - start;

            // GSMTC only refreshes Position periodically; add UTC wall-clock elapsed since LastUpdatedTime!
            if is_playing {
                if let Ok(last_dt) = tl.LastUpdatedTime() {
                    if last_dt.UniversalTime > 0 {
                        let now_ft = unsafe { GetSystemTimeAsFileTime() };
                        let now_ticks = ((now_ft.dwHighDateTime as i64) << 32)
                            | (now_ft.dwLowDateTime as u32 as i64);
                        let elapsed_sec = (now_ticks - last_dt.UniversalTime) as f64 / 10_000_000.0;
                        if elapsed_sec > 0.0 && elapsed_sec < 3600.0 {
                            p += elapsed_sec;
                        }
                    }
                }
            }
            (p.max(0.0), e.max(0.0))
        })
        .unwrap_or((0.0, 0.0));
    if dur_sec > 0.0 && pos_sec > dur_sec {
        pos_sec = dur_sec;
    }

    let track_key = format!("{}|{}|{}", title, artist, album);
    let mut send_full_art = false;
    if track_key != *cached_key {
        *cached_key = track_key.clone();
        *cached_art = props.Thumbnail().ok().and_then(|t| read_thumbnail_data_url(&t));
        send_full_art = true;
    } else if cached_art.is_none() {
        if let Ok(thumb) = props.Thumbnail() {
            *cached_art = read_thumbnail_data_url(&thumb);
            if cached_art.is_some() {
                send_full_art = true;
            }
        }
    }

    let raw_app = session
        .SourceAppUserModelId()
        .ok()
        .map(|s| s.to_string())
        .unwrap_or_default();
    let app_name = clean_app_name(&raw_app);

    let artwork_payload: Option<&str> = if send_full_art {
        cached_art.as_deref()
    } else if cached_art.is_some() {
        Some("__CACHED__")
    } else {
        None
    };

    Some(json!({
        "trackKey": track_key,
        "title": title,
        "artist": artist,
        "album": album,
        "app": app_name,
        "isPlaying": is_playing,
        "positionSec": (pos_sec * 100.0).round() / 100.0,
        "durationSec": (dur_sec * 100.0).round() / 100.0,
        "artwork": artwork_payload,
    }))
}

fn read_thumbnail_data_url(thumb: &IRandomAccessStreamReference) -> Option<String> {
    let stream = thumb.OpenReadAsync().ok()?.get().ok()?;
    let size = stream.Size().ok()? as usize;
    if size == 0 || size > 6_000_000 {
        return None;
    }
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    reader.LoadAsync(size as u32).ok()?.get().ok()?;
    let mut bytes = vec![0u8; size];
    reader.ReadBytes(&mut bytes).ok()?;

    let mime = if bytes.len() > 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 {
        "image/jpeg"
    } else if bytes.len() > 12 && &bytes[8..10] == b"WE" {
        "image/webp"
    } else {
        "image/png"
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Some(format!("data:{};base64,{}", mime, b64))
}

fn handle_bridge_command(
    cmd: &str,
    val: &Value,
    mgr: Option<&GlobalSystemMediaTransportControlsSessionManager>,
) {
    match cmd {
        "media_play_pause" => {
            let ok = mgr
                .and_then(get_active_session)
                .and_then(|s| s.TryTogglePlayPauseAsync().ok()?.get().ok())
                .unwrap_or(false);
            if !ok {
                send_vk_media(VK_MEDIA_PLAY_PAUSE.0 as u8);
            }
        }
        "media_next" => {
            let ok = mgr
                .and_then(get_active_session)
                .and_then(|s| s.TrySkipNextAsync().ok()?.get().ok())
                .unwrap_or(false);
            if !ok {
                send_vk_media(VK_MEDIA_NEXT_TRACK.0 as u8);
            }
        }
        "media_prev" => {
            let ok = mgr
                .and_then(get_active_session)
                .and_then(|s| s.TrySkipPreviousAsync().ok()?.get().ok())
                .unwrap_or(false);
            if !ok {
                send_vk_media(VK_MEDIA_PREV_TRACK.0 as u8);
            }
        }
        "media_seek" => {
            if let Some(sec) = val.get("positionSec").and_then(|v| v.as_f64()) {
                if let Some(s) = mgr.and_then(get_active_session) {
                    let ticks = (sec.max(0.0) * 10_000_000.0) as i64;
                    let _ = s.TryChangePlaybackPositionAsync(ticks).ok().map(|op| op.get());
                }
            }
        }
        "set_volume" => {
            if let Some(vol) = val.get("volume").and_then(|v| v.as_f64()) {
                unsafe {
                    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                    if let Some(ab) = bind_default_audio() {
                        let scalar = (vol as f32 / 100.0).clamp(0.0, 1.0);
                        let _ = ab.vol.SetMasterVolumeLevelScalar(scalar, std::ptr::null());
                        if scalar > 0.0 {
                            let _ = ab.vol.SetMute(false, std::ptr::null());
                        }
                    }
                }
            }
        }
        "toggle_mute" => unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            if let Some(ab) = bind_default_audio() {
                if let Ok(m) = ab.vol.GetMute() {
                    let _ = ab.vol.SetMute(!m.as_bool(), std::ptr::null());
                }
            }
        },
        "lock_screen" => unsafe {
            let _ = LockWorkStation();
        },
        _ => {}
    }
}

fn send_vk_media(vk: u8) {
    unsafe {
        keybd_event(vk, 0, Default::default(), 0);
        keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
    }
}

fn ft_to_u64(ft: FILETIME) -> u64 {
    ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
}

unsafe fn detect_fullscreen_game_or_app(island_hwnd: HWND) -> bool {
    // 1. DirectX Exclusive Fullscreen / Presentation check via Shell32
    let mut quns: i32 = 0;
    if SHQueryUserNotificationState(&mut quns) == 0 {
        // 3 = QUNS_RUNNING_D3D_FULL_SCREEN, 4 = QUNS_PRESENTATION_MODE
        if quns == 3 || quns == 4 {
            return true;
        }
    }

    // 2. Borderless Fullscreen Games & Fullscreen Video check on Island's monitor
    let fg = GetForegroundWindow();
    if fg.0.is_null() || fg == island_hwnd {
        return false;
    }
    if !IsWindowVisible(fg).as_bool() || IsIconic(fg).as_bool() {
        return false;
    }

    let mut cls_buf = [0u16; 128];
    let cls_len = GetClassNameW(fg, &mut cls_buf) as usize;
    if cls_len > 0 {
        let cls = String::from_utf16_lossy(&cls_buf[..cls_len.min(cls_buf.len())]);
        // Never treat Windows Desktop, Taskbar, Start Menu, Alt-Tab, or Search overlays as games!
        if matches!(
            cls.as_str(),
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "Windows.UI.Core.CoreWindow"
                | "XamlExplorerHostIslandWindow"
                | "ForegroundStaging"
                | "MultitaskingViewFrame"
                | "TaskListThumbnailWnd"
        ) {
            return false;
        }
    }

    let mon_fg = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
    let mon_island = MonitorFromWindow(island_hwnd, MONITOR_DEFAULTTONEAREST);
    if mon_fg.is_invalid() || mon_fg != mon_island {
        return false;
    }

    let mut mi = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let mut wr = RECT::default();
    if !GetMonitorInfoW(mon_fg, &mut mi).as_bool() || GetWindowRect(fg, &mut wr).is_err() {
        return false;
    }

    let covers_monitor = wr.left <= mi.rcMonitor.left
        && wr.top <= mi.rcMonitor.top
        && wr.right >= mi.rcMonitor.right
        && wr.bottom >= mi.rcMonitor.bottom;
    if !covers_monitor {
        return false;
    }

    // Distinguish normal maximized desktop apps (even with auto-hide taskbar) from true fullscreen / borderless games
    let is_zoomed = IsZoomed(fg).as_bool();
    if !is_zoomed {
        return true;
    }

    let style = GetWindowLongPtrW(fg, GWL_STYLE) as u32;
    let is_borderless_popup = (style & WS_CAPTION.0) == 0 && (style & WS_THICKFRAME.0) == 0;
    is_borderless_popup
}

unsafe fn read_system_snapshot(
    prev_idle: &mut u64,
    prev_kernel: &mut u64,
    prev_user: &mut u64,
) -> Value {
    let mut idle_ft = FILETIME::default();
    let mut kernel_ft = FILETIME::default();
    let mut user_ft = FILETIME::default();
    let mut cpu_pct = 0.0;

    if GetSystemTimes(Some(&mut idle_ft), Some(&mut kernel_ft), Some(&mut user_ft)).is_ok() {
        let idle = ft_to_u64(idle_ft);
        let kernel = ft_to_u64(kernel_ft);
        let user = ft_to_u64(user_ft);
        let d_idle = idle.saturating_sub(*prev_idle);
        let d_total = kernel.saturating_sub(*prev_kernel) + user.saturating_sub(*prev_user);
        if *prev_idle > 0 && d_total > 0 {
            cpu_pct = ((1.0 - (d_idle as f64 / d_total as f64)) * 100.0).clamp(0.0, 100.0);
        }
        *prev_idle = idle;
        *prev_kernel = kernel;
        *prev_user = user;
    }

    let mut mem = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    let _ = GlobalMemoryStatusEx(&mut mem);
    let total_gb = (mem.ullTotalPhys as f64 / 1_073_741_824.0 * 10.0).round() / 10.0;
    let used_gb =
        ((mem.ullTotalPhys.saturating_sub(mem.ullAvailPhys)) as f64 / 1_073_741_824.0 * 10.0)
            .round()
            / 10.0;

    let mut pwr = SYSTEM_POWER_STATUS::default();
    let mut has_bat = false;
    let mut bat_pct = 100;
    let mut charging = false;
    if GetSystemPowerStatus(&mut pwr).is_ok() {
        has_bat = (pwr.BatteryFlag & 128) == 0 && pwr.BatteryLifePercent <= 100;
        if has_bat {
            bat_pct = pwr.BatteryLifePercent as i32;
            charging = pwr.ACLineStatus == 1;
        }
    }

    json!({
        "cpu": (cpu_pct * 10.0).round() / 10.0,
        "ramPercent": mem.dwMemoryLoad,
        "ramUsedGb": used_gb,
        "ramTotalGb": total_gb,
        "hasBattery": has_bat,
        "batteryPercent": bat_pct,
        "isCharging": charging,
    })
}

unsafe fn read_privacy_snapshot() -> Value {
    let mic_apps = active_capability_apps("microphone");
    let cam_apps = active_capability_apps("webcam");
    json!({
        "micActive": !mic_apps.is_empty(),
        "micApps": mic_apps,
        "camActive": !cam_apps.is_empty(),
        "camApps": cam_apps,
    })
}

unsafe fn active_capability_apps(cap: &str) -> Vec<String> {
    let mut apps = Vec::new();
    let base = format!(
        "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\{}",
        cap
    );
    check_consent_subkeys(&base, &mut apps);
    check_consent_subkeys(&format!("{}\\NonPackaged", base), &mut apps);
    apps.sort();
    apps.dedup();
    apps
}

unsafe fn check_consent_subkeys(subkey_path: &str, out: &mut Vec<String>) {
    let wpath = HSTRING::from(subkey_path);
    let mut hkey = HKEY::default();
    if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(wpath.as_ptr()), 0, KEY_READ, &mut hkey).is_err() {
        return;
    }

    let mut idx = 0u32;
    let mut name_buf = [0u16; 260];
    loop {
        let mut len = name_buf.len() as u32;
        if RegEnumKeyExW(
            hkey,
            idx,
            PWSTR(name_buf.as_mut_ptr()),
            &mut len,
            None,
            PWSTR::null(),
            None,
            None,
        )
        .is_err()
        {
            break;
        }
        idx += 1;
        let safe_len = (len as usize).min(name_buf.len());
        let child_name = String::from_utf16_lossy(&name_buf[..safe_len]);
        if child_name == "NonPackaged" {
            continue;
        }

        let child_full = format!("{}\\{}", subkey_path, child_name);
        let wchild = HSTRING::from(&child_full);
        let mut hchild = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(wchild.as_ptr()), 0, KEY_READ, &mut hchild)
            .is_ok()
        {
            let val_name = HSTRING::from("LastUsedTimeStop");
            let mut qword_buf = [0u8; 8];
            let mut cb = 8u32;
            if RegQueryValueExW(
                hchild,
                PCWSTR(val_name.as_ptr()),
                None,
                None,
                Some(qword_buf.as_mut_ptr()),
                Some(&mut cb),
            )
            .is_ok()
                && cb == 8
            {
                let stop_ts = u64::from_le_bytes(qword_buf);
                if stop_ts == 0 {
                    out.push(clean_app_name(&child_name));
                }
            }
            let _ = RegCloseKey(hchild);
        }
    }
    let _ = RegCloseKey(hkey);
}

pub fn clean_app_name(raw: &str) -> String {
    if raw.is_empty() {
        return "Система".into();
    }
    let lower = raw.to_lowercase();
    if lower.contains("yandex") {
        return "Яндекс Музыка".into();
    }
    if lower.contains("spotify") {
        return "Spotify".into();
    }
    if lower.contains("chrome") {
        return "Chrome".into();
    }
    if lower.contains("msedge") || lower.contains("edge") {
        return "Edge".into();
    }
    if lower.contains("firefox") {
        return "Firefox".into();
    }
    if lower.contains("telegram") {
        return "Telegram".into();
    }
    if lower.contains("discord") {
        return "Discord".into();
    }
    let last_seg = raw
        .rsplit(['#', '\\', '/', '!'])
        .next()
        .unwrap_or(raw)
        .trim_end_matches(".exe");
    let mut chars = last_seg.chars();
    match chars.next() {
        Some(f) => f.to_uppercase().collect::<String>() + chars.as_str(),
        None => "Приложение".into(),
    }
}

unsafe fn read_clipboard_text_bounded(max_chars: usize) -> Option<String> {
    const CF_UNICODETEXT: u32 = 13;
    if IsClipboardFormatAvailable(CF_UNICODETEXT).is_err() {
        return None;
    }
    if OpenClipboard(HWND::default()).is_err() {
        return None;
    }
    let mut result = None;
    if let Ok(hdata) = GetClipboardData(CF_UNICODETEXT) {
        let hglob = HGLOBAL(hdata.0);
        let byte_size = GlobalSize(hglob);
        if byte_size > 0 && byte_size <= (max_chars + 64) * 2 {
            let ptr = GlobalLock(hglob) as *const u16;
            if !ptr.is_null() {
                let max_u16 = byte_size / 2;
                let slice = std::slice::from_raw_parts(ptr, max_u16);
                let end = slice.iter().position(|&c| c == 0).unwrap_or(max_u16);
                result = Some(String::from_utf16_lossy(&slice[..end]));
                let _ = GlobalUnlock(hglob);
            }
        }
    }
    let _ = CloseClipboard();
    result
}

pub fn write_clipboard_text(text: &str) {
    unsafe {
        const CF_UNICODETEXT: u32 = 13;
        if OpenClipboard(HWND::default()).is_err() {
            return;
        }
        let _ = EmptyClipboard();
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let byte_len = wide.len() * 2;
        if let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, byte_len) {
            let dst = GlobalLock(hmem) as *mut u16;
            if !dst.is_null() {
                std::ptr::copy_nonoverlapping(wide.as_ptr(), dst, wide.len());
                let _ = GlobalUnlock(hmem);
                let _ = SetClipboardData(CF_UNICODETEXT, HANDLE(hmem.0));
            }
        }
        let _ = CloseClipboard();
    }
}

pub fn open_external_url(url: &str) {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return;
    }
    unsafe {
        let op = HSTRING::from("open");
        let target = HSTRING::from(trimmed);
        let _ = ShellExecuteW(
            HWND::default(),
            PCWSTR(op.as_ptr()),
            PCWSTR(target.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
    }
}

pub fn show_in_explorer(file_path: &str) {
    unsafe {
        let w = HSTRING::from(file_path);
        let pidl = ILCreateFromPathW(PCWSTR(w.as_ptr()));
        if !pidl.is_null() {
            let _ = SHOpenFolderAndSelectItems(pidl, None, 0);
            ILFree(Some(pidl));
        }
    }
}

pub fn pick_files_dialog(owner_raw: isize) -> Vec<String> {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let mut picked = Vec::new();
        if let Ok(dlg) = CoCreateInstance::<_, IFileOpenDialog>(&FileOpenDialog, None, CLSCTX_INPROC_SERVER) {
            if let Ok(opts) = dlg.GetOptions() {
                let _ = dlg.SetOptions(opts | FOS_ALLOWMULTISELECT | FOS_FILEMUSTEXIST | FOS_PATHMUSTEXIST);
            }
            let title = HSTRING::from("Добавить файлы на полку Dynamic Island");
            let _ = dlg.SetTitle(PCWSTR(title.as_ptr()));
            let hwnd = if owner_raw == 0 { HWND::default() } else { HWND(owner_raw as *mut _) };
            if dlg.Show(hwnd).is_ok() {
                if let Ok(items) = dlg.GetResults() {
                    let count = items.GetCount().unwrap_or(0);
                    for i in 0..count {
                        if let Ok(item) = items.GetItemAt(i) {
                            if let Ok(pwstr) = item.GetDisplayName(SIGDN_FILESYSPATH) {
                                if let Ok(s) = pwstr.to_string() {
                                    picked.push(s);
                                }
                                CoTaskMemFree(Some(pwstr.0 as *const _));
                            }
                        }
                    }
                }
            }
        }
        CoUninitialize();
        let _ = tx.send(picked);
    });
    rx.recv().unwrap_or_default()
}

pub fn start_native_ole_drag(file_path: String, hwnd_raw: isize) {
    std::thread::spawn(move || unsafe {
        if OleInitialize(None).is_err() {
            return;
        }
        let hwnd = if hwnd_raw == 0 {
            HWND::default()
        } else {
            HWND(hwnd_raw as *mut _)
        };
        let cur_tid = GetCurrentThreadId();
        let win_tid = if hwnd_raw != 0 {
            GetWindowThreadProcessId(hwnd, None)
        } else {
            0
        };
        let attached = if win_tid != 0 && win_tid != cur_tid {
            AttachThreadInput(cur_tid, win_tid, 1) != 0
        } else {
            false
        };

        let wpath = HSTRING::from(&file_path);
        if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(PCWSTR(wpath.as_ptr()), None) {
            if let Ok(data_obj) = item.BindToHandler::<_, IDataObject>(None, &BHID_DataObject) {
                let ok_effects = DROPEFFECT_COPY | DROPEFFECT_MOVE | DROPEFFECT_LINK;
                let _ = SHDoDragDrop(hwnd, &data_obj, None, ok_effects);
            }
        }

        if attached {
            let _ = AttachThreadInput(cur_tid, win_tid, 0);
        }
        OleUninitialize();
    });
}

pub fn inspect_shelf_files(paths: &[String]) -> Vec<ShelfFile> {
    let mut out = Vec::new();
    for fp in paths {
        let p = Path::new(fp);
        let Ok(meta) = std::fs::metadata(p) else {
            continue;
        };
        let name = p
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| fp.clone());
        let ext = p
            .extension()
            .map(|e| format!(".{}", e.to_string_lossy().to_lowercase()))
            .unwrap_or_default();

        let preview = if [".png", ".jpg", ".jpeg", ".webp", ".bmp"].contains(&ext.as_str())
            && meta.len() < 12 * 1024 * 1024
        {
            make_image_thumbnail_data_url(p)
        } else {
            None
        };

        out.push(ShelfFile {
            path: fp.clone(),
            name,
            size: meta.len(),
            is_directory: meta.is_dir(),
            ext,
            preview,
        });
    }
    out
}

fn make_image_thumbnail_data_url(path: &Path) -> Option<String> {
    let img = image::open(path).ok()?;
    let thumb = img.thumbnail(96, 96);
    let mut buf = Cursor::new(Vec::new());
    thumb.write_to(&mut buf, ImageFormat::Png).ok()?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(buf.into_inner());
    Some(format!("data:image/png;base64,{}", b64))
}

pub fn capture_monitor_screenshot(
    shared: &BridgeShared,
    mon_x: i32,
    mon_y: i32,
    mon_w: i32,
    mon_h: i32,
) -> Option<ShelfFile> {
    if shared.capturing_screenshot.swap(true, Ordering::SeqCst) {
        return None;
    }

    let hwnd_opt = shared.get_hwnd();
    unsafe {
        if let Some(hwnd) = hwnd_opt {
            let _ = ShowWindow(hwnd, SW_HIDE);
            std::thread::sleep(Duration::from_millis(120));
        }
    }

    let res = unsafe { capture_rect_gdi(mon_x, mon_y, mon_w.max(640), mon_h.max(480)) };

    unsafe {
        if let Some(hwnd) = hwnd_opt {
            let _ = ShowWindow(hwnd, SW_SHOWNA);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
    shared.capturing_screenshot.store(false, Ordering::SeqCst);

    let out_path = res?;
    inspect_shelf_files(&[out_path]).into_iter().next()
}

unsafe fn capture_rect_gdi(x: i32, y: i32, w: i32, h: i32) -> Option<String> {
    let hdc_screen = GetDC(HWND::default());
    if hdc_screen.is_invalid() {
        return None;
    }
    let hdc_mem = CreateCompatibleDC(hdc_screen);
    let hbm = CreateCompatibleBitmap(hdc_screen, w, h);
    let old = SelectObject(hdc_mem, hbm);

    let ok = BitBlt(hdc_mem, 0, 0, w, h, hdc_screen, x, y, SRCCOPY).is_ok();
    // Must deselect HBITMAP from memory DC BEFORE calling GetDIBits per Win32 GDI spec!
    SelectObject(hdc_mem, old);
    let mut out_file = None;

    if ok {
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: h, // positive bottom-up DIB (100% compatible with GetDIBits)
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let row_bytes = (w as usize) * 4;
        let mut bottom_up_bgra = vec![0u8; row_bytes * (h as usize)];
        let lines = GetDIBits(
            hdc_screen,
            hbm,
            0,
            h as u32,
            Some(bottom_up_bgra.as_mut_ptr() as *mut _),
            &mut bmi,
            DIB_RGB_COLORS,
        );

        if lines > 0 {
            copy_bottom_up_dib_to_clipboard(w, h, &bottom_up_bgra);

            let mut top_down_rgba = Vec::with_capacity(bottom_up_bgra.len());
            for row in bottom_up_bgra.chunks_exact(row_bytes).rev() {
                for px in row.chunks_exact(4) {
                    top_down_rgba.extend_from_slice(&[px[2], px[1], px[0], 255]);
                }
            }
            if let Some(rgba_img) = RgbaImage::from_raw(w as u32, h as u32, top_down_rgba) {
                let dir = std::env::temp_dir().join("UmbrellaIsland");
                let _ = std::fs::create_dir_all(&dir);
                let ms = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_millis())
                    .unwrap_or(0);
                let file_path = dir.join(format!("Snap_{}.png", ms));
                if DynamicImage::ImageRgba8(rgba_img)
                    .save_with_format(&file_path, ImageFormat::Png)
                    .is_ok()
                {
                    out_file = Some(file_path.to_string_lossy().to_string());
                }
            }
        }
    }

    let _ = DeleteObject(hbm);
    let _ = DeleteDC(hdc_mem);
    let _ = ReleaseDC(HWND::default(), hdc_screen);
    out_file
}

unsafe fn copy_bottom_up_dib_to_clipboard(w: i32, h: i32, bottom_up_bgra: &[u8]) {
    const CF_DIB: u32 = 8;
    let header_size = std::mem::size_of::<BITMAPINFOHEADER>();
    let img_bytes = bottom_up_bgra.len();
    let total = header_size + img_bytes;

    if OpenClipboard(HWND::default()).is_err() {
        return;
    }
    let _ = EmptyClipboard();
    if let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, total) {
        let dst = GlobalLock(hmem) as *mut u8;
        if !dst.is_null() {
            let hdr = BITMAPINFOHEADER {
                biSize: header_size as u32,
                biWidth: w,
                biHeight: h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                biSizeImage: img_bytes as u32,
                ..Default::default()
            };
            std::ptr::copy_nonoverlapping(&hdr as *const _ as *const u8, dst, header_size);
            std::ptr::copy_nonoverlapping(bottom_up_bgra.as_ptr(), dst.add(header_size), img_bytes);
            let _ = GlobalUnlock(hmem);
            let _ = SetClipboardData(CF_DIB, HANDLE(hmem.0));
        }
    }
    let _ = CloseClipboard();
}
