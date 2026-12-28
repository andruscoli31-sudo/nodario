package app.nodario.android;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Il promemoria del ripasso di Nodario. Non passa dal componente delle notifiche del Diario, che a ogni ricalcolo cancella
 * quelle che non conosce. Gli avvisi arrivano già scritti dall'app; qui si tiene una sola sveglia, per il più vicino.
 */
public class Reminder extends BroadcastReceiver {
    static final String RING = "app.nodario.android.RIPASSO", CHANNEL = "ripasso";
    static final int ID = 7201;
    /** Un avviso rimasto indietro (telefono spento) vale ancora per poche ore, poi non ha più senso. */
    private static final long LATE = 3 * 3_600_000L;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("promemoria", Context.MODE_PRIVATE); }
    private static JSONArray list(Context c) { try { return new JSONArray(prefs(c).getString("list", "[]")); } catch (JSONException e) { return new JSONArray(); } }
    private static PendingIntent alarm(Context c) { return PendingIntent.getBroadcast(c, ID, new Intent(c, Reminder.class).setAction(RING), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }

    /** Si tiene l'ora scritta sull'orologio, non l'istante: chi cambia fuso vuole l'avviso alle sette di sera di dove si trova. */
    private static long when(JSONObject o) {
        try { return LocalDateTime.parse(o.optString("local")).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(); } catch (DateTimeException e) { return o.optLong("at"); }
    }

    static void set(Context c, JSONArray list, String channel) {
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o != null) try { o.put("local", LocalDateTime.ofInstant(Instant.ofEpochMilli(o.optLong("at")), ZoneId.systemDefault()).toString()); } catch (JSONException e) { /* resta l'istante */ }
        }
        prefs(c).edit().putString("list", list.toString()).putString("channel", channel).apply();
        // L'app è aperta: l'avviso già mostrato non serve più.
        c.getSystemService(NotificationManager.class).cancel(ID);
        next(c, System.currentTimeMillis());
    }
    static boolean allowed(Context c) {
        return (Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) && c.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }
    /** Mostra l'avviso scaduto, se c'è, e mette la sveglia per il prossimo. Restituisce l'ora del prossimo, o zero. */
    static long next(Context c, long now) {
        JSONArray all = list(c), rest = new JSONArray();
        JSONObject due = null;
        long at = 0;
        for (int i = 0; i < all.length(); i++) {
            JSONObject o = all.optJSONObject(i);
            if (o == null) continue;
            long t = when(o);
            if (t <= now) { if (now - t < LATE) due = o; continue; }
            rest.put(o);
            if (at == 0 || t < at) at = t;
        }
        if (rest.length() != all.length()) prefs(c).edit().putString("list", rest.toString()).apply();
        if (due != null) show(c, due);
        AlarmManager m = c.getSystemService(AlarmManager.class);
        // Non serve il minuto esatto: così non occorre un permesso speciale e il telefono risparmia batteria.
        if (at > 0) m.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm(c)); else m.cancel(alarm(c));
        return at;
    }
    private static void show(Context c, JSONObject o) {
        if (!allowed(c)) return;
        NotificationManager m = c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel(CHANNEL, prefs(c).getString("channel", "Nodario"), NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("nodario://home"), c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        m.notify(ID, new NotificationCompat.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_stat_nodario).setColor(0xFFD92B26).setContentTitle(o.optString("title")).setContentText(o.optString("text"))
            .setAutoCancel(true).setContentIntent(PendingIntent.getActivity(c, ID, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
    }
    /** La sveglia, ma anche telefono riacceso, app aggiornata e ora cambiata: in tutti i casi si rimette la prossima. */
    @Override public void onReceive(Context c, Intent in) { next(c, System.currentTimeMillis()); }
}
