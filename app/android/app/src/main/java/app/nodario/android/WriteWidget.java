package app.nodario.android;

import android.content.Context;
import android.widget.RemoteViews;

/** Un tocco e si scrive la giornata di oggi. */
public class WriteWidget extends DiarioWidget {
    @Override RemoteViews views(Context c, int id) {
        String label = WidgetStore.text(WidgetStore.payload(c), "write", c.getString(R.string.diario_write));
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.diario_write);
        v.setTextViewText(R.id.write_label, label);
        v.setContentDescription(android.R.id.background, label);
        v.setOnClickPendingIntent(android.R.id.background, WidgetStore.openApp(c, "new-note", 3));
        return v;
    }
}
