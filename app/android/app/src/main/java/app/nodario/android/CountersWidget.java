package app.nodario.android;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import java.util.List;
import org.json.JSONObject;

/** Contatori con − e + anche ad app chiusa: il tocco va in una coda che il Diario applica alla prossima apertura. */
public class CountersWidget extends DiarioWidget {
    static final String ACTION_STEP = "app.nodario.android.COUNTER_STEP";

    @Override public void onReceive(Context c, Intent in) {
        if (!ACTION_STEP.equals(in.getAction())) { super.onReceive(c, in); return; }
        String id = in.getStringExtra("id"), date = WidgetStore.today();
        double step = in.getDoubleExtra("step", 1);
        int sign = in.getIntExtra("sign", 1);
        // Sotto zero non si va, come nell'app.
        if (id != null && step > 0 && (sign > 0 || WidgetStore.counterValue(c, WidgetStore.payload(c), date, id) - step >= -1e-9)) WidgetStore.addDelta(c, date, id, sign * step);
        WidgetStore.refreshAll(c);
    }

    @Override RemoteViews views(Context c, int wid) {
        JSONObject p = WidgetStore.payload(c);
        String date = WidgetStore.today();
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.diario_counters);
        v.setInt(R.id.ct_mark, "setColorFilter", WidgetStore.tint());
        v.setTextViewText(R.id.ct_title, WidgetStore.text(p, "countersTitle", c.getString(R.string.diario_counters)));
        v.setOnClickPendingIntent(android.R.id.background, WidgetStore.openApp(c, "today", 4));
        List<JSONObject> list = WidgetStore.counters(p, WidgetStore.rows(c, wid, 44, 50, 6));
        v.setViewVisibility(R.id.ct_empty, list.isEmpty() ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.ct_empty, WidgetStore.text(p, p.optBoolean("locked") ? "locked" : "countersEmpty", c.getString(R.string.diario_open_once)));
        v.removeAllViews(R.id.ct_rows);
        int i = 0;
        for (JSONObject ct : list) {
            String id = ct.optString("id"), name = ct.optString("name");
            double step = ct.optDouble("step", 1) > 0 ? ct.optDouble("step", 1) : 1;
            RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.diario_counters_row);
            r.setTextViewText(R.id.row_title, name);
            r.setTextViewText(R.id.row_value, WidgetStore.fmt(WidgetStore.counterValue(c, p, date, id), ct.optString("unit")));
            r.setContentDescription(R.id.row_minus, String.format(WidgetStore.text(p, "minus", "− %s"), name));
            r.setContentDescription(R.id.row_plus, String.format(WidgetStore.text(p, "plus", "+ %s"), name));
            r.setOnClickPendingIntent(R.id.row_minus, step(c, id, step, -1, 100 + i * 2));
            r.setOnClickPendingIntent(R.id.row_plus, step(c, id, step, 1, 101 + i * 2));
            v.addView(R.id.ct_rows, r);
            i++;
        }
        return v;
    }

    private static PendingIntent step(Context c, String id, double step, int sign, int req) {
        Intent i = new Intent(c, CountersWidget.class).setAction(ACTION_STEP).putExtra("id", id).putExtra("step", step).putExtra("sign", sign);
        return PendingIntent.getBroadcast(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
