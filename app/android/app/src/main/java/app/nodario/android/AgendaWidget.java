package app.nodario.android;

import android.content.Context;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;

/** Il foglio di oggi con gli impegni accanto e la matita per scrivere. */
public class AgendaWidget extends DiarioWidget {
    @Override RemoteViews views(Context c, int id) {
        JSONObject p = WidgetStore.payload(c);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.diario_agenda);
        v.setInt(R.id.ag_band, "setColorFilter", WidgetStore.tint());
        v.setTextViewText(R.id.ag_weekday, WidgetStore.date(p, "EEE").toUpperCase(java.util.Locale.ROOT));
        v.setTextViewText(R.id.ag_day, WidgetStore.date(p, "d"));
        v.setTextViewText(R.id.ag_month, WidgetStore.date(p, "MMMM"));
        v.setContentDescription(R.id.ag_sheet, WidgetStore.date(p, WidgetStore.text(p, "dateFormat", "EEEE d MMMM")));
        JSONObject agenda = p.optJSONObject("agenda");
        JSONArray today = agenda == null ? null : agenda.optJSONArray(WidgetStore.today());
        int n = today == null ? 0 : today.length();
        boolean locked = p.optBoolean("locked", false);
        v.removeAllViews(R.id.ag_rows);
        int fit = Math.min(n, WidgetStore.rows(c, id, 76, 26, 8));
        for (int i = 0; i < fit; i++) {
            JSONObject e = today.optJSONObject(i);
            if (e == null) continue;
            RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.diario_agenda_row);
            r.setInt(R.id.row_color, "setColorFilter", Color.parseColor(e.optString("color", "#6B7280")));
            r.setTextViewText(R.id.row_time, e.optString("time"));
            r.setViewVisibility(R.id.row_time, e.optString("time").isEmpty() ? View.GONE : View.VISIBLE);
            r.setTextViewText(R.id.row_title, e.optString("title"));
            v.addView(R.id.ag_rows, r);
        }
        v.setTextViewText(R.id.ag_more, n > fit ? "+" + (n - fit) : "");
        v.setViewVisibility(R.id.ag_empty, n == 0 ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.ag_empty, locked ? WidgetStore.text(p, "locked", "") : WidgetStore.text(p, "agendaEmpty", c.getString(R.string.diario_open_once)));
        v.setContentDescription(R.id.ag_write, WidgetStore.text(p, "write", c.getString(R.string.diario_write)));
        v.setOnClickPendingIntent(android.R.id.background, WidgetStore.openApp(c, "today", 1));
        v.setOnClickPendingIntent(R.id.ag_write, WidgetStore.openApp(c, "new-note", 2));
        return v;
    }
}
