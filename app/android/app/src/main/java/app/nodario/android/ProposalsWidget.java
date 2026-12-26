package app.nodario.android;

import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;

/** Quante proposte aspettano una decisione, e le prossime per data. */
public class ProposalsWidget extends DiarioWidget {
    @Override RemoteViews views(Context c, int id) {
        JSONObject p = WidgetStore.payload(c), o = p.optJSONObject("proposals");
        int n = o == null ? 0 : o.optInt("count");
        RemoteViews v = new RemoteViews(c.getPackageName(), n > 0 ? R.layout.diario_proposals : R.layout.diario_proposals_none);
        v.setTextViewText(R.id.pr_count, String.valueOf(n));
        String text = n == 0 ? WidgetStore.text(p, "proposalsNone", c.getString(R.string.diario_proposals_none)) : n == 1 ? WidgetStore.text(p, "proposalsOne", "") : String.format(WidgetStore.text(p, "proposalsMany", "%d"), n);
        v.setTextViewText(R.id.pr_text, text);
        if (n > 0) {
            // Il numero grande è già scritto: accanto basta il resto della frase.
            v.setTextViewText(R.id.pr_text, WidgetStore.text(p, n == 1 ? "proposalsLabelOne" : "proposalsLabel", text));
            JSONArray next = o.optJSONArray("next");
            int k = next == null ? 0 : Math.min(next.length(), WidgetStore.rows(c, id, 72, 24, 4));
            v.removeAllViews(R.id.pr_rows);
            v.setViewVisibility(R.id.pr_rows, k > 0 ? View.VISIBLE : View.GONE);
            for (int i = 0; i < k; i++) {
                RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.diario_proposals_row);
                r.setTextViewText(R.id.row_title, next.optString(i));
                v.addView(R.id.pr_rows, r);
            }
        }
        v.setContentDescription(android.R.id.background, WidgetStore.text(p, "proposalsTitle", c.getString(R.string.diario_proposals)) + ". " + text);
        v.setOnClickPendingIntent(android.R.id.background, WidgetStore.openApp(c, "proposals", 6));
        return v;
    }
}
