# Umbrella Island — Project Map & Token-Efficiency Rules

## Token-Saving Workflow (Mandatory)
1. **Targeted Reads Only:** Never read entire large files (`App.tsx`, `win_bridge.rs`, `AntigravityRcTab.tsx`); use `Select-String` or narrow `StartLine`–`EndLine` windows (`<= 120` lines).
2. **Batch Edits in One Turn:** Group related file reads in parallel, then apply all edits across files in a single parallel batch.
3. **Fast Quiet Builds (`10–15s`, Zero Log Spam):**
   - Always append `$env:PATH += ";$env:USERPROFILE\.cargo\bin"` before `cargo`.
   - Stop running instances before building/copying: `Stop-Process -Name "Umbrella-Island-Portable","umbrella-island","Aether-Dynamic-Island-Tauri-Portable","aether-dynamic-island" -Force -ErrorAction SilentlyContinue`.
   - When `dist/` changes, touch `src-tauri\build.rs` (`(Get-Item "src-tauri\build.rs").LastWriteTime = Get-Date`) so `tauri-build` re-embeds frontend assets.
   - For iterative tasks, build **once** at the very end using `--profile release-fast -q` (`src-tauri\target\release-fast\umbrella-island.exe` -> copy to `release\Umbrella-Island-Portable.exe`). Use full `--release -q` (fat LTO) when publishing a final stripped release binary.
4. **Concise Replies:** Respond in Russian, short and direct, with clickable `file:///` links.

## Architecture Map (Primary Target: Tauri v2)
- `release/Umbrella-Island-Portable.exe` — Official Studio Umbrella portable binary.
- `src-tauri/src/updater.rs` — Hardcoded `studio-umbrella/umbrella-island` (`release` branch) 1-click self-updater.
- `src-tauri/src/radio_player.rs` — Native Rust `rodio` + `Symphonia` continuous WASAPI live radio stream player.
- `src-tauri/src/main.rs` — Tauri commands, settings persistence, system tray, global shortcuts (`Alt+I`, `Alt+A`, `Alt+H`, `Alt+Shift+S/P/C`), E2E harness (`ISLAND_TAURI_E2E`).
- `src-tauri/src/win_bridge.rs` — Win32 DWM/click-through (`WS_EX_TRANSPARENT`), 60Hz deduplicated proximity, CoreAudio peaks/volume, GSMTC media, fullscreen game auto-hide, Caffeine, 60Hz screen eyedropper, GDI screenshot & OLE drag.
- `src-tauri/src/ai_hub.rs` — Async AI streaming (`tauri::async_runtime::spawn`), isolated `%TEMP%\UmbrellaIsland\ai-workspace`, Claude CLI -> DeepSeek V4.1 auto-fallback, embedded `agy_agent.py`.
- `src/components/` — `MediaTab.tsx`, `AntigravityRcTab.tsx` (scrollable multi-tab AI chats), `ControlTab.tsx` + `src/utils/focusAudio.ts` (24/7 WASAPI radio + 7 authentic nature sounds), `TimerTab.tsx`, `ClipboardTab.tsx`, `DropShelfTab.tsx`, `SystemTab.tsx`.
