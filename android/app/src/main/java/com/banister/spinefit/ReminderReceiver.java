package com.banister.spinefit;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.app.NotificationCompat;

import java.util.Calendar;

public class ReminderReceiver extends BroadcastReceiver {
    public static final String PREFS_NAME = "spinefit_reminders";
    public static final String ACTION_REMIND = "com.banister.spinefit.ACTION_REMINDER";
    public static final String EXTRA_KIND = "kind";

    private static final String CHANNEL_ID = "spinefit_reminders";
    private static final int REQ_MOBILITY = 4801;
    private static final int REQ_DESK = 4802;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)) {
            scheduleAll(context);
            return;
        }
        String kind = intent.getStringExtra(EXTRA_KIND);
        if (kind == null) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if ("mobility".equals(kind) && prefs.getBoolean("mob_enabled", false)) {
            postNotification(
                    context,
                    REQ_MOBILITY,
                    "Daily Mobility & Relief",
                    "Take ~18 mins for your gentle neck, upper back & hip routine."
            );
        } else if ("desk".equals(kind) && prefs.getBoolean("desk_enabled", false)) {
            postNotification(
                    context,
                    REQ_DESK,
                    "2-Min Desk Reset",
                    "Quick chin tucks, shoulder rolls & shoulder-drop breathing for C3–C7 relief."
            );
        }

        // Schedule next occurrence
        scheduleAll(context);
    }

    public static void scheduleAll(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        scheduleOne(
                context,
                "mobility",
                REQ_MOBILITY,
                prefs.getBoolean("mob_enabled", false),
                prefs.getInt("mob_hour", 8),
                prefs.getInt("mob_min", 0),
                false
        );
        scheduleOne(
                context,
                "desk",
                REQ_DESK,
                prefs.getBoolean("desk_enabled", false),
                prefs.getInt("desk_hour", 15),
                prefs.getInt("desk_min", 0),
                true
        );
    }

    private static void scheduleOne(Context context, String kind, int reqCode, boolean enabled, int hour, int minute, boolean weekdaysOnly) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent i = new Intent(context, ReminderReceiver.class);
        i.setAction(ACTION_REMIND);
        i.putExtra(EXTRA_KIND, kind);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(context, reqCode, i, flags);

        am.cancel(pi);
        if (!enabled) return;

        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, Math.max(0, Math.min(23, hour)));
        cal.set(Calendar.MINUTE, Math.max(0, Math.min(59, minute)));
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (cal.getTimeInMillis() <= System.currentTimeMillis() + 5000L) {
            cal.add(Calendar.DAY_OF_YEAR, 1);
        }
        if (weekdaysOnly) {
            while (cal.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY || cal.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY) {
                cal.add(Calendar.DAY_OF_YEAR, 1);
            }
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
            }
        } catch (Exception ignored) {}
    }

    private static void postNotification(Context context, int id, String title, String body) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Mobility & Desk Reset Reminders",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            ch.setDescription("Gentle local reminders for daily mobility and workday desk resets.");
            nm.createNotificationChannel(ch);
        }
        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(context, id, launch, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(context.getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setContentIntent(contentIntent);
        try {
            nm.notify(id, builder.build());
        } catch (Exception ignored) {}
    }
}
