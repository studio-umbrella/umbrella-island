use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{ChildStderr, ChildStdout, Command};

const CREATE_NO_WINDOW: u32 = 0x08000000;
const EMBEDDED_AGY_SCRIPT: &str = include_str!("../../native-bridge/agy_agent.py");

#[derive(Default)]
pub struct AiHubState {
    pub active: Mutex<HashMap<String, StreamCancelHandle>>,
    pub cancelled: Mutex<HashSet<String>>,
}

pub struct StreamCancelHandle {
    pub pid: Option<u32>,
    pub join_handle: JoinHandle<()>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalServerProbe {
    pub online: bool,
    pub models: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiProbeResult {
    pub claude_cli: bool,
    pub opencode_cli: bool,
    pub antigravity_sdk: bool,
    pub ollama: LocalServerProbe,
    pub lmstudio: LocalServerProbe,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMsg {
    pub role: String,
    pub content: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamChatPayload {
    pub request_id: String,
    pub prompt: String,
    #[serde(default)]
    pub messages: Vec<ChatMsg>,
    pub backend: String,
    pub api_key: Option<String>,
    pub model: Option<String>,
    pub session_id: Option<String>,
}

struct NativeBins {
    claude_exe: Option<PathBuf>,
    opencode_exe: Option<PathBuf>,
    agy_script: Option<PathBuf>,
    python_exe: String,
    ai_workspace: PathBuf,
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

fn ensure_ai_workspace_and_script() -> (PathBuf, Option<PathBuf>) {
    let base = std::env::temp_dir().join("UmbrellaIsland");
    let ws = base.join("ai-workspace");
    let _ = std::fs::create_dir_all(&ws);

    let extracted_script = base.join("agy_agent.py");
    let need_write = match std::fs::read_to_string(&extracted_script) {
        Ok(existing) => existing != EMBEDDED_AGY_SCRIPT,
        Err(_) => true,
    };
    if need_write {
        let _ = std::fs::write(&extracted_script, EMBEDDED_AGY_SCRIPT);
    }
    let script_opt = extracted_script.exists().then_some(extracted_script);
    (ws, script_opt)
}

fn resolve_native_bins(app: &AppHandle) -> NativeBins {
    let appdata = std::env::var("APPDATA").unwrap_or_default();
    let userprofile = std::env::var("USERPROFILE").unwrap_or_default();
    let npm_root = PathBuf::from(&appdata).join("npm");

    let claude_candidates = [
        npm_root
            .join("node_modules")
            .join("@anthropic-ai")
            .join("claude-code")
            .join("bin")
            .join("claude.exe"),
        PathBuf::from(&userprofile)
            .join(".local")
            .join("bin")
            .join("claude.exe"),
    ];
    let claude_exe = claude_candidates.into_iter().find(|p| p.exists());

    let opencode_candidates = [
        npm_root
            .join("node_modules")
            .join("opencode-ai")
            .join("bin")
            .join("opencode.exe"),
        PathBuf::from(&userprofile)
            .join(".opencode")
            .join("bin")
            .join("opencode.exe"),
    ];
    let opencode_exe = opencode_candidates.into_iter().find(|p| p.exists());

    let (ai_workspace, embedded_agy) = ensure_ai_workspace_and_script();

    let mut agy_candidates = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        agy_candidates.push(res_dir.join("agy_agent.py"));
        agy_candidates.push(res_dir.join("native-bridge").join("agy_agent.py"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        agy_candidates.push(cwd.join("native-bridge").join("agy_agent.py"));
        agy_candidates.push(cwd.join("..").join("native-bridge").join("agy_agent.py"));
    }
    if let Some(emb) = embedded_agy {
        agy_candidates.push(emb);
    }
    let agy_script = agy_candidates.into_iter().find(|p| p.exists());

    let mut python_exe = "python".to_string();
    let local_appdata = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let py_root = PathBuf::from(local_appdata).join("Programs").join("Python");
    if let Ok(entries) = std::fs::read_dir(py_root) {
        let mut dirs: Vec<(u32, PathBuf)> = entries
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                let digits: String = name.chars().filter(|c| c.is_ascii_digit()).collect();
                let ver = digits.parse::<u32>().unwrap_or(0);
                let candidate = e.path().join("python.exe");
                if candidate.exists() {
                    Some((ver, candidate))
                } else {
                    None
                }
            })
            .collect();
        dirs.sort_by(|a, b| b.0.cmp(&a.0));
        if let Some((_, best)) = dirs.into_iter().next() {
            python_exe = best.to_string_lossy().to_string();
        }
    }

    NativeBins {
        claude_exe,
        opencode_exe,
        agy_script,
        python_exe,
        ai_workspace,
    }
}

trait WinCmdExt {
    fn creation_flags_win(&mut self, flags: u32) -> &mut Self;
}

impl WinCmdExt for std::process::Command {
    fn creation_flags_win(&mut self, flags: u32) -> &mut Self {
        use std::os::windows::process::CommandExt;
        self.creation_flags(flags)
    }
}

pub fn kill_pid_tree(pid: u32) {
    let _ = std::process::Command::new("taskkill")
        .args(["/pid", &pid.to_string(), "/T", "/F"])
        .creation_flags_win(CREATE_NO_WINDOW)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

pub fn cleanup_all_streams(state: &AiHubState) {
    if let Ok(mut map) = state.active.lock() {
        for (_, h) in map.drain() {
            if let Some(pid) = h.pid {
                kill_pid_tree(pid);
            }
            h.join_handle.abort();
        }
    }
}

pub async fn probe_local(app: AppHandle) -> LocalAiProbeResult {
    let bins = resolve_native_bins(&app);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(1100))
        .build()
        .unwrap_or_default();

    let ollama_fut = async {
        match client.get("http://127.0.0.1:11434/api/tags").send().await {
            Ok(resp) if resp.status().is_success() => {
                let v: Value = resp.json().await.unwrap_or(Value::Null);
                let models = v
                    .get("models")
                    .and_then(|m| m.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.get("name").and_then(|n| n.as_str()).map(String::from))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();
                LocalServerProbe {
                    online: true,
                    models,
                }
            }
            _ => LocalServerProbe {
                online: false,
                models: vec![],
            },
        }
    };

    let lms_fut = async {
        match client.get("http://127.0.0.1:1234/v1/models").send().await {
            Ok(resp) if resp.status().is_success() => {
                let v: Value = resp.json().await.unwrap_or(Value::Null);
                let models = v
                    .get("data")
                    .and_then(|m| m.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.get("id").and_then(|n| n.as_str()).map(String::from))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();
                LocalServerProbe {
                    online: true,
                    models,
                }
            }
            _ => LocalServerProbe {
                online: false,
                models: vec![],
            },
        }
    };

    let (ollama, lmstudio) = tokio::join!(ollama_fut, lms_fut);

    LocalAiProbeResult {
        claude_cli: bins.claude_exe.is_some(),
        opencode_cli: bins.opencode_exe.is_some(),
        antigravity_sdk: bins.agy_script.is_some(),
        ollama,
        lmstudio,
    }
}

pub fn cancel_stream(state: &AiHubState, app: &AppHandle, request_id: &str) {
    if let Ok(mut c) = state.cancelled.lock() {
        c.insert(request_id.to_string());
    }
    if let Ok(mut map) = state.active.lock() {
        if let Some(h) = map.remove(request_id) {
            if let Some(pid) = h.pid {
                kill_pid_tree(pid);
            }
            h.join_handle.abort();
        }
    }
    let _ = app.emit(
        "ai:stream-chunk",
        json!({ "requestId": request_id, "done": true, "cancelled": true }),
    );
}

pub fn start_stream(state: Arc<AiHubState>, app: AppHandle, payload: StreamChatPayload) {
    let req_id = payload.request_id.clone();
    let req_id_for_map = req_id.clone();
    let state_clone = state.clone();

    // Always use tauri::async_runtime::spawn so calling from ANY thread (UI or worker) never panics!
    let join = tauri::async_runtime::spawn(async move {
        let send = |mut obj: Value| {
            if let Some(map) = obj.as_object_mut() {
                map.insert("requestId".to_string(), Value::String(req_id.clone()));
            }
            let _ = app.emit("ai:stream-chunk", obj);
        };

        let bins = resolve_native_bins(&app);
        let res = run_stream_inner(&state_clone, &bins, &payload, &send).await;

        let was_cancelled = state_clone
            .cancelled
            .lock()
            .map(|mut s| s.remove(&req_id))
            .unwrap_or(false);
        if let Ok(mut map) = state_clone.active.lock() {
            map.remove(&req_id);
        }

        match res {
            Ok(()) => {
                send(json!({ "done": true, "cancelled": was_cancelled }));
            }
            Err(err_msg) => {
                if was_cancelled {
                    send(json!({ "done": true, "cancelled": true }));
                } else {
                    send(json!({ "error": err_msg, "done": true }));
                }
            }
        }
    });

    if let Ok(mut map) = state.active.lock() {
        map.insert(
            req_id_for_map,
            StreamCancelHandle {
                pid: None,
                join_handle: join,
            },
        );
    }
}

fn record_child_pid(state: &AiHubState, req_id: &str, pid: Option<u32>) {
    if let Ok(mut map) = state.active.lock() {
        if let Some(entry) = map.get_mut(req_id) {
            entry.pid = pid;
        }
    }
}

fn is_request_cancelled(state: &AiHubState, req_id: &str) -> bool {
    state
        .cancelled
        .lock()
        .map(|s| s.contains(req_id))
        .unwrap_or(false)
}

/// Continuously drains child stderr on a background task so Windows 4KB pipe buffers never deadlock.
fn spawn_stderr_collector(stderr_opt: Option<ChildStderr>) -> Arc<Mutex<String>> {
    let collected = Arc::new(Mutex::new(String::new()));
    if let Some(stderr) = stderr_opt {
        let buf_clone = collected.clone();
        tauri::async_runtime::spawn(async move {
            let mut reader = BufReader::new(stderr);
            let mut raw = Vec::with_capacity(512);
            loop {
                raw.clear();
                match reader.read_until(b'\n', &mut raw).await {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {
                        let line = String::from_utf8_lossy(&raw);
                        if let Ok(mut g) = buf_clone.lock() {
                            if g.len() < 1200 {
                                g.push_str(&line);
                            }
                        }
                    }
                }
            }
        });
    }
    collected
}

async fn read_lossy_jsonl<F>(stdout: ChildStdout, mut on_line: F)
where
    F: FnMut(&str),
{
    let mut reader = BufReader::new(stdout);
    let mut raw = Vec::with_capacity(1024);
    loop {
        raw.clear();
        match reader.read_until(b'\n', &mut raw).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let text = String::from_utf8_lossy(&raw);
                let trimmed = text.trim();
                if !trimmed.is_empty() {
                    on_line(trimmed);
                }
            }
        }
    }
}

fn is_claude_quota_or_auth_error(msg: &str) -> bool {
    let low = msg.to_lowercase();
    low.contains("402")
        || low.contains("401")
        || low.contains("insufficient")
        || low.contains("balance")
        || low.contains("credit")
        || low.contains("not logged in")
        || low.contains("authentication")
        || low.contains("unauthorized")
}

async fn run_opencode_cli(
    state: &AiHubState,
    bins: &NativeBins,
    payload: &StreamChatPayload,
    override_model: &str,
    include_session: bool,
    send: &(dyn Fn(Value) + Send + Sync),
) -> Result<bool, String> {
    let exe = bins.opencode_exe.as_ref().ok_or("OpenCode CLI не найден")?;
    let oc_model = if !override_model.is_empty() {
        override_model
    } else {
        "opencode/deepseek-v4.1-flash-free"
    };

    let mut cmd = Command::new(exe);
    cmd.creation_flags(CREATE_NO_WINDOW);
    // Run inside clean isolated workspace so OpenCode never stalls indexing huge project folders!
    cmd.current_dir(&bins.ai_workspace);
    cmd.args(["run", "-m", oc_model, "--format", "json"]);
    if include_session {
        if let Some(sid) = &payload.session_id {
            if !sid.is_empty() {
                cmd.args(["-s", sid]);
            }
        }
    }
    let safe_prompt = truncate_chars(&payload.prompt, 24000);
    cmd.args(["--", &safe_prompt]);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    record_child_pid(state, &payload.request_id, child.id());
    let stderr_buf = spawn_stderr_collector(child.stderr.take());

    let stdout = child.stdout.take().ok_or("No stdout from OpenCode CLI")?;
    let mut emitted_text = false;
    let mut reported_err: Option<String> = None;

    let read_fut = read_lossy_jsonl(stdout, |trimmed| {
        if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
            if include_session {
                if let Some(sid) = ev.get("sessionID").and_then(|v| v.as_str()) {
                    send(json!({ "sessionId": sid }));
                }
            }
            let ev_type = ev.get("type").and_then(|v| v.as_str()).unwrap_or("");
            if ev_type == "text" {
                if let Some(tx) = ev
                    .get("part")
                    .and_then(|p| p.get("text"))
                    .and_then(|t| t.as_str())
                {
                    if !tx.is_empty() {
                        emitted_text = true;
                        send(json!({ "delta": tx }));
                    }
                }
            } else if ev_type == "tool_use" || ev_type == "tool" {
                if let Some(tl) = ev
                    .get("part")
                    .and_then(|p| p.get("tool"))
                    .and_then(|t| t.as_str())
                {
                    send(json!({ "tool": tl }));
                }
            } else if ev_type == "error" {
                if let Some(er) = ev.get("error") {
                    let msg = er
                        .get("message")
                        .and_then(|m| m.as_str())
                        .map(String::from)
                        .unwrap_or_else(|| er.to_string());
                    reported_err = Some(msg);
                }
            }
        }
    });

    // Guard: if OpenCode CLI hangs (stuck init / provider outage), never leave the chat spinning forever.
    if tokio::time::timeout(Duration::from_secs(60), read_fut).await.is_err() {
        let _ = child.kill().await;
        return Err("OpenCode CLI не ответил за 60 с (сервис занят или CLI завис). Попробуйте ещё раз или выберите другую модель.".into());
    }

    let status = child.wait().await.map_err(|e| e.to_string())?;
    if !emitted_text {
        if let Some(err_s) = reported_err {
            return Err(truncate_chars(&err_s, 220));
        }
        if !status.success() {
            let st_err = stderr_buf
                .lock()
                .ok()
                .map(|g| g.trim().to_string())
                .unwrap_or_default();
            if !st_err.is_empty() {
                return Err(truncate_chars(&st_err, 220));
            }
            return Err(format!("OpenCode CLI завершился с кодом {:?}", status.code()));
        }
    }
    Ok(emitted_text)
}

async fn run_stream_inner(
    state: &AiHubState,
    bins: &NativeBins,
    payload: &StreamChatPayload,
    send: &(dyn Fn(Value) + Send + Sync),
) -> Result<(), String> {
    let backend = payload.backend.as_str();
    let api_key = payload.api_key.clone().unwrap_or_default();
    let model = payload.model.clone().unwrap_or_default();

    if backend == "claude-cli" {
        let Some(exe) = bins.claude_exe.as_ref() else {
            if bins.opencode_exe.is_some() {
                send(json!({ "tool": "Auto → DeepSeek V4.1" }));
                run_opencode_cli(state, bins, payload, "", false, send).await?;
                return Ok(());
            }
            return Err("Claude CLI не найден".into());
        };

        let mut cmd = Command::new(exe);
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.current_dir(&bins.ai_workspace);
        cmd.env_remove("CLAUDECODE");
        cmd.env_remove("CLAUDE_CODE_ENTRYPOINT");
        cmd.args([
            "-p",
            "--output-format",
            "stream-json",
            "--verbose",
            "--include-partial-messages",
        ]);
        if let Some(sid) = &payload.session_id {
            if !sid.is_empty() {
                cmd.args(["-r", sid]);
            }
        }
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd.spawn().map_err(|e| e.to_string())?;
        record_child_pid(state, &payload.request_id, child.id());
        let stderr_buf = spawn_stderr_collector(child.stderr.take());

        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(payload.prompt.as_bytes()).await;
            let _ = stdin.shutdown().await;
            drop(stdin);
        }

        let stdout = child.stdout.take().ok_or("No stdout from Claude CLI")?;
        let mut emitted_text = false;
        let mut emitted_partial = false;
        let mut claude_err: Option<String> = None;

        let read_fut = read_lossy_jsonl(stdout, |trimmed| {
            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                if let Some(sid) = ev.get("session_id").and_then(|v| v.as_str()) {
                    send(json!({ "sessionId": sid }));
                }
                let ev_type = ev.get("type").and_then(|v| v.as_str()).unwrap_or("");
                if ev_type == "stream_event" {
                    let delta = ev.get("event").and_then(|e| e.get("delta"));
                    let dtype = delta
                        .and_then(|d| d.get("type"))
                        .and_then(|t| t.as_str())
                        .unwrap_or("");
                    if dtype == "thinking_delta" {
                        if let Some(th) = delta.and_then(|d| d.get("thinking")).and_then(|t| t.as_str())
                        {
                            send(json!({ "thinking": th }));
                        }
                    } else if dtype == "text_delta" {
                        if let Some(tx) = delta.and_then(|d| d.get("text")).and_then(|t| t.as_str()) {
                            emitted_partial = true;
                            emitted_text = true;
                            send(json!({ "delta": tx }));
                        }
                    }
                } else if ev_type == "assistant" {
                    // Skip synthetic error messages so 402/401 can cleanly trigger fallback or single error
                    let is_synthetic_err = ev.get("error").is_some()
                        || ev
                            .get("message")
                            .and_then(|m| m.get("model"))
                            .and_then(|m| m.as_str())
                            == Some("<synthetic>");
                    if !is_synthetic_err {
                        if let Some(arr) = ev
                            .get("message")
                            .and_then(|m| m.get("content"))
                            .and_then(|c| c.as_array())
                        {
                            for block in arr {
                                let btype = block.get("type").and_then(|t| t.as_str()).unwrap_or("");
                                if btype == "tool_use" {
                                    if let Some(name) = block.get("name").and_then(|n| n.as_str()) {
                                        send(json!({ "tool": name }));
                                    }
                                } else if btype == "text" && !emitted_partial {
                                    if let Some(tx) = block.get("text").and_then(|t| t.as_str()) {
                                        emitted_text = true;
                                        send(json!({ "delta": tx }));
                                    }
                                }
                            }
                        }
                    }
                } else if ev_type == "result" {
                    let is_err = ev.get("is_error").and_then(|b| b.as_bool()).unwrap_or(false);
                    if let Some(res_str) = ev.get("result").and_then(|r| r.as_str()) {
                        if is_err {
                            claude_err = Some(res_str.to_string());
                        } else if !emitted_text && !res_str.is_empty() {
                            emitted_text = true;
                            send(json!({ "delta": res_str }));
                        }
                    }
                }
            }
        });

        if tokio::time::timeout(Duration::from_secs(90), read_fut).await.is_err() {
            let _ = child.kill().await;
            return Err("Claude CLI не ответил за 90 с".into());
        }

        let status = child.wait().await.map_err(|e| e.to_string())?;

        if !emitted_text && !is_request_cancelled(state, &payload.request_id) {
            let err_msg = claude_err.unwrap_or_else(|| {
                let st_err = stderr_buf
                    .lock()
                    .ok()
                    .map(|g| g.trim().to_string())
                    .unwrap_or_default();
                if !st_err.is_empty() {
                    truncate_chars(&st_err, 220)
                } else if !status.success() {
                    format!("Claude CLI завершился с кодом {:?}", status.code())
                } else {
                    String::new()
                }
            });

            if !err_msg.is_empty() {
                send(json!({ "resetSession": true }));
                // Seamless fallback to free DeepSeek V4.1 when Claude account has 402/401/no balance!
                if is_claude_quota_or_auth_error(&err_msg) && bins.opencode_exe.is_some() {
                    send(json!({ "tool": "Auto → DeepSeek V4.1" }));
                    if run_opencode_cli(state, bins, payload, "", false, send)
                        .await
                        .is_ok()
                    {
                        return Ok(());
                    }
                }
                return Err(err_msg);
            }
        }
        return Ok(());
    }

    if backend == "opencode-cli" {
        let primary_model = if model.is_empty() {
            "opencode/deepseek-v4.1-flash-free"
        } else {
            model.as_str()
        };
        match run_opencode_cli(state, bins, payload, primary_model, true, send).await {
            Ok(_) => return Ok(()),
            Err(first_err) => {
                if !is_request_cancelled(state, &payload.request_id)
                    && primary_model == "opencode/deepseek-v4.1-flash-free"
                {
                    send(json!({ "resetSession": true }));
                    if run_opencode_cli(
                        state,
                        bins,
                        payload,
                        "opencode/mimo-v2.6-flash-free",
                        false,
                        send,
                    )
                    .await
                    .is_ok()
                    {
                        return Ok(());
                    }
                }
                send(json!({ "resetSession": true }));
                return Err(first_err);
            }
        }
    }

    if backend == "antigravity-sdk" {
        let script = bins.agy_script.as_ref().ok_or("Скрипт agy_agent.py не найден")?;
        if api_key.is_empty() {
            return Err("Для Antigravity SDK укажи ключ Gemini или OpenAI в ⚙".into());
        }
        let provider = if api_key.starts_with("sk-") {
            "openai"
        } else {
            "gemini"
        };
        let mut cmd = Command::new(&bins.python_exe);
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.current_dir(&bins.ai_workspace);
        cmd.arg(script);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd.spawn().map_err(|e| e.to_string())?;
        record_child_pid(state, &payload.request_id, child.id());
        let stderr_buf = spawn_stderr_collector(child.stderr.take());

        if let Some(mut stdin) = child.stdin.take() {
            let body = json!({
                "prompt": payload.prompt,
                "apiKey": api_key,
                "provider": provider,
                "model": model,
            });
            let _ = stdin.write_all(body.to_string().as_bytes()).await;
            let _ = stdin.shutdown().await;
            drop(stdin);
        }

        let stdout = child.stdout.take().ok_or("No stdout from Antigravity SDK")?;
        let mut emitted = false;
        let mut sdk_err: Option<String> = None;

        read_lossy_jsonl(stdout, |trimmed| {
            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                let t = ev.get("type").and_then(|v| v.as_str()).unwrap_or("");
                if t == "delta" {
                    if let Some(d) = ev.get("delta").and_then(|v| v.as_str()) {
                        emitted = true;
                        send(json!({ "delta": d }));
                    }
                } else if t == "tool" {
                    if let Some(n) = ev.get("name").and_then(|v| v.as_str()) {
                        send(json!({ "tool": n }));
                    }
                } else if t == "error" {
                    if let Some(e) = ev.get("error").and_then(|v| v.as_str()) {
                        sdk_err = Some(e.to_string());
                    }
                }
            }
        })
        .await;

        let status = child.wait().await.map_err(|e| e.to_string())?;
        if !emitted {
            if let Some(e) = sdk_err {
                return Err(truncate_chars(&e, 220));
            }
            if !status.success() {
                let st_err = stderr_buf
                    .lock()
                    .ok()
                    .map(|g| g.trim().to_string())
                    .unwrap_or_default();
                if !st_err.is_empty() {
                    return Err(truncate_chars(&st_err, 220));
                }
                return Err(format!("Antigravity SDK ошибка ({:?})", status.code()));
            }
        }
        return Ok(());
    }

    // Direct HTTP SSE Streaming (Gemini, OpenAI, DeepSeek, OpenRouter, Ollama, LM Studio)
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;

    if backend == "gemini" {
        if api_key.is_empty() {
            return Err("Укажи API-ключ Gemini в ⚙ настройках".into());
        }
        let gem_model = if model.is_empty() {
            "gemini-2.5-flash"
        } else {
            model.as_str()
        };
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{}:streamGenerateContent",
            gem_model
        );
        let sys_text: String = payload
            .messages
            .iter()
            .filter(|m| m.role == "system")
            .map(|m| m.content.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        let mut contents: Vec<Value> = payload
            .messages
            .iter()
            .filter(|m| m.role != "system")
            .map(|m| {
                json!({
                    "role": if m.role == "assistant" { "model" } else { "user" },
                    "parts": [{ "text": m.content }]
                })
            })
            .collect();
        if contents.is_empty() {
            contents.push(json!({ "role": "user", "parts": [{ "text": payload.prompt }] }));
        }
        let mut body = json!({ "contents": contents });
        if !sys_text.is_empty() {
            body["systemInstruction"] = json!({ "parts": [{ "text": sys_text }] });
        }

        let resp = client
            .post(&url)
            .query(&[("alt", "sse"), ("key", api_key.as_str())])
            .json(&body)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if !resp.status().is_success() {
            let status = resp.status();
            let txt = resp.text().await.unwrap_or_default();
            return Err(format!("Gemini HTTP {}: {}", status, truncate_chars(&txt, 160)));
        }

        pump_sse_response(resp, |v| {
            if let Some(parts) = v
                .get("candidates")
                .and_then(|c| c.get(0))
                .and_then(|c| c.get("content"))
                .and_then(|c| c.get("parts"))
                .and_then(|p| p.as_array())
            {
                for part in parts {
                    let is_thought = part.get("thought").and_then(|t| t.as_bool()).unwrap_or(false);
                    if let Some(txt) = part.get("text").and_then(|t| t.as_str()) {
                        if is_thought {
                            send(json!({ "thinking": txt }));
                        } else {
                            send(json!({ "delta": txt }));
                        }
                    }
                }
            }
        })
        .await?;
        return Ok(());
    }

    let (endpoint, chosen_model, need_auth) = match backend {
        "ollama" => (
            "http://127.0.0.1:11434/v1/chat/completions",
            if model.is_empty() {
                "llama3.2"
            } else {
                model.as_str()
            },
            false,
        ),
        "lmstudio" => (
            "http://127.0.0.1:1234/v1/chat/completions",
            if model.is_empty() {
                "local-model"
            } else {
                model.as_str()
            },
            false,
        ),
        "deepseek" => {
            if api_key.is_empty() {
                return Err("Укажи API-ключ DeepSeek в ⚙".into());
            }
            (
                "https://api.deepseek.com/chat/completions",
                if model.is_empty() {
                    "deepseek-chat"
                } else {
                    model.as_str()
                },
                true,
            )
        }
        "openrouter" => {
            if api_key.is_empty() {
                return Err("Укажи API-ключ OpenRouter в ⚙".into());
            }
            (
                "https://openrouter.ai/api/v1/chat/completions",
                if model.is_empty() {
                    "google/gemini-2.5-flash"
                } else {
                    model.as_str()
                },
                true,
            )
        }
        _ => {
            if api_key.is_empty() {
                return Err("Укажи API-ключ OpenAI GPT в ⚙".into());
            }
            (
                "https://api.openai.com/v1/chat/completions",
                if model.is_empty() {
                    "gpt-4o-mini"
                } else {
                    model.as_str()
                },
                true,
            )
        }
    };

    let mut msgs_json: Vec<Value> = payload
        .messages
        .iter()
        .map(|m| json!({ "role": m.role, "content": m.content }))
        .collect();
    if msgs_json.is_empty() {
        msgs_json.push(json!({ "role": "user", "content": payload.prompt }));
    }

    let mut req = client.post(endpoint).json(&json!({
        "model": chosen_model,
        "messages": msgs_json,
        "stream": true,
    }));
    if need_auth {
        req = req.bearer_auth(&api_key);
    }

    let resp = req.send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        let status = resp.status();
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {}: {}", status, truncate_chars(&txt, 160)));
    }

    pump_sse_response(resp, |v| {
        if let Some(delta) = v
            .get("choices")
            .and_then(|c| c.get(0))
            .and_then(|c| c.get("delta"))
            .and_then(|d| d.get("content"))
            .and_then(|s| s.as_str())
        {
            if !delta.is_empty() {
                send(json!({ "delta": delta }));
            }
        }
    })
    .await?;

    Ok(())
}

/// Byte-buffered SSE line parser: preserves multi-byte UTF-8 (Cyrillic, emojis) split across TCP chunks!
async fn pump_sse_response<F>(resp: reqwest::Response, mut on_json: F) -> Result<(), String>
where
    F: FnMut(Value),
{
    let mut stream = resp.bytes_stream();
    let mut byte_buf: Vec<u8> = Vec::with_capacity(2048);

    let mut flush_line = |raw_bytes: &[u8]| {
        let cow = String::from_utf8_lossy(raw_bytes);
        let line = cow.trim();
        if let Some(rest) = line.strip_prefix("data:") {
            let data_str = rest.trim();
            if !data_str.is_empty() && data_str != "[DONE]" {
                if let Ok(val) = serde_json::from_str::<Value>(data_str) {
                    on_json(val);
                }
            }
        }
    };

    while let Some(item) = stream.next().await {
        let chunk = item.map_err(|e| e.to_string())?;
        byte_buf.extend_from_slice(&chunk);
        while let Some(pos) = byte_buf.iter().position(|&b| b == b'\n') {
            flush_line(&byte_buf[..pos]);
            byte_buf.drain(..=pos);
        }
    }
    if !byte_buf.is_empty() {
        flush_line(&byte_buf);
    }
    Ok(())
}
