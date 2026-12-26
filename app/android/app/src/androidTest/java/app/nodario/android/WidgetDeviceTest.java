package app.nodario.android;

import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.appwidget.AppWidgetHost;
import android.appwidget.AppWidgetHostView;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import org.junit.Test;
import org.junit.runner.RunWith;

/** I widget ospitati come fa la schermata iniziale, con ciò che il Diario ha scritto davvero. */
@RunWith(AndroidJUnit4.class)
public class WidgetDeviceTest {
    private final Instrumentation in = InstrumentationRegistry.getInstrumentation();
    private final Context c = in.getTargetContext();

    private static String text(View v) {
        if (v.getVisibility() != View.VISIBLE) return "";
        if (v instanceof TextView) return ((TextView) v).getText() + "|";
        StringBuilder s = new StringBuilder();
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) s.append(text(((ViewGroup) v).getChildAt(i)));
        return s.toString();
    }

    private String host(Class<?> k, int w, int h) throws Exception {
        StringBuilder said = new StringBuilder();
        try (java.io.InputStream p = new ParcelFileDescriptor.AutoCloseInputStream(in.getUiAutomation().executeShellCommand("appwidget grantbind --package " + c.getPackageName() + " --user 0"))) {
            for (int b; (b = p.read()) >= 0; ) said.append((char) b);
        }
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        AppWidgetHost host = new AppWidgetHost(c, 77);
        int id = host.allocateAppWidgetId();
        Bundle o = new Bundle();
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, h);
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, h);
        assertTrue("permesso per ospitare i widget: " + said, m.bindAppWidgetIdIfAllowed(id, new ComponentName(c, k), o));
        AppWidgetHostView[] v = new AppWidgetHostView[1];
        in.runOnMainSync(() -> { host.startListening(); v[0] = host.createView(c, id, m.getAppWidgetInfo(id)); });
        String[] out = {""};
        for (int i = 0; i < 40 && out[0].isEmpty(); i++) { Thread.sleep(250); in.runOnMainSync(() -> out[0] = text(v[0])); }
        Thread.sleep(1500);
        in.runOnMainSync(() -> {
            float d = c.getResources().getDisplayMetrics().density;
            int x = Math.round(w * d), y = Math.round(h * d);
            for (int i = 0; i < 2; i++) { v[0].measure(View.MeasureSpec.makeMeasureSpec(x, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(y, View.MeasureSpec.EXACTLY)); v[0].layout(0, 0, x, y); }
            Bitmap b = Bitmap.createBitmap(x, y, Bitmap.Config.ARGB_8888);
            v[0].draw(new Canvas(b));
            try (FileOutputStream f = new FileOutputStream(new File(c.getExternalFilesDir(null), "widget-" + k.getSimpleName() + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, f); } catch (java.io.IOException e) { throw new RuntimeException(e); }
            out[0] = text(v[0]);
            host.stopListening();
        });
        host.deleteAppWidgetId(id);
        return out[0];
    }

    @Test public void hosted() throws Exception {
        String expect = InstrumentationRegistry.getArguments().getString("atteso", "");
        String agenda = host(AgendaWidget.class, 330, 180), counters = host(CountersWidget.class, 330, 200), proposals = host(ProposalsWidget.class, 330, 84), write = host(WriteWidget.class, 76, 84);
        assertTrue(agenda, agenda.contains(expect));
        assertTrue(counters, !counters.isEmpty());
        assertTrue(proposals, !proposals.isEmpty());
        assertTrue(write, !write.isEmpty());
    }
}
