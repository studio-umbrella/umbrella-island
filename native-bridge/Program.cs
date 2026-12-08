using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace IslandBridge;

#region CoreAudio & Win32 Interop

[ComImport]
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
internal class MMDeviceEnumeratorComObject { }

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IMMDeviceEnumerator
{
    [PreserveSig] int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
    [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);
    [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr pClient);
    [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr pClient);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IMMDevice
{
    [PreserveSig] int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    [PreserveSig] int OpenPropertyStore(int stgmAccess, out IntPtr ppProperties);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
    [PreserveSig] int GetState(out int pdwState);
}

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IAudioEndpointVolume
{
    [PreserveSig] int RegisterControlChangeNotify(IntPtr pNotify);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr pNotify);
    [PreserveSig] int GetChannelCount(out uint pnChannelCount);
    [PreserveSig] int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
    [PreserveSig] int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
    [PreserveSig] int GetMasterVolumeLevel(out float pfLevelDB);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float pfLevel);
    [PreserveSig] int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
    [PreserveSig] int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
}

[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IAudioMeterInformation
{
    [PreserveSig] int GetPeakValue(out float pfPeak);
    [PreserveSig] int GetMeteringChannelCount(out int pnChannelCount);
    [PreserveSig] int GetChannelsPeakValues(int u32ChannelCount, [Out, MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 0)] float[] afPeakValues);
    [PreserveSig] int QueryHardwareSupport(out int pdwHardwareSupportMask);
}

internal static class NativeMethods
{
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    public class MEMORYSTATUSEX
    {
        public uint dwLength = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
        public uint dwMemoryLoad;
        public ulong ullTotalPhys;
        public ulong ullAvailPhys;
        public ulong ullTotalPageFile;
        public ulong ullAvailPageFile;
        public ulong ullTotalVirtual;
        public ulong ullAvailVirtual;
        public ulong ullAvailExtendedVirtual;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct FILETIME
    {
        public uint dwLowDateTime;
        public uint dwHighDateTime;
        public ulong ToUInt64() => ((ulong)dwHighDateTime << 32) | dwLowDateTime;
    }

    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiFlag);

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    public static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll")]
    public static extern bool LockWorkStation();

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern uint GetClipboardSequenceNumber();

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool OpenClipboard(IntPtr hWndNewOwner);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool CloseClipboard();

    [DllImport("user32.dll")]
    public static extern IntPtr GetClipboardData(uint uFormat);

    [DllImport("kernel32.dll")]
    public static extern UIntPtr GlobalSize(IntPtr hMem);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool GetSystemTimes(out FILETIME lpIdleTime, out FILETIME lpKernelTime, out FILETIME lpUserTime);

    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern bool GlobalMemoryStatusEx([In, Out] MEMORYSTATUSEX lpBuffer);

    public const byte VK_MEDIA_NEXT_TRACK = 0xB0;
    public const byte VK_MEDIA_PREV_TRACK = 0xB1;
    public const byte VK_MEDIA_PLAY_PAUSE = 0xB3;
    public const uint KEYEVENTF_KEYUP = 0x0002;
}

#endregion

internal static class Program
{
    private static readonly object WriteLock = new();
    private static readonly object AudioLock = new();
    private static volatile bool _exitRequested;

    private static GlobalSystemMediaTransportControlsSessionManager? _mediaManager;
    private static IAudioEndpointVolume? _endpointVolume;
    private static IAudioMeterInformation? _audioMeter;
    private static IAudioMeterInformation? _audioMeterSecondary;
    private static string? _lastAudioDeviceId;
    private static int _lastKnownVolume = 50;
    private static bool _lastKnownMuted;

    private static string _cachedTrackKey = "";
    private static string? _cachedArtworkDataUrl;

    private static ulong _prevIdle;
    private static ulong _prevKernel;
    private static ulong _prevUser;
    private static double _cpuPercent;

    private static string _lastClipboardText = "";

    public static async Task Main(string[] args)
    {
        try { NativeMethods.SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = Encoding.UTF8;

        InitAudio();
        await InitMediaAsync();

        if (args.Contains("--once"))
        {
            var media = await ReadMediaSnapshotAsync();
            var sys = ReadSystemSnapshot();
            var audio = ReadAudioSnapshot();
            var privacy = ReadPrivacySnapshot();
            Emit(new { type = "snapshot", media, audio, sys, privacy });
            return;
        }

        // Command listener thread
        _ = Task.Run(ListenCommandsAsync);

        // Clipboard STA polling thread
        StartClipboardWatcher();

        Emit(new { type = "ready", pid = Environment.ProcessId });

        int tick = 0;
        int lastVol = -1;
        bool? lastMute = null;
        int lastCursorX = -1, lastCursorY = -1;
        bool lastLeftDown = false;

        while (!_exitRequested)
        {
            try
            {
                // Fast loop: 40ms (~25 FPS) for audio meter, volume HUD detection & mouse drag state
                if (NativeMethods.GetCursorPos(out var pt))
                {
                    bool leftDown = (NativeMethods.GetAsyncKeyState(0x01) & 0x8000) != 0;
                    if (Math.Abs(pt.X - lastCursorX) > 2 || Math.Abs(pt.Y - lastCursorY) > 2 || leftDown != lastLeftDown)
                    {
                        lastCursorX = pt.X;
                        lastCursorY = pt.Y;
                        lastLeftDown = leftDown;
                        Emit(new { type = "cursor", x = pt.X, y = pt.Y, leftDown });
                    }
                }

                var audio = ReadAudioSnapshot();
                bool volChanged = lastVol != -1 && (audio.volume != lastVol || audio.muted != lastMute);
                lastVol = audio.volume;
                lastMute = audio.muted;

                Emit(new
                {
                    type = "audio",
                    audio.volume,
                    audio.muted,
                    audio.peak,
                    audio.leftPeak,
                    audio.rightPeak,
                    volChanged
                });

                // Every ~480ms (12 ticks): Media snapshot
                if (tick % 12 == 0)
                {
                    var media = await ReadMediaSnapshotAsync();
                    Emit(new { type = "media", media });
                }

                // Every ~1400ms (35 ticks): System + Privacy indicators + Default Audio Device switch check
                if (tick % 35 == 0)
                {
                    CheckAudioDeviceChanged();
                    var sys = ReadSystemSnapshot();
                    var privacy = ReadPrivacySnapshot();
                    Emit(new { type = "telemetry", sys, privacy });
                }

                tick++;
            }
            catch (Exception ex)
            {
                Emit(new { type = "error", message = ex.Message });
            }

            await Task.Delay(40);
        }
    }

    private static void Emit(object payload)
    {
        try
        {
            var json = JsonSerializer.Serialize(payload);
            lock (WriteLock)
            {
                Console.Out.WriteLine(json);
                Console.Out.Flush();
            }
        }
        catch { }
    }

    private static void ReleaseAudioComObjects()
    {
        try { if (_endpointVolume != null) Marshal.ReleaseComObject(_endpointVolume); } catch { }
        try { if (_audioMeter != null) Marshal.ReleaseComObject(_audioMeter); } catch { }
        try { if (_audioMeterSecondary != null) Marshal.ReleaseComObject(_audioMeterSecondary); } catch { }
        _endpointVolume = null;
        _audioMeter = null;
        _audioMeterSecondary = null;
    }

    private static void CheckAudioDeviceChanged()
    {
        try
        {
            var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            int hr = enumerator.GetDefaultAudioEndpoint(0 /* eRender */, 0 /* eConsole */, out var device);
            string? devId = null;
            if (hr == 0 && device != null)
            {
                device.GetId(out devId);
                try { Marshal.ReleaseComObject(device); } catch { }
            }
            try { Marshal.ReleaseComObject(enumerator); } catch { }

            lock (AudioLock)
            {
                if (_endpointVolume == null || _audioMeter == null || (devId != null && devId != _lastAudioDeviceId))
                {
                    InitAudioLocked();
                }
            }
        }
        catch { }
    }

    private static void InitAudio()
    {
        lock (AudioLock)
        {
            InitAudioLocked();
        }
    }

    private static void InitAudioLocked()
    {
        ReleaseAudioComObjects();
        try
        {
            var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            if (enumerator.GetDefaultAudioEndpoint(0 /* eRender */, 0 /* eConsole */, out var device) == 0 && device != null)
            {
                device.GetId(out _lastAudioDeviceId);

                Guid iidVol = typeof(IAudioEndpointVolume).GUID;
                if (device.Activate(ref iidVol, 23 /* CLSCTX_ALL */, IntPtr.Zero, out var volObj) == 0)
                    _endpointVolume = volObj as IAudioEndpointVolume;

                Guid iidMeter = typeof(IAudioMeterInformation).GUID;
                if (device.Activate(ref iidMeter, 23 /* CLSCTX_ALL */, IntPtr.Zero, out var meterObj) == 0)
                    _audioMeter = meterObj as IAudioMeterInformation;

                try { Marshal.ReleaseComObject(device); } catch { }
            }

            if (enumerator.GetDefaultAudioEndpoint(0 /* eRender */, 1 /* eMultimedia */, out var mmDevice) == 0 && mmDevice != null)
            {
                Guid iidMeter = typeof(IAudioMeterInformation).GUID;
                if (mmDevice.Activate(ref iidMeter, 23 /* CLSCTX_ALL */, IntPtr.Zero, out var meterObj2) == 0)
                    _audioMeterSecondary = meterObj2 as IAudioMeterInformation;

                try { Marshal.ReleaseComObject(mmDevice); } catch { }
            }
            try { Marshal.ReleaseComObject(enumerator); } catch { }
        }
        catch
        {
            ReleaseAudioComObjects();
        }
    }

    private static async Task InitMediaAsync()
    {
        try
        {
            _mediaManager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        }
        catch
        {
            _mediaManager = null;
        }
    }

    private sealed record AudioSnapshot(int volume, bool muted, double peak, double leftPeak, double rightPeak);

    private static AudioSnapshot ReadAudioSnapshot()
    {
        int volume = _lastKnownVolume;
        bool muted = _lastKnownMuted;
        float peak = 0f;
        float left = 0f, right = 0f;

        lock (AudioLock)
        {
            try
            {
                if (_endpointVolume != null)
                {
                    if (_endpointVolume.GetMasterVolumeLevelScalar(out float level) == 0 &&
                        _endpointVolume.GetMute(out bool m) == 0)
                    {
                        volume = (int)Math.Round(Math.Clamp(level, 0f, 1f) * 100f);
                        muted = m;
                        _lastKnownVolume = volume;
                        _lastKnownMuted = muted;
                    }
                }
                if (_audioMeter != null && _audioMeter.GetPeakValue(out peak) == 0)
                {
                    _audioMeter.GetMeteringChannelCount(out int channels);
                    if (channels >= 2)
                    {
                        var vals = new float[channels];
                        _audioMeter.GetChannelsPeakValues(channels, vals);
                        left = vals[0];
                        right = vals[1];
                    }
                    else
                    {
                        left = peak;
                        right = peak;
                    }
                }
                if (_audioMeterSecondary != null && peak < 0.002f && _audioMeterSecondary.GetPeakValue(out float peak2) == 0)
                {
                    if (peak2 > peak)
                    {
                        peak = peak2;
                        _audioMeterSecondary.GetMeteringChannelCount(out int ch2);
                        if (ch2 >= 2)
                        {
                            var vals2 = new float[ch2];
                            _audioMeterSecondary.GetChannelsPeakValues(ch2, vals2);
                            left = vals2[0];
                            right = vals2[1];
                        }
                        else
                        {
                            left = peak2;
                            right = peak2;
                        }
                    }
                }
            }
            catch
            {
                InitAudioLocked();
            }
        }

        return new AudioSnapshot(
            volume,
            muted,
            Math.Round(peak, 3),
            Math.Round(left, 3),
            Math.Round(right, 3)
        );
    }

    private static GlobalSystemMediaTransportControlsSession? GetActiveSession()
    {
        if (_mediaManager == null) return null;
        var session = _mediaManager.GetCurrentSession();
        if (session != null) return session;
        return _mediaManager.GetSessions().FirstOrDefault();
    }

    private static async Task<object?> ReadMediaSnapshotAsync()
    {
        try
        {
            if (_mediaManager == null)
            {
                await InitMediaAsync();
                if (_mediaManager == null) return null;
            }

            var session = GetActiveSession();
            if (session == null)
            {
                _cachedTrackKey = "";
                _cachedArtworkDataUrl = null;
                return null;
            }

            var props = await session.TryGetMediaPropertiesAsync();
            if (props == null || (string.IsNullOrWhiteSpace(props.Title) && string.IsNullOrWhiteSpace(props.Artist)))
            {
                _cachedTrackKey = "";
                _cachedArtworkDataUrl = null;
                return null;
            }

            var playback = session.GetPlaybackInfo();
            var timeline = session.GetTimelineProperties();

            bool isPlaying = playback?.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
            double posSec = timeline?.Position.TotalSeconds ?? 0;
            double durSec = timeline?.EndTime.TotalSeconds ?? 0;

            if (isPlaying && timeline != null && timeline.LastUpdatedTime != default)
            {
                var elapsed = (DateTimeOffset.UtcNow - timeline.LastUpdatedTime).TotalSeconds;
                if (elapsed > 0 && elapsed < 3600)
                {
                    posSec = Math.Min(durSec > 0 ? durSec : posSec + elapsed, posSec + elapsed);
                }
            }

            string trackKey = $"{props.Title}|{props.Artist}|{props.AlbumTitle}";
            bool trackChanged = trackKey != _cachedTrackKey;
            bool artworkFreshlyLoaded = false;
            if (trackChanged)
            {
                _cachedTrackKey = trackKey;
                _cachedArtworkDataUrl = await ReadArtworkDataUrlAsync(props.Thumbnail);
                artworkFreshlyLoaded = true;
            }
            else if (_cachedArtworkDataUrl == null && props.Thumbnail != null)
            {
                _cachedArtworkDataUrl = await ReadArtworkDataUrlAsync(props.Thumbnail);
                artworkFreshlyLoaded = _cachedArtworkDataUrl != null;
            }

            string rawSource = session.SourceAppUserModelId ?? "";
            string appName = CleanAppName(rawSource);

            return new
            {
                trackKey,
                title = props.Title ?? "",
                artist = props.Artist ?? "",
                album = props.AlbumTitle ?? "",
                app = appName,
                isPlaying,
                positionSec = Math.Round(Math.Max(0, posSec), 1),
                durationSec = Math.Round(Math.Max(0, durSec), 1),
                artwork = artworkFreshlyLoaded ? _cachedArtworkDataUrl : (_cachedArtworkDataUrl != null ? "__CACHED__" : null)
            };
        }
        catch
        {
            return null;
        }
    }

    private static async Task<string?> ReadArtworkDataUrlAsync(IRandomAccessStreamReference? thumbRef)
    {
        if (thumbRef == null) return null;
        try
        {
            using var stream = await thumbRef.OpenReadAsync();
            if (stream == null || stream.Size == 0 || stream.Size > 8_000_000) return null;

            var bytes = new byte[stream.Size];
            using var reader = new DataReader(stream);
            await reader.LoadAsync((uint)stream.Size);
            reader.ReadBytes(bytes);

            string mime = "image/png";
            if (bytes.Length > 3 && bytes[0] == 0xFF && bytes[1] == 0xD8) mime = "image/jpeg";
            else if (bytes.Length > 12 && bytes[8] == (byte)'W' && bytes[9] == (byte)'E') mime = "image/webp";

            return $"data:{mime};base64,{Convert.ToBase64String(bytes)}";
        }
        catch
        {
            return null;
        }
    }

    private static object ReadSystemSnapshot()
    {
        // CPU
        if (NativeMethods.GetSystemTimes(out var idleFt, out var kernelFt, out var userFt))
        {
            ulong idle = idleFt.ToUInt64();
            ulong kernel = kernelFt.ToUInt64();
            ulong user = userFt.ToUInt64();

            ulong idleDiff = idle - _prevIdle;
            ulong totalDiff = (kernel - _prevKernel) + (user - _prevUser);
            if (_prevKernel != 0 && totalDiff > 0)
            {
                _cpuPercent = Math.Clamp((1.0 - (double)idleDiff / totalDiff) * 100.0, 0, 100);
            }
            _prevIdle = idle;
            _prevKernel = kernel;
            _prevUser = user;
        }

        // RAM
        var mem = new NativeMethods.MEMORYSTATUSEX();
        NativeMethods.GlobalMemoryStatusEx(mem);
        double totalGb = mem.ullTotalPhys / (1024.0 * 1024 * 1024);
        double usedGb = (mem.ullTotalPhys - mem.ullAvailPhys) / (1024.0 * 1024 * 1024);

        // Battery
        var pwr = SystemInformation.PowerStatus;
        bool hasBattery = (pwr.BatteryChargeStatus & BatteryChargeStatus.NoSystemBattery) == 0;
        int batteryPct = hasBattery ? (int)Math.Round(pwr.BatteryLifePercent * 100) : 100;
        bool isCharging = pwr.PowerLineStatus == PowerLineStatus.Online;

        return new
        {
            cpu = Math.Round(_cpuPercent, 1),
            ramPercent = (int)mem.dwMemoryLoad,
            ramUsedGb = Math.Round(usedGb, 1),
            ramTotalGb = Math.Round(totalGb, 1),
            hasBattery,
            batteryPercent = Math.Clamp(batteryPct, 0, 100),
            isCharging
        };
    }

    private static object ReadPrivacySnapshot()
    {
        var micApps = GetActiveCapabilityApps("microphone");
        var camApps = GetActiveCapabilityApps("webcam");
        return new
        {
            micActive = micApps.Count > 0,
            micApps,
            camActive = camApps.Count > 0,
            camApps
        };
    }

    private static List<string> GetActiveCapabilityApps(string capability)
    {
        var active = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            string basePath = $@"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\{capability}";
            using var root = Registry.CurrentUser.OpenSubKey(basePath);
            if (root == null) return active.ToList();

            foreach (var subName in root.GetSubKeyNames())
            {
                using var sub = root.OpenSubKey(subName);
                if (sub == null) continue;

                if (subName.Equals("NonPackaged", StringComparison.OrdinalIgnoreCase))
                {
                    foreach (var npName in sub.GetSubKeyNames())
                    {
                        using var npKey = sub.OpenSubKey(npName);
                        if (IsKeyCurrentlyActive(npKey))
                        {
                            active.Add(CleanAppName(npName));
                        }
                    }
                }
                else if (IsKeyCurrentlyActive(sub))
                {
                    active.Add(CleanAppName(subName));
                }
            }
        }
        catch { }

        return active.Take(3).ToList();
    }

    private static bool IsKeyCurrentlyActive(RegistryKey? key)
    {
        if (key == null) return false;
        try
        {
            var startObj = key.GetValue("LastUsedTimeStart");
            var stopObj = key.GetValue("LastUsedTimeStop");
            if (startObj is long start && stopObj is long stop)
            {
                return start > 0 && stop == 0;
            }
        }
        catch { }
        return false;
    }

    private static string CleanAppName(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "System";
        // Handle registry paths like C:#Users#...#Discord.exe
        string normalized = raw.Replace('#', '\\');
        if (normalized.Contains('\\'))
        {
            normalized = Path.GetFileNameWithoutExtension(normalized);
        }
        if (normalized.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
        {
            normalized = normalized[..^4];
        }
        if (normalized.Contains('_'))
        {
            // UWP package family name like SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify
            var bangIdx = normalized.LastIndexOf('!');
            if (bangIdx >= 0 && bangIdx < normalized.Length - 1)
                normalized = normalized[(bangIdx + 1)..];
            else
                normalized = normalized.Split('_')[0].Split('.').LastOrDefault() ?? normalized;
        }
        if (normalized.Length > 1)
        {
            return char.ToUpperInvariant(normalized[0]) + normalized[1..];
        }
        return normalized;
    }

    private static void StartClipboardWatcher()
    {
        var thread = new Thread(() =>
        {
            uint lastSeq = 0;
            while (!_exitRequested)
            {
                try
                {
                    uint seq = NativeMethods.GetClipboardSequenceNumber();
                    if (seq != lastSeq)
                    {
                        lastSeq = seq;
                        if (Clipboard.ContainsText())
                        {
                            bool oversized = false;
                            if (NativeMethods.OpenClipboard(IntPtr.Zero))
                            {
                                try
                                {
                                    IntPtr hData = NativeMethods.GetClipboardData(13 /* CF_UNICODETEXT */);
                                    if (hData != IntPtr.Zero && NativeMethods.GlobalSize(hData).ToUInt64() > 32768)
                                        oversized = true;
                                }
                                finally
                                {
                                    NativeMethods.CloseClipboard();
                                }
                            }

                            if (!oversized)
                            {
                                string text = Clipboard.GetText()?.Trim() ?? "";
                                if (!string.IsNullOrEmpty(text) && text.Length <= 4000 && text != _lastClipboardText)
                                {
                                    bool isFirst = string.IsNullOrEmpty(_lastClipboardText);
                                    _lastClipboardText = text;
                                    Emit(new
                                    {
                                        type = "clipboard",
                                        text,
                                        silent = isFirst
                                    });
                                }
                            }
                        }
                    }
                }
                catch { }
                Thread.Sleep(650);
            }
        })
        {
            IsBackground = true
        };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    private static async Task ListenCommandsAsync()
    {
        while (!_exitRequested)
        {
            string? line = await Console.In.ReadLineAsync();
            if (line == null)
            {
                _exitRequested = true;
                break;
            }
            if (string.IsNullOrWhiteSpace(line)) continue;

            try
            {
                using var doc = JsonDocument.Parse(line);
                var root = doc.RootElement;
                string cmd = root.GetProperty("cmd").GetString() ?? "";

                switch (cmd)
                {
                    case "media_play_pause":
                        await ExecuteMediaCommandAsync(s => s.TryTogglePlayPauseAsync().AsTask(), NativeMethods.VK_MEDIA_PLAY_PAUSE);
                        break;
                    case "media_next":
                        await ExecuteMediaCommandAsync(s => s.TrySkipNextAsync().AsTask(), NativeMethods.VK_MEDIA_NEXT_TRACK);
                        break;
                    case "media_prev":
                        await ExecuteMediaCommandAsync(s => s.TrySkipPreviousAsync().AsTask(), NativeMethods.VK_MEDIA_PREV_TRACK);
                        break;
                    case "media_seek":
                        if (root.TryGetProperty("positionSec", out var posProp))
                        {
                            double sec = posProp.GetDouble();
                            var session = GetActiveSession();
                            if (session != null)
                            {
                                long ticks = (long)(Math.Max(0, sec) * 10_000_000L);
                                await session.TryChangePlaybackPositionAsync(ticks);
                            }
                        }
                        break;
                    case "set_volume":
                        if (root.TryGetProperty("volume", out var volProp))
                        {
                            float scalar = Math.Clamp(volProp.GetSingle() / 100f, 0f, 1f);
                            Guid ctx = Guid.Empty;
                            lock (AudioLock)
                            {
                                if (_endpointVolume == null) InitAudioLocked();
                                _endpointVolume?.SetMasterVolumeLevelScalar(scalar, ref ctx);
                                if (scalar > 0) _endpointVolume?.SetMute(false, ref ctx);
                            }
                        }
                        break;
                    case "toggle_mute":
                        {
                            Guid ctx = Guid.Empty;
                            lock (AudioLock)
                            {
                                if (_endpointVolume == null) InitAudioLocked();
                                if (_endpointVolume != null && _endpointVolume.GetMute(out bool muted) == 0)
                                {
                                    _endpointVolume.SetMute(!muted, ref ctx);
                                }
                            }
                        }
                        break;
                    case "lock_screen":
                        NativeMethods.LockWorkStation();
                        break;
                }
            }
            catch (Exception ex)
            {
                Emit(new { type = "cmd_error", message = ex.Message });
            }
        }
    }

    private static async Task ExecuteMediaCommandAsync(Func<GlobalSystemMediaTransportControlsSession, Task<bool>> action, byte fallbackVk)
    {
        try
        {
            var session = GetActiveSession();
            if (session != null)
            {
                bool ok = await action(session);
                if (ok) return;
            }
        }
        catch { }

        NativeMethods.keybd_event(fallbackVk, 0, 0, UIntPtr.Zero);
        NativeMethods.keybd_event(fallbackVk, 0, NativeMethods.KEYEVENTF_KEYUP, UIntPtr.Zero);
    }
}
