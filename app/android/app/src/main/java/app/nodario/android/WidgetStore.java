package app.nodario.android;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Dati dei widget. Contratto in docs/diario/WIDGET.md: l'app scrive `w2_payload`,
 * i widget lo leggono; i tocchi su − e + vanno nella coda `w2_deltas`, che l'app applica al diario.
 * Niente rete e niente archivio: con il PIN attivo l'app non scrive qui alcun contenuto.
 */
final class WidgetStore {

    static final String KEY_PAYLOAD = "w2_payload";
    static final String KEY_DELTAS = "w2_deltas";
    static final String ACTION_TICK = "app.nodario.android.WIDGET_TICK";

    private static final Class<?>[] ALL = {AgendaWidget.class, WriteWidget.class, CountersWidget.class, ProposalsWidget.class};

    private WidgetStore() {}

    static SharedPreferences prefs(Context c) {
        return DiarioPlugin.prefs(c);
    }

    static JSONObject payload(Context c) {
        try {
            return new JSONObject(prefs(c).getString(KEY_PAYLOAD, "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static String text(JSONObject p, String key, String fallback) {
        JSONObject t = p.optJSONObject("texts");
        String v = t == null ? "" : t.optString(key, "");
        return v.isEmpty() ? fallback : v;
    }

    /** L'ora del telefono; le prove la spostano per vedere che cosa succede a mezzanotte. */
    static java.util.function.LongSupplier clock = System::currentTimeMillis;

    private static Calendar now() {
        Calendar k = Calendar.getInstance();
        k.setTimeInMillis(clock.getAsLong());
        return k;
    }

    static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(new Date(clock.getAsLong()));
    }

    /** Data di oggi nel modo indicato, nella lingua scelta nel Diario. */
    static String date(JSONObject p, String pattern) {
        return new SimpleDateFormat(pattern, Locale.forLanguageTag(text(p, "locale", Locale.getDefault().getLanguage()))).format(new Date(clock.getAsLong()));
    }

    /** Tinta del mese di oggi: se il mese è cambiato ad app chiusa, vale la tabella e non ciò che aveva scritto l'app. */
    static int tint() { return android.graphics.Color.parseColor(MONTHS[now().get(Calendar.MONTH)]); }
    /** Le stesse dodici tinte di diario/src/ui/tokens.ts. */
    private static final String[] MONTHS = {
        "#2B5C9E", "#7C3F8C", "#4A7318", "#B03A6B", "#1F7A3A", "#A65300", "#0B6A94", "#806200", "#8C3B4A", "#A8470F", "#5B4B8A", "#12694F"};

    /** Quante righe alte `row` stanno nel widget, tolto lo spazio fisso. */
    static int rows(Context c, int id, int fixed, int row, int max) {
        int h = AppWidgetManager.getInstance(c).getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        return h == 0 ? Math.min(2, max) : Math.max(1, Math.min(max, (h - fixed) / row));
    }

    /** Numero letto dal server ad app chiusa: i titoli arrivano solo quando si apre il Diario. */
    static synchronized void setProposalCount(Context c, int n) {
        try {
            JSONObject p = payload(c), old = p.optJSONObject("proposals");
            if (old != null && old.optInt("count") == n) return;
            p.put("proposals", new JSONObject().put("count", n).put("next", n > 0 && old != null && n > old.optInt("count") ? old.optJSONArray("next") : new JSONArray()));
            prefs(c).edit().putString(KEY_PAYLOAD, p.toString()).commit();
            refreshAll(c);
        } catch (org.json.JSONException e) { /* resta il numero di prima */ }
    }

    /* ---------------- Contatori ---------------- */

    static synchronized void addDelta(Context c, String date, String id, double delta) {
        try {
            JSONArray a = new JSONArray(prefs(c).getString(KEY_DELTAS, "[]"));
            JSONObject d = new JSONObject();
            d.put("date", date);
            d.put("id", id);
            d.put("delta", delta);
            d.put("at", clock.getAsLong());
            a.put(d);
            prefs(c).edit().putString(KEY_DELTAS, a.toString()).commit();
        } catch (Exception ignored) {
            // un tocco perso non rompe nulla
        }
    }

    /** Restituisce la coda e la svuota, in un solo passaggio. */
    static synchronized JSONArray takeDeltas(Context c) {
        JSONArray a;
        try {
            a = new JSONArray(prefs(c).getString(KEY_DELTAS, "[]"));
        } catch (Exception e) {
            a = new JSONArray();
        }
        prefs(c).edit().putString(KEY_DELTAS, "[]").commit();
        return a;
    }

    static synchronized double pendingDelta(Context c, String date, String id) {
        double sum = 0;
        try {
            JSONArray a = new JSONArray(prefs(c).getString(KEY_DELTAS, "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject d = a.getJSONObject(i);
                if (date.equals(d.optString("date")) && id.equals(d.optString("id"))) sum += d.optDouble("delta", 0);
            }
        } catch (Exception ignored) {
            // coda illeggibile: nessun delta
        }
        return sum;
    }

    /** Valore mostrato: quello inviato dall'app per la data, più i tocchi in coda, mai sotto zero. */
    static double counterValue(Context c, JSONObject p, String date, String id) {
        JSONObject byDate = p.optJSONObject("counterValues");
        JSONObject day = byDate == null ? null : byDate.optJSONObject(date);
        double base = day == null ? 0 : day.optDouble(id, 0);
        double v = base + pendingDelta(c, date, id);
        return v < 0 ? 0 : Math.round(v * 1000) / 1000.0;
    }

    static String fmt(double v, String unit) {
        String n = v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v).replace('.', ',');
        return unit == null || unit.isEmpty() ? n : n + " " + unit;
    }

    static List<JSONObject> counters(JSONObject p, int max) {
        ArrayList<JSONObject> out = new ArrayList<>();
        JSONArray a = p.optJSONArray("counters");
        if (a == null) return out;
        for (int i = 0; i < a.length() && out.size() < max; i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null && !o.optString("id").isEmpty()) out.add(o);
        }
        return out;
    }

    /* ---------------- Aggiornamento ---------------- */

    static void refreshAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (Class<?> k : ALL) {
            int[] ids = m.getAppWidgetIds(new ComponentName(c, k));
            if (ids.length == 0) continue;
            Intent i = new Intent(c, k).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            i.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
            c.sendBroadcast(i);
        }
        scheduleMidnight(c);
    }

    /** A mezzanotte i widget passano al giorno nuovo anche ad app chiusa (allarme inesatto, basta). */
    static void scheduleMidnight(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Calendar cal = now();
        cal.add(Calendar.DAY_OF_YEAR, 1);
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 30);
        cal.set(Calendar.MILLISECOND, 0);
        Intent i = new Intent(c, AgendaWidget.class).setAction(ACTION_TICK);
        PendingIntent pi = PendingIntent.getBroadcast(c, 9001, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.set(AlarmManager.RTC, cal.getTimeInMillis(), pi);
    }

    static PendingIntent openApp(Context c, String action, int req) {
        Intent i = new Intent(c, DiarioActivity.class)
            .putExtra("diario_action", action)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
