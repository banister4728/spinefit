package com.banister.spinefit;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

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
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends BridgeActivity implements TextToSpeech.OnInitListener {
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean downloadInFlight = false;
    private File pendingApkFile = null;
    private boolean awaitingInstallPermission = false;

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

        tts = new TextToSpeech(this, this);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new SpineFitBridge(), "SpineFitNative");
        }
    }

    @Override
    public void onResume() {
        super.onResume();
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
            ttsReady = true;
        }
    }

    @Override
    public void onDestroy() {
        executor.shutdownNow();
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        super.onDestroy();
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
            if (!ttsReady || tts == null || text == null || text.trim().isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    tts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));
                    tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "sf_" + System.currentTimeMillis());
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
            });
        }

        @JavascriptInterface
        public void vibrate(String jsonPattern) {
            try {
                Vibrator v = getDeviceVibrator();
                if (v == null || !v.hasVibrator()) return;
                JSONArray arr = new JSONArray(jsonPattern);
                if (arr.length() == 0) return;
                if (arr.length() == 1) {
                    long ms = Math.max(10, arr.getLong(0));
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        v.vibrate(ms);
                    }
                    return;
                }
                long[] timings = new long[arr.length() + 1];
                timings[0] = 0; // immediate start
                for (int i = 0; i < arr.length(); i++) {
                    timings[i + 1] = Math.max(10, arr.getLong(i));
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createWaveform(timings, -1));
                } else {
                    v.vibrate(timings, -1);
                }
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
    }
}
