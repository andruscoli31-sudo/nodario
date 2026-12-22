package app.nodario.android;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

public class CaptureWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, views(c));
    }
    static void refresh(Context c) {
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, CaptureWidget.class), views(c));
    }
    private static RemoteViews views(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        String last = c.getSharedPreferences("widget", Context.MODE_PRIVATE).getString("last", "");
        v.setTextViewText(R.id.widget_last, last.isEmpty() ? c.getString(R.string.widget_hint) : last);
        v.setOnClickPendingIntent(R.id.widget_add, go(c, "capture"));
        v.setOnClickPendingIntent(R.id.widget_search, go(c, "search"));
        v.setOnClickPendingIntent(R.id.widget_last, go(c, "home"));
        return v;
    }
    private static PendingIntent go(Context c, String to) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("nodario://" + to), c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, to.hashCode(), i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
