package com.banister.spinefit;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends BridgeActivity implements TextToSpeech.OnInitListener {
    private static final int REQ_BLE_PERMS = 4728;
    private static final int REQ_GPS_PERMS = 4729;
    private static final int REQ_NOTIF_PERMS = 4730;
    private static final long HR_SCAN_TIMEOUT_MS = 15000L;
    private static final long HR_RECONNECT_DELAY_MS = 2000L;
    private static final int HR_MAX_RECONNECT_ATTEMPTS = 3;
    private static final UUID UUID_HR_SERVICE = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb");
    private static final UUID UUID_HR_MEASUREMENT = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb");
    private static final UUID UUID_CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    private TextToSpeech tts;
    private boolean ttsReady = false;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean downloadInFlight = false;
    private File pendingApkFile = null;
    private boolean awaitingInstallPermission = false;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object hrLock = new Object();
    private BluetoothGatt hrGatt = null;
    private BluetoothLeScanner hrScanner = null;
    private ScanCallback hrScanCallback = null;
    private volatile boolean hrScanning = false;
    private volatile boolean hrUserDisconnected = false;
    private String hrTargetAddress = null;
    private String hrTargetName = null;
    private int hrReconnectAttempts = 0;
    private Runnable pendingBleAction = null;
    private Runnable scanTimeoutRunnable = null;
    private Runnable reconnectRunnable = null;
    private final ConcurrentHashMap<String, Boolean> seenScanDevices = new ConcurrentHashMap<>();

    private LocationManager gpsManager = null;
    private LocationListener gpsListener = null;
    private volatile boolean gpsActive = false;
    private Runnable pendingGpsAction = null;
    private volatile boolean workoutServiceRunning = false;

    /* Native audio & background Zone 2 runner state */
    private volatile boolean activityInForeground = true;
    private final ExecutorService audioExecutor = Executors.newSingleThreadExecutor();
    private AudioManager audioManager = null;
    private AudioFocusRequest audioFocusRequest = null;
    private final AtomicBoolean ttsFocusActive = new AtomicBoolean(false);
    private final AtomicInteger cueFocusCount = new AtomicInteger(0);
    private final Object focusLock = new Object();

    private volatile boolean bgCardioRunning = false;
    private volatile boolean bgFinishedPending = false;
    private int bgCardioIdx = 0;
    private long bgCardioSegEndElapsed = 0L;
    private int bgCardioLastTick = -1;
    private long bgCardioLastSegSwitchMs = 0L;
    private boolean bgVoiceEnabled = true;
    private boolean bgSoundEnabled = true;
    private boolean bgHrAlertsEnabled = true;
    private boolean bgKmVoiceEnabled = true;
    private int bgZ2Low = 126;
    private int bgZ2High = 138;
    private String bgPlanLabel = "Zone 2";
    private JSONArray bgCardioSegs = null;
    private long bgHighSinceMs = 0L;
    private long bgInZoneSinceMs = 0L;
    private long bgLastAlertMs = 0L;
    private boolean bgAlertedHigh = false;
    private int bgLastBpm = 0;
    private double bgDistM = 0.0;
    private double bgCurKmStartDistM = 0.0;
    private long bgCurKmStartElapsed = 0L;
    private int bgCompletedKms = 0;
    private long bgCurKmHrSum = 0L;
    private int bgCurKmHrCount = 0;
    private boolean bgHasLastFix = false;
    private double bgLastFixLat = 0.0;
    private double bgLastFixLon = 0.0;
    private long bgLastFixTs = 0L;
    private int bgGlitchCount = 0;
    private long bgLastNotifMs = 0L;
    private boolean bgTickScheduled = false;

    private final Runnable bgCardioTickRunnable = new Runnable() {
        @Override
        public void run() {
            bgTickScheduled = false;
            if (activityInForeground || !bgCardioRunning) return;
            tickBgCardio();
            if (!activityInForeground && bgCardioRunning) {
                bgTickScheduled = true;
                mainHandler.postDelayed(this, 200L);
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Dark system bars matching SpineFit OLED palette
        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#0b1120"));
        window.setNavigationBarColor(Color.parseColor("#0b1120"));
        WindowCompat.getInsetsController(window, window.getDecorView())
                .setAppearanceLightStatusBars(false);
        WindowCompat.getInsetsController(window, window.getDecorView())
                .setAppearanceLightNavigationBars(false);

        // Keep screen on by default while workout companion is open
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        tts = new TextToSpeech(this, this);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new SpineFitBridge(), "SpineFitNative");
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        activityInForeground = false;
        if (bgCardioRunning) {
            long leftMs = Math.max(0L, bgCardioSegEndElapsed - SystemClock.elapsedRealtime());
            pushBgCardioNotification(leftMs);
            if (!bgTickScheduled) {
                bgTickScheduled = true;
                mainHandler.post(bgCardioTickRunnable);
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        activityInForeground = true;
        mainHandler.removeCallbacks(bgCardioTickRunnable);
        bgTickScheduled = false;
        if (bgCardioSegs != null) {
            if (bgFinishedPending) {
                bgFinishedPending = false;
                emitNativeCardioSync(bgCardioIdx, 0L, false, true);
            } else if (bgCardioRunning) {
                long remMs = Math.max(0L, bgCardioSegEndElapsed - SystemClock.elapsedRealtime());
                emitNativeCardioSync(bgCardioIdx, remMs, true, false);
            }
        }
        if (awaitingInstallPermission && pendingApkFile != null && pendingApkFile.exists()) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls()) {
                awaitingInstallPermission = false;
                launchApkInstaller(pendingApkFile);
            }
        }
    }

    @Override
    public void onInit(int status) {
        if (status == TextToSpeech.SUCCESS && tts != null) {
            int res = tts.setLanguage(Locale.UK);
            if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.US);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                tts.setAudioAttributes(attrs);
            }
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {}

                @Override
                public void onDone(String utteranceId) {
                    setTtsFocus(false);
                }

                @Override
                public void onError(String utteranceId) {
                    setTtsFocus(false);
                }

                @Override
                public void onStop(String utteranceId, boolean interrupted) {
                    setTtsFocus(false);
                }
            });
            ttsReady = true;
        }
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(bgCardioTickRunnable);
        bgTickScheduled = false;
        bgCardioRunning = false;
        doStopHrScan();
        doDisconnectHr(true);
        doStopGps(true);
        doStopWorkoutService();
        mainHandler.removeCallbacksAndMessages(null);
        releaseAudioFocusNow();
        audioExecutor.shutdownNow();
        executor.shutdownNow();
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        super.onDestroy();
    }

    /* ---------------- BLE Heart Rate (0x180D / 0x2A37) ---------------- */

    private void emitHrEvent(JSONObject obj) {
        if (obj == null) return;
        final String payload = obj.toString();
        runOnUiThread(() -> {
            try {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) return;
                webView.evaluateJavascript("window.__sfHrEvent && window.__sfHrEvent(" + payload + ");", null);
            } catch (Exception ignored) {}
        });
    }

    private void emitHrError(String code, String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("type", "error");
            obj.put("code", code != null ? code : "error");
            obj.put("message", message != null ? message : "Bluetooth error.");
            emitHrEvent(obj);
        } catch (Exception ignored) {}
    }

    private boolean hasBlePermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED
                    && ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private BluetoothAdapter getBleAdapter() {
        BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
        return bm != null ? bm.getAdapter() : null;
    }

    @SuppressLint("MissingPermission")
    private void ensureBleReady(Runnable action) {
        if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) {
            emitHrError("unsupported", "Bluetooth Low Energy is not available on this device.");
            return;
        }
        BluetoothAdapter adapter = getBleAdapter();
        if (adapter == null) {
            emitHrError("unsupported", "Bluetooth adapter is not available.");
            return;
        }
        if (!hasBlePermissions()) {
            pendingBleAction = action;
            final String[] perms = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    ? new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT}
                    : new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
            runOnUiThread(() -> ActivityCompat.requestPermissions(this, perms, REQ_BLE_PERMS));
            return;
        }
        if (!adapter.isEnabled()) {
            emitHrError("bluetooth_off", "Bluetooth is turned off. Enable Bluetooth and try again.");
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE));
                } catch (Exception ignored) {}
            });
            return;
        }
        mainHandler.post(action);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_GPS_PERMS) {
            Runnable action = pendingGpsAction;
            pendingGpsAction = null;
            boolean granted = false;
            for (int res : grantResults) {
                if (res == PackageManager.PERMISSION_GRANTED) {
                    granted = true;
                    break;
                }
            }
            if (!granted) {
                emitGpsError("permission_denied", "Allow Location permission for SpineFit to track run distance via GPS.");
                return;
            }
            if (action != null) mainHandler.post(action);
            return;
        }
        if (requestCode != REQ_BLE_PERMS) return;
        Runnable action = pendingBleAction;
        pendingBleAction = null;
        boolean granted = grantResults.length > 0;
        for (int res : grantResults) {
            if (res != PackageManager.PERMISSION_GRANTED) {
                granted = false;
                break;
            }
        }
        if (!granted) {
            emitHrError("permission_denied", "Allow Nearby Devices (Bluetooth) permission for SpineFit to read your Garmin heart rate.");
            return;
        }
        if (action != null) {
            BluetoothAdapter adapter = getBleAdapter();
            if (adapter == null || !adapter.isEnabled()) {
                emitHrError("bluetooth_off", "Bluetooth is turned off. Enable Bluetooth and try again.");
                try {
                    startActivity(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE));
                } catch (Exception ignored) {}
                return;
            }
            mainHandler.post(action);
        }
    }

    @SuppressLint("MissingPermission")
    private String safeDeviceName(BluetoothDevice device, ScanRecord record) {
        String name = record != null ? record.getDeviceName() : null;
        if (name == null || name.trim().isEmpty()) {
            try {
                name = device != null ? device.getName() : null;
            } catch (Exception ignored) {}
        }
        return name != null ? name.trim() : "";
    }

    private void maybeEmitFoundDevice(String address, String name, int rssi, boolean hasHrService, boolean bonded) {
        if (address == null || address.isEmpty()) return;
        if (!hasHrService && (name == null || name.isEmpty())) return;
        Boolean prev = seenScanDevices.get(address);
        if (prev != null && (prev || !hasHrService)) return;
        seenScanDevices.put(address, hasHrService || Boolean.TRUE.equals(prev));
        try {
            JSONObject obj = new JSONObject();
            obj.put("type", "device_found");
            obj.put("address", address);
            obj.put("name", (name != null && !name.isEmpty()) ? name : "HR Sensor");
            obj.put("rssi", rssi);
            obj.put("hasHrService", hasHrService);
            obj.put("bonded", bonded);
            emitHrEvent(obj);
        } catch (Exception ignored) {}
    }

    @SuppressLint("MissingPermission")
    private void doStartHrScan() {
        doStopHrScan();
        seenScanDevices.clear();

        BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
        if (adapter == null || !adapter.isEnabled()) {
            emitHrError("bluetooth_off", "Bluetooth is turned off. Enable Bluetooth and try again.");
            return;
        }
        hrScanner = adapter.getBluetoothLeScanner();
        if (hrScanner == null) {
            emitHrError("bluetooth_error", "Could not start Bluetooth LE scanner.");
            return;
        }

        try {
            JSONObject started = new JSONObject();
            started.put("type", "scan_started");
            emitHrEvent(started);
        } catch (Exception ignored) {}

        // Emit already-connected GATT devices & bonded LE/Dual devices so watches held by Garmin Connect still show up
        try {
            List<BluetoothDevice> connected = bm.getConnectedDevices(BluetoothProfile.GATT);
            if (connected != null) {
                for (BluetoothDevice d : connected) {
                    maybeEmitFoundDevice(d.getAddress(), safeDeviceName(d, null), 0, false, true);
                }
            }
        } catch (Exception ignored) {}

        try {
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded != null) {
                for (BluetoothDevice d : bonded) {
                    int dtype = d.getType();
                    if (dtype == BluetoothDevice.DEVICE_TYPE_CLASSIC) continue;
                    maybeEmitFoundDevice(d.getAddress(), safeDeviceName(d, null), 0, false, true);
                }
            }
        } catch (Exception ignored) {}

        final ParcelUuid hrParcel = new ParcelUuid(UUID_HR_SERVICE);
        hrScanCallback = new ScanCallback() {
            @Override
            public void onScanResult(int callbackType, ScanResult result) {
                if (result == null || result.getDevice() == null) return;
                BluetoothDevice dev = result.getDevice();
                ScanRecord rec = result.getScanRecord();
                boolean hasHr = false;
                if (rec != null) {
                    List<ParcelUuid> uuids = rec.getServiceUuids();
                    if (uuids != null && uuids.contains(hrParcel)) {
                        hasHr = true;
                    }
                }
                String name = safeDeviceName(dev, rec);
                maybeEmitFoundDevice(dev.getAddress(), name, result.getRssi(), hasHr, false);
            }

            @Override
            public void onScanFailed(int errorCode) {
                hrScanning = false;
                emitHrError("scan_failed", "Bluetooth scan failed (code " + errorCode + "). Try again.");
                try {
                    JSONObject stopped = new JSONObject();
                    stopped.put("type", "scan_stopped");
                    emitHrEvent(stopped);
                } catch (Exception ignored) {}
            }
        };

        try {
            ScanSettings settings = new ScanSettings.Builder()
                    .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                    .build();
            hrScanner.startScan(null, settings, hrScanCallback);
            hrScanning = true;
            scanTimeoutRunnable = this::doStopHrScan;
            mainHandler.postDelayed(scanTimeoutRunnable, HR_SCAN_TIMEOUT_MS);
        } catch (Exception e) {
            hrScanning = false;
            hrScanCallback = null;
            emitHrError("scan_failed", "Could not start scan: " + e.getMessage());
        }
    }

    @SuppressLint("MissingPermission")
    private void doStopHrScan() {
        if (scanTimeoutRunnable != null) {
            mainHandler.removeCallbacks(scanTimeoutRunnable);
            scanTimeoutRunnable = null;
        }
        boolean wasScanning = hrScanning;
        hrScanning = false;
        ScanCallback cb = hrScanCallback;
        hrScanCallback = null;
        BluetoothLeScanner scanner = hrScanner;
        if (cb != null && scanner != null && hasBlePermissions()) {
            try {
                scanner.stopScan(cb);
            } catch (Exception ignored) {}
        }
        if (wasScanning) {
            try {
                JSONObject stopped = new JSONObject();
                stopped.put("type", "scan_stopped");
                emitHrEvent(stopped);
            } catch (Exception ignored) {}
        }
    }

    @SuppressLint("MissingPermission")
    private void closeHrGattLocked() {
        if (hrGatt != null) {
            try {
                hrGatt.disconnect();
            } catch (Exception ignored) {}
            try {
                hrGatt.close();
            } catch (Exception ignored) {}
            hrGatt = null;
        }
    }

    @SuppressLint("MissingPermission")
    private void doDisconnectHr(boolean silent) {
        hrUserDisconnected = true;
        hrTargetAddress = null;
        hrReconnectAttempts = 0;
        if (reconnectRunnable != null) {
            mainHandler.removeCallbacks(reconnectRunnable);
            reconnectRunnable = null;
        }
        synchronized (hrLock) {
            closeHrGattLocked();
        }
        if (!silent) {
            try {
                JSONObject obj = new JSONObject();
                obj.put("type", "disconnected");
                obj.put("message", "Heart rate sensor disconnected.");
                emitHrEvent(obj);
            } catch (Exception ignored) {}
        }
    }

    @SuppressLint("MissingPermission")
    private void doConnectHrDevice(String address) {
        if (address == null || !BluetoothAdapter.checkBluetoothAddress(address)) {
            emitHrError("invalid_address", "Invalid Bluetooth device address.");
            return;
        }
        doStopHrScan();
        if (reconnectRunnable != null) {
            mainHandler.removeCallbacks(reconnectRunnable);
            reconnectRunnable = null;
        }
        BluetoothAdapter adapter = getBleAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            emitHrError("bluetooth_off", "Bluetooth is turned off. Enable Bluetooth and try again.");
            return;
        }

        final BluetoothDevice device;
        try {
            device = adapter.getRemoteDevice(address);
        } catch (IllegalArgumentException e) {
            emitHrError("invalid_address", "Could not find Bluetooth device.");
            return;
        }

        String name = safeDeviceName(device, null);
        if (name.isEmpty()) {
            name = (hrTargetName != null && !hrTargetName.isEmpty() && address.equals(hrTargetAddress))
                    ? hrTargetName : "HR Sensor";
        }

        hrUserDisconnected = false;
        hrTargetAddress = address;
        hrTargetName = name;
        openHrGatt(device, address, name);
    }

    @SuppressLint("MissingPermission")
    private void openHrGatt(BluetoothDevice device, String address, String name) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("type", hrReconnectAttempts > 0 ? "reconnecting" : "connecting");
            obj.put("address", address);
            obj.put("name", name);
            if (hrReconnectAttempts > 0) obj.put("attempt", hrReconnectAttempts);
            emitHrEvent(obj);
        } catch (Exception ignored) {}

        synchronized (hrLock) {
            closeHrGattLocked();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                hrGatt = device.connectGatt(this, false, hrGattCallback, BluetoothDevice.TRANSPORT_LE);
            } else {
                hrGatt = device.connectGatt(this, false, hrGattCallback);
            }
        }
    }

    private void parseAndEmitHr(byte[] data) {
        if (data == null || data.length < 2) return;
        int flags = data[0] & 0xFF;
        boolean is16Bit = (flags & 0x01) != 0;
        if (is16Bit && data.length < 3) return;
        int bpm = is16Bit
                ? ((data[1] & 0xFF) | ((data[2] & 0xFF) << 8))
                : (data[1] & 0xFF);
        int contactBits = (flags >> 1) & 0x03;
        boolean contact = contactBits != 2; // 2 = sensor contact supported, no contact
        bgLastBpm = bpm;
        if (!activityInForeground && bgCardioRunning && bpm > 25 && bpm < 245) {
            handleBgHrReading(bpm);
        }
        try {
            JSONObject obj = new JSONObject();
            obj.put("type", "bpm");
            obj.put("bpm", bpm);
            obj.put("contact", contact);
            obj.put("ts", System.currentTimeMillis());
            emitHrEvent(obj);
        } catch (Exception ignored) {}
    }

    private final BluetoothGattCallback hrGattCallback = new BluetoothGattCallback() {
        @SuppressLint("MissingPermission")
        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
            synchronized (hrLock) {
                if (gatt != hrGatt) {
                    try { gatt.close(); } catch (Exception ignored) {}
                    return;
                }
            }
            if (status == BluetoothGatt.GATT_SUCCESS && newState == BluetoothProfile.STATE_CONNECTED) {
                hrReconnectAttempts = 0;
                mainHandler.postDelayed(() -> {
                    synchronized (hrLock) {
                        if (gatt != hrGatt || hrUserDisconnected) return;
                        try {
                            gatt.discoverServices();
                        } catch (Exception e) {
                            emitHrError("gatt_error", "Service discovery failed: " + e.getMessage());
                        }
                    }
                }, 200);
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                synchronized (hrLock) {
                    if (gatt == hrGatt) {
                        try { gatt.close(); } catch (Exception ignored) {}
                        hrGatt = null;
                    }
                }
                final String targetAddr = hrTargetAddress;
                final String targetName = hrTargetName != null ? hrTargetName : "HR Sensor";
                if (!hrUserDisconnected && targetAddr != null && hrReconnectAttempts < HR_MAX_RECONNECT_ATTEMPTS) {
                    hrReconnectAttempts++;
                    final int attempt = hrReconnectAttempts;
                    try {
                        JSONObject obj = new JSONObject();
                        obj.put("type", "reconnecting");
                        obj.put("address", targetAddr);
                        obj.put("name", targetName);
                        obj.put("attempt", attempt);
                        emitHrEvent(obj);
                    } catch (Exception ignored) {}
                    if (reconnectRunnable != null) mainHandler.removeCallbacks(reconnectRunnable);
                    reconnectRunnable = () -> {
                        if (hrUserDisconnected || targetAddr == null) return;
                        if (!hasBlePermissions()) return;
                        BluetoothAdapter adapter = getBleAdapter();
                        if (adapter == null || !adapter.isEnabled()) {
                            emitHrError("bluetooth_off", "Bluetooth is turned off.");
                            return;
                        }
                        try {
                            BluetoothDevice dev = adapter.getRemoteDevice(targetAddr);
                            openHrGatt(dev, targetAddr, targetName);
                        } catch (Exception ignored) {}
                    };
                    mainHandler.postDelayed(reconnectRunnable, HR_RECONNECT_DELAY_MS);
                } else {
                    hrTargetAddress = null;
                    try {
                        JSONObject obj = new JSONObject();
                        obj.put("type", "disconnected");
                        obj.put("message", status == 133
                                ? "Connection interrupted (GATT 133). Check Garmin Broadcast Heart Rate is active and retry."
                                : "Heart rate sensor disconnected.");
                        emitHrEvent(obj);
                    } catch (Exception ignored) {}
                }
            }
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            synchronized (hrLock) {
                if (gatt != hrGatt) return;
            }
            String name = hrTargetName != null ? hrTargetName : "HR Sensor";
            String addr = hrTargetAddress != null ? hrTargetAddress : "";
            if (status != BluetoothGatt.GATT_SUCCESS) {
                hrUserDisconnected = true;
                hrTargetAddress = null;
                synchronized (hrLock) { closeHrGattLocked(); }
                emitHrError("no_hr_service", "Could not read services from " + name + " (status " + status + ").");
                return;
            }
            BluetoothGattService hrService = gatt.getService(UUID_HR_SERVICE);
            BluetoothGattCharacteristic hrChar = hrService != null ? hrService.getCharacteristic(UUID_HR_MEASUREMENT) : null;
            if (hrService == null || hrChar == null) {
                hrUserDisconnected = true;
                hrTargetAddress = null;
                synchronized (hrLock) { closeHrGattLocked(); }
                emitHrError("no_hr_service", "Connected to " + name + ", but Heart Rate Broadcast is not active. On your Garmin watch, start Broadcast Heart Rate and retry.");
                return;
            }
            gatt.setCharacteristicNotification(hrChar, true);
            BluetoothGattDescriptor cccd = hrChar.getDescriptor(UUID_CCCD);
            if (cccd == null) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("type", "connected");
                    obj.put("address", addr);
                    obj.put("name", name);
                    emitHrEvent(obj);
                } catch (Exception ignored) {}
                return;
            }
            boolean ok;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                int res = gatt.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                ok = (res == android.bluetooth.BluetoothStatusCodes.SUCCESS);
            } else {
                cccd.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                ok = gatt.writeDescriptor(cccd);
            }
            if (!ok) {
                emitHrError("gatt_error", "Failed to subscribe to heart rate notifications.");
            }
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt gatt, BluetoothGattDescriptor descriptor, int status) {
            synchronized (hrLock) {
                if (gatt != hrGatt) return;
            }
            if (descriptor == null || !UUID_CCCD.equals(descriptor.getUuid())) return;
            if (status == BluetoothGatt.GATT_SUCCESS) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("type", "connected");
                    obj.put("address", hrTargetAddress != null ? hrTargetAddress : "");
                    obj.put("name", hrTargetName != null ? hrTargetName : "HR Sensor");
                    emitHrEvent(obj);
                } catch (Exception ignored) {}
            } else {
                emitHrError("gatt_error", "Failed to subscribe to heart rate notifications (status " + status + ").");
            }
        }

        @Override
        public void onCharacteristicChanged(@NonNull BluetoothGatt gatt, @NonNull BluetoothGattCharacteristic characteristic, @NonNull byte[] value) {
            synchronized (hrLock) {
                if (gatt != hrGatt) return;
            }
            if (UUID_HR_MEASUREMENT.equals(characteristic.getUuid())) {
                parseAndEmitHr(value);
            }
        }

        @SuppressWarnings("deprecation")
        @Override
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return;
            synchronized (hrLock) {
                if (gatt != hrGatt) return;
            }
            if (characteristic != null && UUID_HR_MEASUREMENT.equals(characteristic.getUuid())) {
                parseAndEmitHr(characteristic.getValue());
            }
        }
    };

    /* ---------------- Native GPS Distance Tracking ---------------- */

    private void emitGpsEvent(JSONObject obj) {
        if (obj == null) return;
        final String payload = obj.toString();
        runOnUiThread(() -> {
            try {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) return;
                webView.evaluateJavascript("window.__sfGpsEvent && window.__sfGpsEvent(" + payload + ");", null);
            } catch (Exception ignored) {}
        });
    }

    private void emitGpsError(String code, String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("type", "error");
            obj.put("code", code != null ? code : "error");
            obj.put("message", message != null ? message : "GPS error.");
            emitGpsEvent(obj);
        } catch (Exception ignored) {}
    }

    private boolean hasGpsPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void ensureGpsReady(Runnable action) {
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) {
            emitGpsError("unsupported", "Location service is not available on this device.");
            return;
        }
        if (!hasGpsPermission()) {
            pendingGpsAction = action;
            final String[] perms = new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
            };
            runOnUiThread(() -> ActivityCompat.requestPermissions(this, perms, REQ_GPS_PERMS));
            return;
        }
        mainHandler.post(action);
    }

    @SuppressLint("MissingPermission")
    private void doStartGps() {
        doStopGps(true);
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) {
            emitGpsError("unsupported", "Location service unavailable.");
            return;
        }
        if (!hasGpsPermission()) {
            emitGpsError("permission_denied", "Allow Location permission for SpineFit to track run distance.");
            return;
        }
        boolean gpsEnabled = false;
        boolean netEnabled = false;
        try { gpsEnabled = lm.isProviderEnabled(LocationManager.GPS_PROVIDER); } catch (Exception ignored) {}
        try { netEnabled = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER); } catch (Exception ignored) {}
        if (!gpsEnabled && !netEnabled) {
            emitGpsError("gps_off", "Location / GPS is turned off. Enable Location in Android settings.");
            return;
        }
        gpsManager = lm;
        gpsListener = new LocationListener() {
            @Override
            public void onLocationChanged(@NonNull Location loc) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("type", "fix");
                    obj.put("lat", loc.getLatitude());
                    obj.put("lon", loc.getLongitude());
                    obj.put("acc", loc.hasAccuracy() ? loc.getAccuracy() : 999f);
                    obj.put("hasSpeed", loc.hasSpeed());
                    obj.put("speed", loc.hasSpeed() ? loc.getSpeed() : 0f);
                    obj.put("hasAlt", loc.hasAltitude());
                    obj.put("alt", loc.hasAltitude() ? loc.getAltitude() : 0.0);
                    obj.put("ts", loc.getTime() > 0 ? loc.getTime() : System.currentTimeMillis());
                    emitGpsEvent(obj);
                } catch (Exception ignored) {}
                if (!activityInForeground && bgCardioRunning) {
                    handleBgGpsFix(loc);
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onStatusChanged(String provider, int status, Bundle extras) {}

            @Override
            public void onProviderEnabled(@NonNull String provider) {}

            @Override
            public void onProviderDisabled(@NonNull String provider) {
                if (LocationManager.GPS_PROVIDER.equals(provider)) {
                    emitGpsError("gps_off", "GPS was turned off.");
                }
            }
        };

        try {
            String provider = gpsEnabled ? LocationManager.GPS_PROVIDER : LocationManager.NETWORK_PROVIDER;
            lm.requestLocationUpdates(provider, 1000L, 1.0f, gpsListener, Looper.getMainLooper());
            gpsActive = true;
            JSONObject started = new JSONObject();
            started.put("type", "started");
            started.put("provider", provider);
            emitGpsEvent(started);
        } catch (Exception e) {
            gpsActive = false;
            gpsListener = null;
            emitGpsError("gps_error", "Could not start GPS: " + e.getMessage());
        }
    }

    @SuppressLint("MissingPermission")
    private void doStopGps(boolean silent) {
        boolean wasActive = gpsActive;
        gpsActive = false;
        LocationListener listener = gpsListener;
        gpsListener = null;
        LocationManager lm = gpsManager;
        if (listener != null && lm != null) {
            try {
                lm.removeUpdates(listener);
            } catch (Exception ignored) {}
        }
        if (!silent && wasActive) {
            try {
                JSONObject stopped = new JSONObject();
                stopped.put("type", "stopped");
                emitGpsEvent(stopped);
            } catch (Exception ignored) {}
        }
    }

    /* ---------------- Pocket Mode Foreground Service & Reminders ---------------- */

    private void requestNotifPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_NOTIF_PERMS
                ));
            }
        }
    }

    private void doStartWorkoutService(String title, String body) {
        doStartWorkoutService(title, body, null, 0L, false, 0, 0);
    }

    private void doStartWorkoutService(String title, String body, String subtext, long endEpochMs, boolean useCountdown, int progMax, int progVal) {
        requestNotifPermissionIfNeeded();
        try {
            Intent i = new Intent(this, WorkoutForegroundService.class);
            i.setAction(WorkoutForegroundService.ACTION_START);
            i.putExtra(WorkoutForegroundService.EXTRA_TITLE, title != null ? title : "SpineFit Workout");
            i.putExtra(WorkoutForegroundService.EXTRA_BODY, body != null ? body : "Active workout");
            if (subtext != null) i.putExtra(WorkoutForegroundService.EXTRA_SUBTEXT, subtext);
            i.putExtra(WorkoutForegroundService.EXTRA_END_EPOCH_MS, endEpochMs);
            i.putExtra(WorkoutForegroundService.EXTRA_USE_COUNTDOWN, useCountdown);
            i.putExtra(WorkoutForegroundService.EXTRA_PROG_MAX, progMax);
            i.putExtra(WorkoutForegroundService.EXTRA_PROG_VAL, progVal);
            ContextCompat.startForegroundService(this, i);
            workoutServiceRunning = true;
        } catch (Exception ignored) {}
    }

    private void doUpdateWorkoutService(String title, String body) {
        doUpdateWorkoutService(title, body, null, 0L, false, 0, 0);
    }

    private void doUpdateWorkoutService(String title, String body, String subtext, long endEpochMs, boolean useCountdown, int progMax, int progVal) {
        if (!workoutServiceRunning) return;
        try {
            Intent i = new Intent(this, WorkoutForegroundService.class);
            i.setAction(WorkoutForegroundService.ACTION_UPDATE);
            i.putExtra(WorkoutForegroundService.EXTRA_TITLE, title != null ? title : "SpineFit Workout");
            i.putExtra(WorkoutForegroundService.EXTRA_BODY, body != null ? body : "Active workout");
            if (subtext != null) i.putExtra(WorkoutForegroundService.EXTRA_SUBTEXT, subtext);
            i.putExtra(WorkoutForegroundService.EXTRA_END_EPOCH_MS, endEpochMs);
            i.putExtra(WorkoutForegroundService.EXTRA_USE_COUNTDOWN, useCountdown);
            i.putExtra(WorkoutForegroundService.EXTRA_PROG_MAX, progMax);
            i.putExtra(WorkoutForegroundService.EXTRA_PROG_VAL, progVal);
            startService(i);
        } catch (Exception ignored) {}
    }

    private void doStopWorkoutService() {
        if (!workoutServiceRunning) return;
        workoutServiceRunning = false;
        try {
            Intent i = new Intent(this, WorkoutForegroundService.class);
            i.setAction(WorkoutForegroundService.ACTION_STOP);
            startService(i);
        } catch (Exception ignored) {}
    }

    /* ---------------- Native Audio Engine & Background Zone 2 Runner ---------------- */

    private void syncAudioFocusState() {
        if (audioManager == null) return;
        boolean need = ttsFocusActive.get() || cueFocusCount.get() > 0;
        synchronized (focusLock) {
            if (need) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        if (audioFocusRequest == null) {
                            AudioAttributes attrs = new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                    .build();
                            audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                                    .setAudioAttributes(attrs)
                                    .setAcceptsDelayedFocusGain(false)
                                    .build();
                        }
                        audioManager.requestAudioFocus(audioFocusRequest);
                    } else {
                        audioManager.requestAudioFocus(null, AudioManager.STREAM_NOTIFICATION, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
                    }
                } catch (Exception ignored) {}
            } else {
                releaseAudioFocusLocked();
            }
        }
    }

    private void releaseAudioFocusLocked() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest != null) audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else {
                audioManager.abandonAudioFocus(null);
            }
        } catch (Exception ignored) {}
    }

    private void releaseAudioFocusNow() {
        ttsFocusActive.set(false);
        cueFocusCount.set(0);
        synchronized (focusLock) {
            releaseAudioFocusLocked();
        }
    }

    private void setTtsFocus(boolean active) {
        ttsFocusActive.set(active);
        syncAudioFocusState();
    }

    private void speakInternal(String text, float rate) {
        if (!ttsReady || tts == null || text == null || text.trim().isEmpty()) return;
        mainHandler.post(() -> {
            try {
                setTtsFocus(true);
                tts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));
                final String uid = "sf_" + SystemClock.elapsedRealtime();
                int res = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, uid);
                if (res != TextToSpeech.SUCCESS) {
                    setTtsFocus(false);
                } else {
                    // Safety release in case TTS engine omits onDone
                    final long safetyMs = Math.max(2000L, Math.min(12000L, (long) (text.length() * 110L) + 1500L));
                    mainHandler.postDelayed(() -> {
                        if (tts == null || !tts.isSpeaking()) setTtsFocus(false);
                    }, safetyMs);
                }
            } catch (Exception ignored) {
                setTtsFocus(false);
            }
        });
    }

    private void vibratePattern(long[] arr) {
        try {
            Vibrator v = getDeviceVibrator();
            if (v == null || !v.hasVibrator() || arr == null || arr.length == 0) return;
            if (arr.length == 1) {
                long ms = Math.max(10L, arr[0]);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    v.vibrate(ms);
                }
                return;
            }
            long[] timings = new long[arr.length + 1];
            timings[0] = 0L;
            for (int i = 0; i < arr.length; i++) {
                timings[i + 1] = Math.max(10L, arr[i]);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createWaveform(timings, -1));
            } else {
                v.vibrate(timings, -1);
            }
        } catch (Exception ignored) {}
    }

    private void playNativeCue(String kind) {
        if (kind == null) return;
        final double[][] tones;
        // Each entry: { freqHz (0 for silence gap), durationMs, gain }
        switch (kind) {
            case "tick":
                tones = new double[][]{{660, 80, 0.24}};
                break;
            case "switch":
                tones = new double[][]{{784, 110, 0.30}, {0, 30, 0}, {1046, 160, 0.30}};
                break;
            case "jog":
                tones = new double[][]{{880, 130, 0.36}, {0, 30, 0}, {1174, 180, 0.36}};
                break;
            case "walk":
                tones = new double[][]{{659, 140, 0.30}, {0, 20, 0}, {523, 180, 0.30}};
                break;
            case "done":
                tones = new double[][]{
                        {523, 120, 0.30}, {0, 10, 0},
                        {659, 120, 0.30}, {0, 10, 0},
                        {784, 120, 0.30}, {0, 10, 0},
                        {1046, 280, 0.36}
                };
                break;
            case "rest_done":
                tones = new double[][]{{932, 140, 0.34}, {0, 30, 0}, {1174, 220, 0.34}};
                break;
            default:
                return;
        }
        audioExecutor.execute(() -> {
            final int sampleRate = 44100;
            int totalSamples = 0;
            for (double[] t : tones) totalSamples += (int) Math.round((t[1] / 1000.0) * sampleRate);
            if (totalSamples <= 0) return;

            short[] pcm = new short[totalSamples];
            int pos = 0;
            int fadeSamples = (int) Math.round(0.01 * sampleRate);
            for (double[] t : tones) {
                double freq = t[0];
                int n = (int) Math.round((t[1] / 1000.0) * sampleRate);
                double amp = t[2];
                for (int i = 0; i < n && pos < totalSamples; i++, pos++) {
                    if (freq <= 0 || amp <= 0) {
                        pcm[pos] = 0;
                        continue;
                    }
                    double env = 1.0;
                    if (i < fadeSamples) env = (double) i / fadeSamples;
                    else if (i > n - fadeSamples) env = Math.max(0.0, (double) (n - i) / fadeSamples);
                    double val = Math.sin(2.0 * Math.PI * freq * i / sampleRate) * amp * env;
                    pcm[pos] = (short) Math.max(-32767, Math.min(32767, Math.round(val * 32767.0)));
                }
            }

            AudioTrack track = null;
            cueFocusCount.incrementAndGet();
            syncAudioFocusState();
            try {
                int bufBytes = pcm.length * 2;
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                AudioFormat fmt = new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build();
                track = new AudioTrack.Builder()
                        .setAudioAttributes(attrs)
                        .setAudioFormat(fmt)
                        .setTransferMode(AudioTrack.MODE_STATIC)
                        .setBufferSizeInBytes(bufBytes)
                        .build();
                track.write(pcm, 0, pcm.length);
                track.play();
                long durMs = (long) Math.ceil((pcm.length * 1000.0) / sampleRate) + 45L;
                Thread.sleep(durMs);
            } catch (Exception ignored) {
            } finally {
                if (track != null) {
                    try { track.stop(); } catch (Exception ignored) {}
                    try { track.release(); } catch (Exception ignored) {}
                }
                if (cueFocusCount.decrementAndGet() < 0) cueFocusCount.set(0);
                syncAudioFocusState();
            }
        });
    }

    private void emitNativeCardioSync(int idx, long remainingMs, boolean running, boolean finished) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("idx", idx);
            obj.put("remainingMs", remainingMs);
            obj.put("running", running);
            obj.put("finished", finished);
            final String payload = obj.toString();
            runOnUiThread(() -> {
                try {
                    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                    if (webView == null) return;
                    webView.evaluateJavascript("window.__sfNativeCardioSync && window.__sfNativeCardioSync(" + payload + ");", null);
                } catch (Exception ignored) {}
            });
        } catch (Exception ignored) {}
    }

    private String formatBgTime(long ms) {
        int s = (int) Math.max(0, Math.ceil(ms / 1000.0));
        return String.format(Locale.US, "%02d:%02d", s / 60, s % 60);
    }

    private String formatBgSegMins(int durationSec) {
        if (durationSec >= 60) {
            if (durationSec % 60 == 0) return (durationSec / 60) + " minutes";
            return String.format(Locale.US, "%.1f minutes", durationSec / 60.0);
        }
        return durationSec + " seconds";
    }

    private void announceBgCardioSeg(JSONObject seg) {
        if (seg == null) return;
        String phase = seg.optString("phase", "warmup");
        int dur = seg.optInt("duration", 60);
        String mins = formatBgSegMins(dur);
        final String speech;
        if ("jog".equals(phase)) {
            if (bgSoundEnabled) {
                playNativeCue("jog");
                vibratePattern(new long[]{140, 70, 140});
            }
            speech = "Easy jog, " + mins + ". Short soft steps.";
        } else if ("walk".equals(phase)) {
            if (bgSoundEnabled) {
                playNativeCue("walk");
                vibratePattern(new long[]{100, 60, 100, 60, 100});
            }
            speech = "Walk recovery, " + mins + ". Check your breathing.";
        } else if ("cooldown".equals(phase)) {
            if (bgSoundEnabled) {
                playNativeCue("walk");
                vibratePattern(new long[]{100, 60, 100, 60, 100});
            }
            speech = "Cool down walk, " + mins + ".";
        } else {
            if (bgSoundEnabled) {
                playNativeCue("switch");
                vibratePattern(new long[]{90, 60, 90});
            }
            speech = "Warm up walk, " + mins + ".";
        }
        if (bgVoiceEnabled) {
            mainHandler.postDelayed(() -> {
                if (bgCardioRunning) speakInternal(speech, 0.98f);
            }, 260L);
        }
    }

    private String bgPhaseIcon(String phase) {
        if ("jog".equals(phase)) return "🏃 ";
        if ("walk".equals(phase)) return "🚶 ";
        if ("warmup".equals(phase)) return "🟡 ";
        if ("cooldown".equals(phase)) return "🟢 ";
        return "";
    }

    private void pushBgCardioNotification(long leftMs) {
        if (bgCardioSegs == null || bgCardioSegs.length() == 0) return;
        JSONObject cur = bgCardioSegs.optJSONObject(bgCardioIdx);
        String phase = cur != null ? cur.optString("phase", "warmup") : "warmup";
        String label = cur != null ? cur.optString("label", "Zone 2") : "Zone 2";
        int segDur = cur != null ? cur.optInt("duration", 60) : 60;
        String title = bgPhaseIcon(phase) + label;
        String subtext = "Zone 2 · " + (bgPlanLabel != null && !bgPlanLabel.isEmpty() ? bgPlanLabel : "Run/Walk");
        long endEpochMs = System.currentTimeMillis() + Math.max(0L, leftMs);
        int progVal = Math.max(0, segDur - (int) Math.ceil(leftMs / 1000.0));

        StringBuilder sb = new StringBuilder();
        if (bgLastBpm > 25 && bgLastBpm < 245) {
            String z = bgLastBpm < bgZ2Low ? "LOW" : (bgLastBpm <= bgZ2High ? "IN Z2" : "HIGH");
            sb.append(bgLastBpm).append(" bpm (").append(z).append(")");
        }
        if (bgDistM >= 10.0) {
            if (sb.length() > 0) sb.append(" · ");
            sb.append(String.format(Locale.US, "%.2f km", bgDistM / 1000.0));
        }
        JSONObject next = (bgCardioIdx + 1 < bgCardioSegs.length()) ? bgCardioSegs.optJSONObject(bgCardioIdx + 1) : null;
        if (sb.length() > 0) sb.append(" · ");
        if (next != null) {
            sb.append("Next: ").append(next.optString("phase", "").toUpperCase(Locale.US));
        } else {
            sb.append("Final segment");
        }
        doUpdateWorkoutService(title, sb.toString(), subtext, endEpochMs, true, segDur, progVal);
    }

    private void tickBgCardio() {
        if (bgCardioSegs == null || bgCardioSegs.length() == 0) return;
        long now = SystemClock.elapsedRealtime();
        long leftMs = bgCardioSegEndElapsed - now;
        int ceilSec = (int) Math.ceil(leftMs / 1000.0);
        if (ceilSec <= 3 && ceilSec >= 1 && ceilSec != bgCardioLastTick) {
            bgCardioLastTick = ceilSec;
            if (bgSoundEnabled) {
                playNativeCue("tick");
                vibratePattern(new long[]{40});
            }
        }
        if (leftMs <= 0L) {
            if (bgCardioIdx + 1 < bgCardioSegs.length()) {
                bgCardioIdx++;
                JSONObject nextSeg = bgCardioSegs.optJSONObject(bgCardioIdx);
                int nextDur = nextSeg != null ? nextSeg.optInt("duration", 60) : 60;
                bgCardioSegEndElapsed = now + (nextDur * 1000L);
                bgCardioLastTick = -1;
                bgCardioLastSegSwitchMs = now;
                announceBgCardioSeg(nextSeg);
                emitNativeCardioSync(bgCardioIdx, nextDur * 1000L, true, false);
                leftMs = nextDur * 1000L;
                bgLastNotifMs = now;
                pushBgCardioNotification(leftMs);
            } else {
                bgCardioRunning = false;
                bgFinishedPending = true;
                if (bgSoundEnabled) {
                    playNativeCue("done");
                    vibratePattern(new long[]{150, 80, 150, 80, 220});
                }
                if (bgVoiceEnabled) {
                    mainHandler.postDelayed(() -> speakInternal("Zone 2 session complete. Great work.", 0.98f), 450L);
                }
                doUpdateWorkoutService("🏁 Zone 2 Complete", "Open SpineFit to log your run", "Zone 2 · " + bgPlanLabel, 0L, false, 0, 0);
                emitNativeCardioSync(bgCardioIdx, 0L, false, true);
                return;
            }
        }
        if (now - bgLastNotifMs >= 3000L) {
            bgLastNotifMs = now;
            pushBgCardioNotification(leftMs);
        }
    }

    private void handleBgHrReading(int bpm) {
        bgCurKmHrSum += bpm;
        bgCurKmHrCount++;
        if (!bgHrAlertsEnabled || !bgVoiceEnabled || bgCardioSegs == null) return;
        JSONObject cur = bgCardioSegs.optJSONObject(bgCardioIdx);
        if (cur == null) return;
        String phase = cur.optString("phase", "warmup");
        if ("warmup".equals(phase) || "cooldown".equals(phase)) return;
        long now = SystemClock.elapsedRealtime();
        if (bgCardioSegEndElapsed - now <= 5000L) return;
        if (now - bgCardioLastSegSwitchMs < 8000L) return;

        if (bpm > bgZ2High) {
            bgInZoneSinceMs = 0L;
            if (bgHighSinceMs == 0L) bgHighSinceMs = now;
            if (now - bgHighSinceMs >= 12000L && now - bgLastAlertMs >= 45000L) {
                final String msg = bpm > bgZ2High + 8
                        ? "Heart rate " + bpm + ". Too high for Zone 2. Slow down or walk."
                        : "Heart rate " + bpm + ". Slightly above Zone 2. Ease your pace.";
                if (bgSoundEnabled) {
                    playNativeCue("tick");
                    vibratePattern(new long[]{40});
                }
                mainHandler.postDelayed(() -> {
                    if (bgCardioRunning) speakInternal(msg, 0.98f);
                }, 140L);
                bgLastAlertMs = now;
                bgAlertedHigh = true;
            }
        } else if (bpm <= bgZ2High - 2) {
            bgHighSinceMs = 0L;
            if (bgAlertedHigh) {
                if (bgInZoneSinceMs == 0L) bgInZoneSinceMs = now;
                if (now - bgInZoneSinceMs >= 5000L) {
                    speakInternal("Back in Zone 2. " + bpm + " beats per minute.", 0.98f);
                    bgAlertedHigh = false;
                    bgInZoneSinceMs = 0L;
                }
            }
        }
    }

    private double bgHaversineM(double lat1, double lon1, double lat2, double lon2) {
        double r = 6371000.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2.0) * Math.sin(dLat / 2.0)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2.0) * Math.sin(dLon / 2.0);
        return 2.0 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
    }

    private String formatBgSpokenPace(int secPerKm) {
        if (secPerKm <= 0) return "";
        int m = secPerKm / 60;
        int s = secPerKm % 60;
        if (s == 0) return m + " minutes flat";
        return String.format(Locale.US, "%d %02d", m, s);
    }

    private void handleBgGpsFix(Location loc) {
        if (loc == null) return;
        float acc = loc.hasAccuracy() ? loc.getAccuracy() : 999f;
        if (acc > 25f) return;
        long ts = loc.getTime() > 0 ? loc.getTime() : System.currentTimeMillis();
        if (!bgHasLastFix) {
            bgHasLastFix = true;
            bgLastFixLat = loc.getLatitude();
            bgLastFixLon = loc.getLongitude();
            bgLastFixTs = ts;
            if (bgCurKmStartElapsed == 0L) bgCurKmStartElapsed = SystemClock.elapsedRealtime();
            return;
        }
        double dM = bgHaversineM(bgLastFixLat, bgLastFixLon, loc.getLatitude(), loc.getLongitude());
        double dtSec = Math.max(0.2, (ts - bgLastFixTs) / 1000.0);
        double speed = dM / dtSec;
        if (speed > 7.5) {
            bgGlitchCount++;
            if (bgGlitchCount >= 3) {
                bgLastFixLat = loc.getLatitude();
                bgLastFixLon = loc.getLongitude();
                bgLastFixTs = ts;
                bgGlitchCount = 0;
            }
            return;
        }
        bgGlitchCount = 0;
        double minStep = (loc.hasSpeed() && loc.getSpeed() >= 0.6f) ? 2.0 : Math.max(3.0, acc * 0.45);
        if (dM >= minStep) {
            bgLastFixLat = loc.getLatitude();
            bgLastFixLon = loc.getLongitude();
            bgLastFixTs = ts;
            bgDistM += dM;
            double kmDist = bgDistM - bgCurKmStartDistM;
            if (kmDist >= 1000.0) {
                long now = SystemClock.elapsedRealtime();
                long splitSec = Math.max(1L, Math.round((now - bgCurKmStartElapsed) / 1000.0));
                int paceSecPerKm = (int) Math.round((splitSec * 1000.0) / kmDist);
                int avgHr = bgCurKmHrCount > 0 ? Math.round((float) bgCurKmHrSum / bgCurKmHrCount) : 0;
                bgCompletedKms++;
                bgCurKmStartDistM = bgDistM;
                bgCurKmStartElapsed = now;
                bgCurKmHrSum = 0L;
                bgCurKmHrCount = 0;
                if (bgKmVoiceEnabled && bgVoiceEnabled && bgCardioSegEndElapsed - now > 5000L) {
                    String hrPart = "";
                    if (avgHr > 0) {
                        String zWord = avgHr < bgZ2Low ? "below Zone 2" : (avgHr <= bgZ2High ? "in Zone 2" : "above Zone 2");
                        hrPart = " Heart rate " + avgHr + ", " + zWord + ".";
                    }
                    speakInternal("Kilometer " + bgCompletedKms + ". Pace " + formatBgSpokenPace(paceSecPerKm) + "." + hrPart, 0.98f);
                }
            }
        }
    }

    private Vibrator getDeviceVibrator() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return vm != null ? vm.getDefaultVibrator() : null;
        }
        return (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
    }

    private void emitUpdateEvent(String status, int percent, String message) {
        runOnUiThread(() -> {
            try {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) return;
                String sStatus = JSONObject.quote(status);
                String sMsg = JSONObject.quote(message != null ? message : "");
                String js = "window.__sfUpdateProgress && window.__sfUpdateProgress(" + sStatus + "," + percent + "," + sMsg + ");";
                webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {}
        });
    }

    private HttpURLConnection openWithRedirects(String initialUrl) throws Exception {
        String current = initialUrl;
        for (int i = 0; i < 6; i++) {
            URL url = new URL(current);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                throw new SecurityException("Only HTTPS update downloads are allowed.");
            }
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "SpineFit-Android-Updater");
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) throw new Exception("Empty redirect location.");
                current = new URL(url, loc).toString();
                continue;
            }
            if (code != HttpURLConnection.HTTP_OK) {
                conn.disconnect();
                throw new Exception("Download failed (HTTP " + code + ")");
            }
            return conn;
        }
        throw new Exception("Too many redirects while downloading APK.");
    }

    private void launchApkInstaller(File apkFile) {
        runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                    pendingApkFile = apkFile;
                    awaitingInstallPermission = true;
                    emitUpdateEvent("needs_permission", 100, "Allow \"Install unknown apps\" for SpineFit to finish updating.");
                    Intent perm = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                    perm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(perm);
                    return;
                }
                Uri contentUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apkFile);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                emitUpdateEvent("installing", 100, "Confirm update in Android installer.");
            } catch (Exception e) {
                emitUpdateEvent("error", 0, "Could not open installer: " + e.getMessage());
            }
        });
    }

    public class SpineFitBridge {
        @JavascriptInterface
        public String getAppVersion() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info.versionName != null ? info.versionName : "0.0.0";
            } catch (Exception e) {
                return "0.0.0";
            }
        }

        @JavascriptInterface
        public void downloadAndInstallApk(String apkUrl) {
            if (downloadInFlight) return;
            if (apkUrl == null || !apkUrl.startsWith("https://github.com/banister4728/spinefit/")) {
                emitUpdateEvent("error", 0, "Blocked untrusted update URL.");
                return;
            }
            downloadInFlight = true;
            emitUpdateEvent("downloading", 0, "Starting download...");
            executor.execute(() -> {
                HttpURLConnection conn = null;
                File outFile = null;
                try {
                    File dir = new File(getCacheDir(), "updates");
                    if (!dir.exists()) dir.mkdirs();
                    outFile = new File(dir, "spinefit-update.apk");
                    if (outFile.exists()) outFile.delete();

                    conn = openWithRedirects(apkUrl);
                    long total = conn.getContentLengthLong();
                    long downloaded = 0;
                    int lastPct = -1;

                    try (InputStream in = conn.getInputStream();
                         FileOutputStream out = new FileOutputStream(outFile)) {
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            out.write(buf, 0, n);
                            downloaded += n;
                            if (total > 0) {
                                int pct = (int) Math.min(99, (downloaded * 100) / total);
                                if (pct != lastPct && (pct % 2 == 0 || pct >= 95)) {
                                    lastPct = pct;
                                    emitUpdateEvent("downloading", pct, "Downloading update... " + pct + "%");
                                }
                            }
                        }
                        out.flush();
                    }

                    if (outFile.length() < 500_000) {
                        throw new Exception("Downloaded APK looks incomplete (" + outFile.length() + " bytes).");
                    }
                    pendingApkFile = outFile;
                    emitUpdateEvent("downloaded", 100, "Download complete. Launching installer...");
                    launchApkInstaller(outFile);
                } catch (Exception e) {
                    emitUpdateEvent("error", 0, e.getMessage() != null ? e.getMessage() : "Download failed.");
                } finally {
                    downloadInFlight = false;
                    if (conn != null) conn.disconnect();
                }
            });
        }

        @JavascriptInterface
        public void installPendingApk() {
            if (pendingApkFile != null && pendingApkFile.exists()) {
                launchApkInstaller(pendingApkFile);
            } else {
                emitUpdateEvent("error", 0, "No downloaded update found. Please download again.");
            }
        }

        @JavascriptInterface
        public void speak(String text, float rate) {
            speakInternal(text, rate);
        }

        @JavascriptInterface
        public void playCue(String kind) {
            playNativeCue(kind);
        }

        @JavascriptInterface
        public void syncCardioRunner(String jsonState) {
            mainHandler.post(() -> {
                try {
                    JSONObject obj = new JSONObject(jsonState);
                    boolean wasRunning = bgCardioRunning;
                    boolean running = obj.optBoolean("running", false);
                    int idx = obj.optInt("idx", 0);
                    long remMs = obj.optLong("remainingMs", 0L);

                    bgVoiceEnabled = obj.optBoolean("voice", true);
                    bgSoundEnabled = obj.optBoolean("sound", true);
                    bgHrAlertsEnabled = obj.optBoolean("hrVoiceAlerts", true);
                    bgKmVoiceEnabled = obj.optBoolean("kmVoiceSummary", true);
                    bgZ2Low = obj.optInt("z2Low", 126);
                    bgZ2High = obj.optInt("z2High", 138);
                    String pLabel = obj.optString("planLabel", "");
                    if (pLabel != null && !pLabel.isEmpty()) bgPlanLabel = pLabel;
                    if (obj.has("segs")) {
                        bgCardioSegs = obj.optJSONArray("segs");
                    }

                    long now = SystemClock.elapsedRealtime();
                    bgCardioIdx = idx;
                    bgCardioSegEndElapsed = now + Math.max(0L, remMs);
                    if (!wasRunning && running) {
                        bgFinishedPending = false;
                        bgCardioLastTick = -1;
                        bgCardioLastSegSwitchMs = now;
                        bgHighSinceMs = 0L;
                        bgInZoneSinceMs = 0L;
                        bgLastAlertMs = 0L;
                        bgAlertedHigh = false;
                        bgDistM = obj.optDouble("distM", 0.0);
                        bgCurKmStartDistM = obj.optDouble("curKmStartDistM", 0.0);
                        bgCompletedKms = obj.optInt("completedKms", 0);
                        bgCurKmStartElapsed = now;
                        bgCurKmHrSum = 0L;
                        bgCurKmHrCount = 0;
                        bgHasLastFix = false;
                        bgGlitchCount = 0;
                    } else if (running && obj.optBoolean("segChanged", false)) {
                        bgCardioLastTick = -1;
                        bgCardioLastSegSwitchMs = now;
                    }
                    bgCardioRunning = running;

                    if (!activityInForeground && bgCardioRunning && !bgTickScheduled) {
                        bgTickScheduled = true;
                        mainHandler.post(bgCardioTickRunnable);
                    } else if (!bgCardioRunning && bgTickScheduled) {
                        mainHandler.removeCallbacks(bgCardioTickRunnable);
                        bgTickScheduled = false;
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void stopSpeech() {
            if (tts == null) return;
            runOnUiThread(() -> {
                try {
                    tts.stop();
                } catch (Exception ignored) {}
                setTtsFocus(false);
            });
        }

        @JavascriptInterface
        public void vibrate(String jsonPattern) {
            try {
                JSONArray arr = new JSONArray(jsonPattern);
                if (arr.length() == 0) return;
                long[] pat = new long[arr.length()];
                for (int i = 0; i < arr.length(); i++) {
                    pat[i] = Math.max(10L, arr.getLong(i));
                }
                vibratePattern(pat);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void setKeepScreenOn(boolean keepOn) {
            runOnUiThread(() -> {
                if (keepOn) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        @JavascriptInterface
        public boolean hasBleSupport() {
            return getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE);
        }

        @JavascriptInterface
        public void startHrScan() {
            ensureBleReady(() -> doStartHrScan());
        }

        @JavascriptInterface
        public void stopHrScan() {
            mainHandler.post(() -> doStopHrScan());
        }

        @JavascriptInterface
        public void connectHrDevice(String address) {
            ensureBleReady(() -> doConnectHrDevice(address));
        }

        @JavascriptInterface
        public void disconnectHr() {
            mainHandler.post(() -> doDisconnectHr(false));
        }

        @JavascriptInterface
        public boolean hasGpsSupport() {
            return getPackageManager().hasSystemFeature(PackageManager.FEATURE_LOCATION_GPS)
                    || getPackageManager().hasSystemFeature(PackageManager.FEATURE_LOCATION);
        }

        @JavascriptInterface
        public void startGps() {
            ensureGpsReady(() -> doStartGps());
        }

        @JavascriptInterface
        public void stopGps() {
            mainHandler.post(() -> doStopGps(false));
        }

        @JavascriptInterface
        public void startWorkoutService(String title, String body) {
            mainHandler.post(() -> doStartWorkoutService(title, body));
        }

        @JavascriptInterface
        public void updateWorkoutService(String title, String body) {
            mainHandler.post(() -> doUpdateWorkoutService(title, body));
        }

        @JavascriptInterface
        public void startWorkoutNotification(String title, String body, String subtext, long endEpochMs, boolean useCountdown, int progMax, int progVal) {
            mainHandler.post(() -> doStartWorkoutService(title, body, subtext, endEpochMs, useCountdown, progMax, progVal));
        }

        @JavascriptInterface
        public void updateWorkoutNotification(String title, String body, String subtext, long endEpochMs, boolean useCountdown, int progMax, int progVal) {
            mainHandler.post(() -> doUpdateWorkoutService(title, body, subtext, endEpochMs, useCountdown, progMax, progVal));
        }

        @JavascriptInterface
        public void stopWorkoutService() {
            mainHandler.post(() -> doStopWorkoutService());
        }

        @JavascriptInterface
        public void setReminders(boolean mobEnabled, int mobHour, int mobMin, boolean deskEnabled, int deskHour, int deskMin) {
            if (mobEnabled || deskEnabled) requestNotifPermissionIfNeeded();
            SharedPreferences prefs = getSharedPreferences(ReminderReceiver.PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putBoolean("mob_enabled", mobEnabled)
                    .putInt("mob_hour", Math.max(0, Math.min(23, mobHour)))
                    .putInt("mob_min", Math.max(0, Math.min(59, mobMin)))
                    .putBoolean("desk_enabled", deskEnabled)
                    .putInt("desk_hour", Math.max(0, Math.min(23, deskHour)))
                    .putInt("desk_min", Math.max(0, Math.min(59, deskMin)))
                    .apply();
            ReminderReceiver.scheduleAll(MainActivity.this);
        }

        @JavascriptInterface
        public String getReminders() {
            try {
                SharedPreferences prefs = getSharedPreferences(ReminderReceiver.PREFS_NAME, Context.MODE_PRIVATE);
                JSONObject obj = new JSONObject();
                obj.put("mobEnabled", prefs.getBoolean("mob_enabled", false));
                obj.put("mobHour", prefs.getInt("mob_hour", 8));
                obj.put("mobMin", prefs.getInt("mob_min", 0));
                obj.put("deskEnabled", prefs.getBoolean("desk_enabled", false));
                obj.put("deskHour", prefs.getInt("desk_hour", 15));
                obj.put("deskMin", prefs.getInt("desk_min", 0));
                return obj.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public boolean shareJsonBackup(String filename, String jsonContent) {
            try {
                String safe = (filename != null && !filename.trim().isEmpty())
                        ? filename.replaceAll("[^a-zA-Z0-9._-]", "_")
                        : "spinefit-backup.json";
                if (!safe.endsWith(".json")) safe += ".json";
                File outFile = new File(getCacheDir(), safe);
                try (FileOutputStream out = new FileOutputStream(outFile)) {
                    out.write((jsonContent != null ? jsonContent : "{}").getBytes("UTF-8"));
                    out.flush();
                }
                Uri contentUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", outFile);
                Intent share = new Intent(Intent.ACTION_SEND);
                share.setType("application/json");
                share.putExtra(Intent.EXTRA_STREAM, contentUri);
                share.putExtra(Intent.EXTRA_SUBJECT, "SpineFit Backup");
                share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(share, "Save or Share SpineFit Backup");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> startActivity(chooser));
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }
}
