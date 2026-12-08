#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai_hub;
mod radio_player;
mod updater;
mod win_bridge;

use ai_hub::{AiHubState, LocalAiProbeResult, StreamChatPayload};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use win_bridge::{BridgeShared, HitRegion, ShelfFile};
use windows::Win32::Foundation::HWND;

const WIN_WIDTH: f64 = 600.0;
const WIN_HEIGHT: f64 = 580.0;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IslandSettings {
    #[serde(default)]
    pub notch_mode: bool,
    #[serde(default = "default_scale")]
    pub scale: f64,
    #[serde(default)]
    pub display_index: usize,
    #[serde(default = "default_true")]
    pub sound_enabled: bool,
    #[serde(default = "default_true")]
    pub lyrics_enabled: bool,
    #[serde(default)]
    pub focus_silent: bool,
    #[serde(default = "default_true")]
    pub auto_hide_fullscreen: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ai_engine: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub openai_api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gemini_api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deepseek_api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_model: Option<String>,
    #[serde(default = "default_true")]
    pub auto_update_enabled: bool,
}

fn default_scale() -> f64 {
    1.0
}
fn default_true() -> bool {
    true
}

impl Default for IslandSettings {
    fn default() -> Self {
        Self {
            notch_mode: false,
            scale: 1.0,
            display_index: 0,
            sound_enabled: true,
            lyrics_enabled: true,
            focus_silent: false,
            auto_hide_fullscreen: true,
            ai_engine: None,
            openai_api_key: None,
            gemini_api_key: None,
            deepseek_api_key: None,
            custom_model: None,
            auto_update_enabled: true,
        }
    }
}

struct AppState {
    settings: Mutex<IslandSettings>,
    settings_path: PathBuf,
    bridge: Arc<BridgeShared>,
    ai: Arc<AiHubState>,
    radio: Arc<radio_player::NativeRadioPlayer>,
    http_client: reqwest::Client,
}

impl AppState {
    fn save_settings(&self, s: &IslandSettings) {
        if let Some(parent) = self.settings_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(raw) = serde_json::to_string_pretty(s) {
            let _ = std::fs::write(&self.settings_path, raw);
        }
    }
}

fn position_window(win: &WebviewWindow, display_idx: usize) {
    let monitors = win.available_monitors().unwrap_or_default();
    let target = monitors
        .get(display_idx)
        .cloned()
        .or_else(|| win.primary_monitor().ok().flatten());

    if let Some(mon) = target {
        let scale = mon.scale_factor();
        let pos = mon.position();
        let size = mon.size();
        let win_phys_w = (WIN_WIDTH * scale).round() as i32;
        let target_x = pos.x + (size.width as i32 - win_phys_w) / 2;
        let target_y = pos.y;
        let _ = win.set_size(LogicalSize::new(WIN_WIDTH, WIN_HEIGHT));
        let _ = win.set_position(PhysicalPosition::new(target_x, target_y));
    }
}

#[tauri::command]
fn set_hit_regions(app: AppHandle, state: tauri::State<'_, AppState>, regions: Vec<HitRegion>) {
    if !regions.is_empty() {
        if let Ok(mut g) = state.bridge.hit_regions.lock() {
            *g = regions;
        }
        state.bridge.sync_passthrough_now(&app);
    }
}

#[tauri::command]
fn set_force_interactive(app: AppHandle, state: tauri::State<'_, AppState>, active: bool) {
    state.bridge.force_interactive.store(active, Ordering::SeqCst);
    if active {
        state.bridge.apply_ignore_mouse(false);
    } else {
        state.bridge.sync_passthrough_now(&app);
    }
}

#[tauri::command]
fn focus_island_window(app: AppHandle, state: tauri::State<'_, AppState>) {
    state.bridge.apply_ignore_mouse(false);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn send_bridge_cmd(state: tauri::State<'_, AppState>, cmd_obj: Value) {
    let _ = state.bridge.cmd_tx.send(cmd_obj);
}

#[tauri::command]
fn get_settings(state: tauri::State<'_, AppState>) -> IslandSettings {
    state.settings.lock().map(|g| g.clone()).unwrap_or_default()
}

#[tauri::command]
fn update_settings(app: AppHandle, state: tauri::State<'_, AppState>, patch: Value) {
    let Some(patch_obj) = patch.as_object() else {
        return;
    };
    let mut display_changed = false;
    let updated = {
        let Ok(mut g) = state.settings.lock() else {
            return;
        };
        if let Ok(mut cur_val) = serde_json::to_value(&*g) {
            if let Some(cur_map) = cur_val.as_object_mut() {
                for (k, v) in patch_obj {
                    if k == "displayIndex" {
                        display_changed = true;
                    }
                    cur_map.insert(k.clone(), v.clone());
                }
            }
            if let Ok(next_settings) = serde_json::from_value::<IslandSettings>(cur_val) {
                *g = next_settings;
            }
        }
        g.clone()
    };

    state.save_settings(&updated);
    state
        .bridge
        .auto_hide_fullscreen
        .store(updated.auto_hide_fullscreen, Ordering::SeqCst);
    state.bridge.emit_visibility(&app);

    if display_changed {
        if let Some(win) = app.get_webview_window("main") {
            position_window(&win, updated.display_index);
            if let Ok(hwnd_isize) = win.hwnd() {
                state.bridge.set_hwnd(HWND(hwnd_isize.0 as *mut _));
            }
        }
        state.bridge.sync_passthrough_now(&app);
    }
    let _ = app.emit("island:settings", &updated);
}

#[tauri::command]
fn write_clipboard(text: String) {
    win_bridge::write_clipboard_text(&text);
}

#[tauri::command]
fn open_external(url: String) {
    win_bridge::open_external_url(&url);
}

#[tauri::command]
fn show_item_in_folder(file_path: String) {
    win_bridge::show_in_explorer(&file_path);
}

#[tauri::command]
async fn pick_shelf_files(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<Vec<String>, String> {
    state.bridge.apply_ignore_mouse(false);
    let hwnd_raw = state.bridge.hwnd_raw.lock().map(|g| *g).unwrap_or(0);
    let res = tauri::async_runtime::spawn_blocking(move || win_bridge::pick_files_dialog(hwnd_raw))
        .await
        .unwrap_or_default();
    state.bridge.sync_passthrough_now(&app);
    Ok(res)
}

#[tauri::command]
async fn inspect_shelf_files(file_paths: Vec<String>) -> Result<Vec<ShelfFile>, String> {
    let res = tauri::async_runtime::spawn_blocking(move || win_bridge::inspect_shelf_files(&file_paths))
        .await
        .unwrap_or_default();
    Ok(res)
}

#[tauri::command]
async fn capture_screenshot(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<Option<ShelfFile>, String> {
    let disp_idx = state.settings.lock().map(|g| g.display_index).unwrap_or(0);
    let mut mon_rect = (0i32, 0i32, 1920i32, 1080i32);
    if let Some(win) = app.get_webview_window("main") {
        let monitors = win.available_monitors().unwrap_or_default();
        if let Some(mon) = monitors
            .get(disp_idx)
            .cloned()
            .or_else(|| win.primary_monitor().ok().flatten())
        {
            let p = mon.position();
            let s = mon.size();
            mon_rect = (p.x, p.y, s.width as i32, s.height as i32);
        }
    }
    let bridge = state.bridge.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        win_bridge::capture_monitor_screenshot(&bridge, mon_rect.0, mon_rect.1, mon_rect.2, mon_rect.3)
    })
    .await
    .unwrap_or(None);
    Ok(res)
}

#[tauri::command]
fn start_shelf_drag(state: tauri::State<'_, AppState>, file_path: String) {
    let hwnd_raw = state.bridge.hwnd_raw.lock().map(|g| *g).unwrap_or(0);
    win_bridge::start_native_ole_drag(file_path, hwnd_raw);
}

#[tauri::command]
async fn probe_local_ai(app: AppHandle) -> Result<LocalAiProbeResult, String> {
    Ok(ai_hub::probe_local(app).await)
}

#[tauri::command]
async fn stream_ai_chat(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    payload: StreamChatPayload,
) -> Result<(), String> {
    ai_hub::start_stream(state.ai.clone(), app, payload);
    Ok(())
}

#[tauri::command]
fn cancel_ai_stream(app: AppHandle, state: tauri::State<'_, AppState>, request_id: String) {
    ai_hub::cancel_stream(&state.ai, &app, &request_id);
}

#[tauri::command]
fn set_manual_hidden(app: AppHandle, state: tauri::State<'_, AppState>, hidden: bool) {
    state.bridge.manual_hidden.store(hidden, Ordering::SeqCst);
    if hidden {
        state.bridge.force_interactive.store(false, Ordering::SeqCst);
        state.bridge.apply_ignore_mouse(true);
    } else {
        state.bridge.sync_passthrough_now(&app);
    }
    state.bridge.emit_visibility(&app);
}

#[tauri::command]
fn set_keep_awake(app: AppHandle, state: tauri::State<'_, AppState>, active: bool) {
    state.bridge.keep_awake.store(active, Ordering::SeqCst);
    let _ = app.emit("bridge:keep-awake", json!({ "active": active }));
}

#[tauri::command]
fn stop_live_radio_stream(state: tauri::State<'_, AppState>) {
    state.radio.stop();
}

#[tauri::command]
fn set_live_radio_volume(state: tauri::State<'_, AppState>, gain: f32) {
    state.radio.set_volume(gain);
}

#[tauri::command]
async fn start_live_radio_stream(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    url: String,
    session_id: u64,
    gain: f32,
) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only HTTPS radio stream URLs allowed".into());
    }
    state.radio.play(app, url, session_id, gain);
    Ok(())
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
async fn check_for_updates(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<updater::UpdateCheckResult, String> {
    let res = updater::check_github_update(&state.http_client).await;
    let _ = app.emit("island:update-status", &res);
    Ok(res)
}

#[tauri::command]
async fn install_github_update(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    download_url: String,
    version: String,
) -> Result<(), String> {
    updater::download_and_install_update(app, state.http_client.clone(), download_url, version)
        .await
}

#[tauri::command]
fn start_eyedropper(app: AppHandle, state: tauri::State<'_, AppState>) {
    state.bridge.manual_hidden.store(false, Ordering::SeqCst);
    state.bridge.eyedropper_active.store(true, Ordering::SeqCst);
    state.bridge.apply_ignore_mouse(true);
    state.bridge.emit_visibility(&app);
    let _ = app.emit(
        "bridge:eyedropper",
        json!({ "active": true, "hex": "#8B5CF6", "r": 139, "g": 92, "b": 246, "x": 0, "y": 0 }),
    );
}

#[tauri::command]
fn report_e2e_results(app: AppHandle, state: tauri::State<'_, AppState>, mut report: Value) {
    if let Ok(out_dir) = std::env::var("ISLAND_TAURI_E2E") {
        let dir = PathBuf::from(out_dir);
        let _ = std::fs::create_dir_all(&dir);

        if let Some(hwnd) = state.bridge.get_hwnd() {
            unsafe {
                use windows::Win32::Foundation::{BOOL, RECT};
                use windows::Win32::Graphics::Dwm::{
                    DwmGetWindowAttribute, DWMWA_NCRENDERING_ENABLED,
                };
                use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, GetWindowRect};
                let mut wr = RECT::default();
                let mut cr = RECT::default();
                let _ = GetWindowRect(hwnd, &mut wr);
                let _ = GetClientRect(hwnd, &mut cr);
                let mut nc_enabled = BOOL(0);
                let _ = DwmGetWindowAttribute(
                    hwnd,
                    DWMWA_NCRENDERING_ENABLED,
                    &mut nc_enabled as *mut _ as *mut _,
                    std::mem::size_of::<BOOL>() as u32,
                );
                if let Some(obj) = report.as_object_mut() {
                    obj.insert(
                        "nativeWindow".into(),
                        json!({
                            "winWidth": wr.right - wr.left,
                            "winHeight": wr.bottom - wr.top,
                            "clientWidth": cr.right - cr.left,
                            "clientHeight": cr.bottom - cr.top,
                            "dwmNcEnabled": nc_enabled.as_bool(),
                        }),
                    );
                }
            }
        }

        if let Ok(pretty) = serde_json::to_string_pretty(&report) {
            let _ = std::fs::write(dir.join("e2e-report.json"), pretty);
        }
        ai_hub::cleanup_all_streams(&state.ai);
        let app_c = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
            app_c.exit(0);
        });
    }
}

fn setup_tray(app: &AppHandle, initial: &IslandSettings) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "expand", "Раскрыть островок (Alt+I)", true, None::<&str>)?;
    let hide_item = MenuItem::with_id(app, "toggle_hide", "Скрыть / Показать островок (Alt+H)", true, None::<&str>)?;
    let ai_item = MenuItem::with_id(app, "ai", "AI Чат (Alt+A)", true, None::<&str>)?;
    let snap_item = MenuItem::with_id(app, "snap", "Скриншот на Полку (Alt+Shift+P)", true, None::<&str>)?;
    let picker_item = MenuItem::with_id(app, "eyedropper", "Пипетка цвета экрана (Alt+Shift+C)", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;

    let pill_mode = CheckMenuItem::with_id(app, "mode_pill", "Капсула iPhone", true, !initial.notch_mode, None::<&str>)?;
    let notch_mode = CheckMenuItem::with_id(app, "mode_notch", "Вырез Mac Notch", true, initial.notch_mode, None::<&str>)?;
    let style_sub = Submenu::with_items(app, "Стиль островка", true, &[&pill_mode, &notch_mode])?;

    let sc_90 = CheckMenuItem::with_id(app, "sc_90", "Компактный (90%)", true, (initial.scale - 0.9).abs() < 0.04, None::<&str>)?;
    let sc_100 = CheckMenuItem::with_id(app, "sc_100", "Стандартный (100%)", true, (initial.scale - 1.0).abs() < 0.04, None::<&str>)?;
    let sc_110 = CheckMenuItem::with_id(app, "sc_110", "Крупный (110%)", true, (initial.scale - 1.1).abs() < 0.04, None::<&str>)?;
    let scale_sub = Submenu::with_items(app, "Масштаб", true, &[&sc_90, &sc_100, &sc_110])?;

    let sep2 = PredefinedMenuItem::separator(app)?;
    let update_item = MenuItem::with_id(app, "check_updates", "Проверить обновления Umbrella Island", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &hide_item,
            &ai_item,
            &snap_item,
            &picker_item,
            &sep1,
            &style_sub,
            &scale_sub,
            &sep2,
            &update_item,
            &quit_item,
        ],
    )?;

    let icon = Image::from_bytes(include_bytes!("../icons/icon.png"))
        .or_else(|_| Image::from_bytes(include_bytes!("../icons/tray-icon.png")))?;

    let pill_c = pill_mode.clone();
    let notch_c = notch_mode.clone();
    let s90_c = sc_90.clone();
    let s100_c = sc_100.clone();
    let s110_c = sc_110.clone();

    TrayIconBuilder::new()
        .icon(icon)
        .tooltip("☂ Umbrella Island · Studio Umbrella")
        .menu(&menu)
        .on_menu_event(move |app, event| {
            let id = event.id().as_ref();
            match id {
                "expand" => {
                    let st = app.state::<AppState>();
                    st.bridge.manual_hidden.store(false, Ordering::SeqCst);
                    st.bridge.emit_visibility(app);
                    let _ = app.emit("island:command", json!({ "action": "toggle-expand" }));
                }
                "toggle_hide" => {
                    let st = app.state::<AppState>();
                    let next = !st.bridge.manual_hidden.load(Ordering::SeqCst);
                    st.bridge.manual_hidden.store(next, Ordering::SeqCst);
                    if next {
                        st.bridge.apply_ignore_mouse(true);
                    }
                    st.bridge.emit_visibility(app);
                }
                "ai" => {
                    let st = app.state::<AppState>();
                    st.bridge.manual_hidden.store(false, Ordering::SeqCst);
                    st.bridge.emit_visibility(app);
                    let _ = app.emit("island:command", json!({ "action": "toggle-rc" }));
                }
                "snap" => {
                    let _ = app.emit("island:command", json!({ "action": "capture-screenshot" }));
                }
                "eyedropper" => {
                    let st = app.state::<AppState>();
                    start_eyedropper(app.clone(), st);
                }
                "check_updates" => {
                    let st = app.state::<AppState>();
                    st.bridge.manual_hidden.store(false, Ordering::SeqCst);
                    st.bridge.emit_visibility(app);
                    let _ = app.emit(
                        "island:command",
                        json!({ "action": "force-expand", "tab": "system", "triggerUpdateCheck": true }),
                    );
                }
                "mode_pill" | "mode_notch" => {
                    let is_notch = id == "mode_notch";
                    let _ = pill_c.set_checked(!is_notch);
                    let _ = notch_c.set_checked(is_notch);
                    let st = app.state::<AppState>();
                    update_settings(app.clone(), st, json!({ "notchMode": is_notch }));
                }
                "sc_90" | "sc_100" | "sc_110" => {
                    let next_sc = if id == "sc_90" {
                        0.9
                    } else if id == "sc_110" {
                        1.1
                    } else {
                        1.0
                    };
                    let _ = s90_c.set_checked(id == "sc_90");
                    let _ = s100_c.set_checked(id == "sc_100");
                    let _ = s110_c.set_checked(id == "sc_110");
                    let st = app.state::<AppState>();
                    update_settings(app.clone(), st, json!({ "scale": next_sc }));
                }
                "quit" => {
                    let st = app.state::<AppState>();
                    ai_hub::cleanup_all_streams(&st.ai);
                    app.exit(0);
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let ah = tray.app_handle();
                let st = ah.state::<AppState>();
                if st.bridge.manual_hidden.swap(false, Ordering::SeqCst) {
                    st.bridge.emit_visibility(ah);
                } else {
                    let _ = ah.emit("island:command", json!({ "action": "toggle-expand" }));
                }
            }
        })
        .build(app)?;

    Ok(())
}

fn setup_shortcuts(app: &AppHandle) {
    let gs = app.global_shortcut();
    let s_expand = Shortcut::new(Some(Modifiers::ALT), Code::KeyI);
    let s_ai = Shortcut::new(Some(Modifiers::ALT), Code::KeyA);
    let s_hide = Shortcut::new(Some(Modifiers::ALT), Code::KeyH);
    let s_shelf = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyS);
    let s_snap = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyP);
    let s_eye = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyC);

    let _ = gs.on_shortcut(s_expand, |app, _, ev| {
        if ev.state == ShortcutState::Pressed {
            let st = app.state::<AppState>();
            st.bridge.manual_hidden.store(false, Ordering::SeqCst);
            st.bridge.emit_visibility(app);
            let _ = app.emit("island:command", json!({ "action": "toggle-expand" }));
        }
    });
    let _ = gs.on_shortcut(s_ai, |app, _, ev| {
        if ev.state == ShortcutState::Pressed {
            let st = app.state::<AppState>();
            st.bridge.manual_hidden.store(false, Ordering::SeqCst);
            st.bridge.emit_visibility(app);
            let _ = app.emit("island:command", json!({ "action": "toggle-rc" }));
        }
    });
    let _ = gs.on_shortcut(s_hide, |app, _, ev| {
        if ev.state == ShortcutState::Pressed {
            let st = app.state::<AppState>();
            let next = !st.bridge.manual_hidden.load(Ordering::SeqCst);
            st.bridge.manual_hidden.store(next, Ordering::SeqCst);
            if next {
                st.bridge.force_interactive.store(false, Ordering::SeqCst);
                st.bridge.apply_ignore_mouse(true);
            } else {
                st.bridge.sync_passthrough_now(app);
            }
            st.bridge.emit_visibility(app);
        }
    });
    let _ = gs.on_shortcut(s_shelf, |app, _, ev| {
        if ev.state == ShortcutState::Pressed {
            let st = app.state::<AppState>();
            st.bridge.manual_hidden.store(false, Ordering::SeqCst);
            st.bridge.emit_visibility(app);
            let _ = app.emit("island:command", json!({ "action": "open-shelf" }));
        }
    });
    let _ = gs.on_shortcut(s_snap, |app, _, ev| {
        if ev.state == ShortcutState::Pressed {
            let _ = app.emit("island:command", json!({ "action": "capture-screenshot" }));
        }
    });
    let _ = gs.on_shortcut(s_eye, |app, _, ev| {
        if ev.state == ShortcutState::Pressed {
            let st = app.state::<AppState>();
            start_eyedropper(app.clone(), st);
        }
    });
}

fn maybe_spawn_verification_probe(app: AppHandle) {
    let Ok(shot_dir) = std::env::var("ISLAND_TAURI_SHOT") else {
        return;
    };
    tauri::async_runtime::spawn(async move {
        let dir = PathBuf::from(&shot_dir);
        let _ = std::fs::create_dir_all(&dir);
        tokio::time::sleep(std::time::Duration::from_millis(2200)).await;

        let capture_win_rect = |app_h: &AppHandle, name: &str| {
            if let Some(win) = app_h.get_webview_window("main") {
                if let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) {
                    unsafe {
                        capture_window_area_to_png(pos.x, pos.y, size.width as i32, size.height as i32, &dir.join(name));
                    }
                }
            }
        };

        let _ = app.emit("island:command", json!({ "action": "debug-seed-rich" }));
        tokio::time::sleep(std::time::Duration::from_millis(850)).await;
        capture_win_rect(&app, "tauri-compact-music.png");

        let _ = app.emit("island:command", json!({ "action": "debug-open-tab", "tab": "media" }));
        tokio::time::sleep(std::time::Duration::from_millis(800)).await;
        capture_win_rect(&app, "tauri-expanded-media.png");

        let _ = app.emit("island:command", json!({ "action": "debug-open-tab", "tab": "system" }));
        tokio::time::sleep(std::time::Duration::from_millis(750)).await;
        capture_win_rect(&app, "tauri-expanded-system.png");

        let _ = app.emit("island:command", json!({ "action": "debug-open-native-ai" }));
        tokio::time::sleep(std::time::Duration::from_millis(850)).await;
        capture_win_rect(&app, "tauri-native-ai.png");

        // Record live IPC state, DWM hardware compositing, and client==window rect proof
        let pid = std::process::id();
        let st = app.state::<AppState>();
        let regions_json = st
            .bridge
            .hit_regions
            .lock()
            .ok()
            .and_then(|r| serde_json::to_string(&*r).ok())
            .unwrap_or_default();

        let mut frame_diag = String::new();
        if let Some(hwnd) = st.bridge.get_hwnd() {
            unsafe {
                use windows::Win32::Foundation::{BOOL, RECT};
                use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_NCRENDERING_ENABLED};
                use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, GetWindowRect};
                let mut wr = RECT::default();
                let mut cr = RECT::default();
                let _ = GetWindowRect(hwnd, &mut wr);
                let _ = GetClientRect(hwnd, &mut cr);
                let mut nc_enabled = BOOL(0);
                let _ = DwmGetWindowAttribute(
                    hwnd,
                    DWMWA_NCRENDERING_ENABLED,
                    &mut nc_enabled as *mut _ as *mut _,
                    std::mem::size_of::<BOOL>() as u32,
                );
                frame_diag = format!(
                    "win_size={}x{}\nclient_size={}x{}\ndwm_nc_enabled={}\n",
                    wr.right - wr.left,
                    wr.bottom - wr.top,
                    cr.right - cr.left,
                    cr.bottom - cr.top,
                    nc_enabled.as_bool()
                );
            }
        }
        let mem_report = format!("pid={}\nhit_regions={}\n{}", pid, regions_json, frame_diag);
        let _ = std::fs::write(dir.join("tauri-pid.txt"), mem_report);

        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        app.exit(0);
    });
}

unsafe fn capture_window_area_to_png(x: i32, y: i32, w: i32, h: i32, out_path: &std::path::Path) {
    use image::{DynamicImage, ImageFormat, RgbaImage};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        SRCCOPY,
    };

    let hdc_screen = GetDC(HWND::default());
    if hdc_screen.is_invalid() {
        return;
    }
    let hdc_mem = CreateCompatibleDC(hdc_screen);
    let hbm = CreateCompatibleBitmap(hdc_screen, w, h);
    let old = SelectObject(hdc_mem, hbm);
    let ok = BitBlt(hdc_mem, 0, 0, w, h, hdc_screen, x, y, SRCCOPY).is_ok();
    SelectObject(hdc_mem, old);
    if ok {
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let row_bytes = (w as usize) * 4;
        let mut bottom_up_bgra = vec![0u8; row_bytes * (h as usize)];
        if GetDIBits(
            hdc_screen,
            hbm,
            0,
            h as u32,
            Some(bottom_up_bgra.as_mut_ptr() as *mut _),
            &mut bmi,
            DIB_RGB_COLORS,
        ) > 0
        {
            let mut rgba = Vec::with_capacity(bottom_up_bgra.len());
            for row in bottom_up_bgra.chunks_exact(row_bytes).rev() {
                for px in row.chunks_exact(4) {
                    rgba.extend_from_slice(&[px[2], px[1], px[0], 255]);
                }
            }
            if let Some(img) = RgbaImage::from_raw(w as u32, h as u32, rgba) {
                let _ = DynamicImage::ImageRgba8(img).save_with_format(out_path, ImageFormat::Png);
            }
        }
    }
    let _ = DeleteObject(hbm);
    let _ = DeleteDC(hdc_mem);
    let _ = ReleaseDC(HWND::default(), hdc_screen);
}

fn main() {
    let (cmd_tx, cmd_rx) = std::sync::mpsc::channel();
    let bridge_shared = Arc::new(BridgeShared::new(cmd_tx));
    let ai_state = Arc::new(AiHubState::default());

    let bridge_for_setup = bridge_shared.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let st = app.state::<AppState>();
                st.bridge.apply_ignore_mouse(false);
                let _ = win.show();
                let _ = win.set_focus();
                let _ = app.emit("island:command", json!({ "action": "force-expand" }));
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(move |app| {
            let app_data = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("umbrella-island"));
            let settings_path = if let Ok(e2e_dir) = std::env::var("ISLAND_TAURI_E2E") {
                PathBuf::from(e2e_dir).join("_userdata").join("island-settings.json")
            } else if let Ok(shot_dir) = std::env::var("ISLAND_TAURI_SHOT") {
                PathBuf::from(shot_dir).join("_userdata").join("island-settings.json")
            } else {
                app_data.join("island-settings.json")
            };

            let loaded_settings = std::fs::read_to_string(&settings_path)
                .ok()
                .and_then(|s| serde_json::from_str::<IslandSettings>(&s).ok())
                .unwrap_or_default();

            if let Some(win) = app.get_webview_window("main") {
                position_window(&win, loaded_settings.display_index);
                if let Ok(hwnd_isize) = win.hwnd() {
                    bridge_for_setup.set_hwnd(HWND(hwnd_isize.0 as *mut _));
                }
            }

            let app_handle = app.handle().clone();
            let _ = setup_tray(&app_handle, &loaded_settings);
            setup_shortcuts(&app_handle);

            bridge_for_setup
                .auto_hide_fullscreen
                .store(loaded_settings.auto_hide_fullscreen, Ordering::SeqCst);
            let http_client = reqwest::Client::builder()
                .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) UmbrellaIsland/2.0")
                .connect_timeout(std::time::Duration::from_secs(6))
                .build()
                .unwrap_or_else(|_| reqwest::Client::new());
            let radio = Arc::new(radio_player::NativeRadioPlayer::new(http_client.clone()));
            app.manage(AppState {
                settings: Mutex::new(loaded_settings.clone()),
                settings_path,
                bridge: bridge_for_setup.clone(),
                ai: ai_state.clone(),
                radio,
                http_client: http_client.clone(),
            });

            win_bridge::start_background_workers(app_handle.clone(), bridge_for_setup.clone(), cmd_rx);

            // Greeting HUD toast on normal startup
            if let Ok(e2e_dir) = std::env::var("ISLAND_TAURI_E2E") {
                let e2e_app = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    let dir = PathBuf::from(&e2e_dir);
                    let _ = std::fs::create_dir_all(&dir);
                    let sample_png = dir.join("sample_test.png");
                    let sample_txt = dir.join("sample_notes.txt");
                    let img = image::RgbaImage::from_pixel(32, 32, image::Rgba([139, 92, 246, 255]));
                    let dyn_img = image::DynamicImage::ImageRgba8(img);
                    let _ = dyn_img.save_with_format(&sample_png, image::ImageFormat::Png);
                    let _ = std::fs::write(&sample_txt, "Тестовый файл полки Dynamic Island");

                    tokio::time::sleep(std::time::Duration::from_millis(1800)).await;
                    let _ = e2e_app.emit(
                        "island:command",
                        json!({
                            "action": "run-e2e-suite",
                            "samplePng": sample_png.to_string_lossy().to_string(),
                            "sampleTxt": sample_txt.to_string_lossy().to_string(),
                        }),
                    );
                });
            } else if std::env::var("ISLAND_TAURI_SHOT").is_err() {
                let greet_app = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(1600)).await;
                    let _ = greet_app.emit("island:command", json!({ "action": "boot-greeting" }));
                });

                // Hardcoded Studio Umbrella `release` branch auto-update watcher (startup + every 3 hours)
                let upd_app = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(6)).await;
                    loop {
                        let (enabled, client) = {
                            let st = upd_app.state::<AppState>();
                            let s = st.settings.lock().unwrap();
                            (s.auto_update_enabled, st.http_client.clone())
                        };
                        if enabled {
                            let res = updater::check_github_update(&client).await;
                            let _ = upd_app.emit("island:update-status", &res);
                        }
                        tokio::time::sleep(std::time::Duration::from_secs(3 * 3600)).await;
                    }
                });
            } else {
                maybe_spawn_verification_probe(app_handle);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_hit_regions,
            set_force_interactive,
            focus_island_window,
            send_bridge_cmd,
            get_settings,
            update_settings,
            write_clipboard,
            open_external,
            show_item_in_folder,
            pick_shelf_files,
            inspect_shelf_files,
            capture_screenshot,
            start_shelf_drag,
            probe_local_ai,
            stream_ai_chat,
            cancel_ai_stream,
            set_manual_hidden,
            set_keep_awake,
            start_live_radio_stream,
            stop_live_radio_stream,
            set_live_radio_volume,
            get_app_version,
            check_for_updates,
            install_github_update,
            start_eyedropper,
            report_e2e_results,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Umbrella Island");
}
