package com.banister.spinefit;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

public class WorkoutForegroundService extends Service {
    public static final String ACTION_START = "com.banister.spinefit.ACTION_WORKOUT_START";
    public static final String ACTION_UPDATE = "com.banister.spinefit.ACTION_WORKOUT_UPDATE";
    public static final String ACTION_STOP = "com.banister.spinefit.ACTION_WORKOUT_STOP";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";
    public static final String EXTRA_SUBTEXT = "subtext";
    public static final String EXTRA_END_EPOCH_MS = "endEpochMs";
    public static final String EXTRA_USE_COUNTDOWN = "useCountdown";
    public static final String EXTRA_PROG_MAX = "progMax";
    public static final String EXTRA_PROG_VAL = "progVal";

    private static final String CHANNEL_ID = "spinefit_workout";
    private static final int NOTIF_ID = 4721;
    private static final long MAX_WAKELOCK_MS = 3L * 60L * 60L * 1000L; // 3 hours safety cap

    private PowerManager.WakeLock wakeLock = null;
    private boolean isForeground = false;

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopWorkout();
            return START_NOT_STICKY;
        }

        String title = intent != null ? intent.getStringExtra(EXTRA_TITLE) : null;
        String body = intent != null ? intent.getStringExtra(EXTRA_BODY) : null;
        String subtext = intent != null ? intent.getStringExtra(EXTRA_SUBTEXT) : null;
        long endEpochMs = intent != null ? intent.getLongExtra(EXTRA_END_EPOCH_MS, 0L) : 0L;
        boolean useCountdown = intent != null && intent.getBooleanExtra(EXTRA_USE_COUNTDOWN, false);
        int progMax = intent != null ? intent.getIntExtra(EXTRA_PROG_MAX, 0) : 0;
        int progVal = intent != null ? intent.getIntExtra(EXTRA_PROG_VAL, 0) : 0;
        if (title == null || title.isEmpty()) title = "SpineFit Workout Active";
        if (body == null || body.isEmpty()) body = "Tracking timer, voice cues & sensors";

        Notification notif = buildNotification(title, body, subtext, endEpochMs, useCountdown, progMax, progVal);

        if (ACTION_UPDATE.equals(action) && isForeground) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, notif);
            return START_NOT_STICKY;
        }

        acquireWakeLock();
        startAsForeground(notif);
        return START_NOT_STICKY;
    }

    private void startAsForeground(Notification notif) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                boolean hasLoc = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
                int fgsType = hasLoc
                        ? (ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION | ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
                        : ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                startForeground(NOTIF_ID, notif, fgsType);
            } else {
                startForeground(NOTIF_ID, notif);
            }
            isForeground = true;
        } catch (Exception e) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIF_ID, notif);
                }
                isForeground = true;
            } catch (Exception ignored) {
                stopSelf();
            }
        }
    }

    private Notification buildNotification(String title, String body, String subtext, long endEpochMs, boolean useCountdown, int progMax, int progVal) {
        Intent launch = new Intent(this, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, launch, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_WORKOUT)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(contentIntent);

        if (subtext != null && !subtext.isEmpty()) {
            builder.setSubText(subtext);
        }
        if (useCountdown && endEpochMs > System.currentTimeMillis()) {
            builder.setShowWhen(true)
                    .setWhen(endEpochMs)
                    .setUsesChronometer(true)
                    .setChronometerCountDown(true);
        } else {
            builder.setShowWhen(false)
                    .setUsesChronometer(false);
        }
        if (progMax > 0) {
            builder.setProgress(progMax, Math.max(0, Math.min(progMax, progVal)), false);
        }
        return builder.build();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Active Workout (Pocket Mode)",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Keeps Zone 2 GPS, Garmin heart rate, and voice cues running with screen off.");
            ch.setShowBadge(false);
            ch.setSound(null, null);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SpineFit::WorkoutWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(MAX_WAKELOCK_MS);
            }
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
    }

    private void stopWorkout() {
        releaseWakeLock();
        isForeground = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopWorkout();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        isForeground = false;
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
