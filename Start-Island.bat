@echo off
cd /d "%~dp0"
if exist "release\Umbrella-Island-Portable.exe" (
  start "" "release\Umbrella-Island-Portable.exe"
  exit /b 0
)
echo Building Umbrella Island...
call npm run tauri:fast
copy /Y "src-tauri\target\release-fast\umbrella-island.exe" "release\Umbrella-Island-Portable.exe" >nul
start "" "release\Umbrella-Island-Portable.exe"
