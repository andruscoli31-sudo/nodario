package app.nodario.android;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.widget.RemoteViews;

/** Parte comune dei quattro widget del Diario: ogni copia si disegna per la sua misura. */
abstract class DiarioWidget extends AppWidgetProvider {
    abstract RemoteViews views(Context c, int id);

    @Override public void onReceive(Context c, Intent in) {
        if (WidgetStore.ACTION_TICK.equals(in.getAction())) WidgetStore.refreshAll(c);
        else super.onReceive(c, in);
    }
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, views(c, id));
        WidgetStore.scheduleMidnight(c);
    }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { m.updateAppWidget(id, views(c, id)); }
}
