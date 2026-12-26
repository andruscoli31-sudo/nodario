package app.nodario.android;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;
import androidx.test.core.app.ApplicationProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.text.SimpleDateFormat;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

/** I widget del Diario disegnati davvero, ad app chiusa. Le immagini finiscono in build/widget. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 35, application = Application.class, qualifiers = "it-w393dp-h852dp-xhdpi")
public class WidgetTest {
    private Context c;
    private AppWidgetManager m;

    @Before public void start() throws Exception {
        c = ApplicationProvider.getApplicationContext();
        m = AppWidgetManager.getInstance(c);
        at("2027-03-31 09:00");
    }

    private static void at(String when) throws Exception { long t = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.ROOT).parse(when).getTime(); WidgetStore.clock = () -> t; }

    private static JSONObject event(String time, String title, String color) throws Exception { return new JSONObject().put("time", time).put("title", title).put("color", color); }

    private void payload(boolean locked, int proposals) throws Exception {
        JSONObject t = new JSONObject().put("agendaTitle", "Agenda").put("agendaEmpty", "Nessun impegno oggi.").put("write", "Scrivi").put("countersTitle", "Contatori").put("countersEmpty", "Nessun contatore attivo.")
            .put("locked", "Contenuto nascosto: il diario è bloccato.").put("minus", "Togli uno da %s").put("plus", "Aggiungi uno a %s").put("dateFormat", "EEEE d MMMM").put("locale", "it").put("proposalsTitle", "Proposte")
            .put("proposalsNone", "Niente da decidere").put("proposalsOne", "Una proposta da decidere").put("proposalsMany", "%d proposte da decidere").put("proposalsLabel", "proposte da decidere").put("proposalsLabelOne", "proposta da decidere");
        JSONObject agenda = new JSONObject(), values = new JSONObject();
        JSONArray counters = new JSONArray(), next = new JSONArray();
        if (!locked) {
            agenda.put("2027-03-31", new JSONArray().put(event("", "Compleanno di Giulia", "#B03A6B")).put(event("09:30", "Dentista, studio in via Verdi", "#2B5C9E")).put(event("13:00", "Pranzo con Marta", "#1F7A3A")).put(event("18:30", "Coro", "#A65300")));
            agenda.put("2027-04-01", new JSONArray().put(event("08:15", "Treno per Udine", "#0B6A94")));
            counters.put(new JSONObject().put("id", "a").put("name", "Bicchieri d’acqua").put("unit", "").put("step", 1)).put(new JSONObject().put("id", "b").put("name", "Pagine lette").put("unit", "").put("step", 5)).put(new JSONObject().put("id", "c").put("name", "Corsa").put("unit", "km").put("step", 0.5));
            values.put("2027-03-31", new JSONObject().put("a", 4).put("b", 25).put("c", 3.5));
            if (proposals > 0) next.put("gio 1 apr 15:00  Visita dal dentista").put("sab 3 apr  Gita a Trieste").put("lun 5 apr 09:00  Riunione");
        }
        JSONObject p = new JSONObject().put("texts", t).put("agenda", agenda).put("locked", locked).put("counters", counters).put("counterValues", values).put("proposals", new JSONObject().put("count", proposals).put("next", next));
        DiarioPlugin.prefs(c).edit().putString(WidgetStore.KEY_PAYLOAD, p.toString()).commit();
    }

    private View draw(String name, DiarioWidget w, int wdp, int hdp) throws Exception {
        int id = shadowOf(m).createWidget(w.getClass(), R.layout.diario_agenda);
        Bundle o = new Bundle();
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, hdp);
        m.updateAppWidgetOptions(id, o);
        FrameLayout box = new FrameLayout(c);
        View v = w.views(c, id).apply(c, box);
        box.addView(v);
        float k = c.getResources().getDisplayMetrics().density;
        int x = Math.round(wdp * k), y = Math.round(hdp * k);
        // Il testo che si adatta da solo si assesta al secondo giro, come sul telefono.
        for (int i = 0; i < 2; i++) { box.measure(View.MeasureSpec.makeMeasureSpec(x, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(y, View.MeasureSpec.EXACTLY)); box.layout(0, 0, x, y); }
        Bitmap b = Bitmap.createBitmap(x, y, Bitmap.Config.ARGB_8888);
        box.draw(new Canvas(b));
        File f = new File("build/widget/" + name + ".png");
        f.getParentFile().mkdirs();
        try (FileOutputStream s = new FileOutputStream(f)) { b.compress(Bitmap.CompressFormat.PNG, 100, s); }
        return box;
    }
    private static String text(View v) {
        if (v.getVisibility() != View.VISIBLE) return "";
        if (v instanceof TextView) return ((TextView) v).getText() + "|";
        StringBuilder s = new StringBuilder();
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) s.append(text(((ViewGroup) v).getChildAt(i)));
        return s.toString();
    }

    private void all(String mode) throws Exception {
        payload(false, 3);
        draw("agenda-" + mode, new AgendaWidget(), 330, 180);
        draw("agenda-piccola-" + mode, new AgendaWidget(), 240, 130);
        draw("scrivi-" + mode, new WriteWidget(), 76, 84);
        draw("contatori-" + mode, new CountersWidget(), 330, 200);
        draw("proposte-" + mode, new ProposalsWidget(), 330, 84);
        draw("proposte-grande-" + mode, new ProposalsWidget(), 330, 170);
        payload(false, 0);
        draw("proposte-vuoto-" + mode, new ProposalsWidget(), 330, 84);
    }
    @Test public void light() throws Exception { all("chiaro"); }
    @Test public void dark() throws Exception { RuntimeEnvironment.setQualifiers("+night"); all("scuro"); }
    @Test public void largeText() throws Exception { RuntimeEnvironment.setFontScale(1.3f); all("grande"); }

    @Test public void midnightWithTheAppClosed() throws Exception {
        payload(false, 0);
        assertTrue(text(draw("prova", new AgendaWidget(), 330, 180)).contains("Pranzo con Marta"));
        assertTrue(text(draw("prova", new CountersWidget(), 330, 200)).contains("3,5 km"));
        at("2027-04-01 00:01");
        String s = text(draw("agenda-dopo-mezzanotte", new AgendaWidget(), 330, 180));
        assertTrue(s, s.startsWith("GIO|1|aprile|") && s.contains("Treno per Udine") && !s.contains("Marta"));
        assertFalse(text(draw("prova", new CountersWidget(), 330, 200)).contains("3,5"));
    }

    @Test public void countersWorkWithTheAppClosed() throws Exception {
        payload(false, 0);
        CountersWidget w = new CountersWidget();
        w.onReceive(c, new Intent(CountersWidget.ACTION_STEP).putExtra("id", "a").putExtra("step", 1.0).putExtra("sign", 1));
        w.onReceive(c, new Intent(CountersWidget.ACTION_STEP).putExtra("id", "c").putExtra("step", 0.5).putExtra("sign", -1));
        String s = text(draw("prova", w, 330, 200));
        assertTrue(s, s.contains("|5|") && s.contains("|3 km|"));
        for (int i = 0; i < 9; i++) w.onReceive(c, new Intent(CountersWidget.ACTION_STEP).putExtra("id", "a").putExtra("step", 1.0).putExtra("sign", -1));
        assertTrue(text(draw("prova", w, 330, 200)).contains("|0|"));
        assertEquals(7, WidgetStore.takeDeltas(c).length()); // sotto zero non si va
        assertEquals(0, WidgetStore.takeDeltas(c).length());
    }

    @Test public void lockedShowsNothing() throws Exception {
        payload(true, 2);
        String s = text(draw("agenda-pin", new AgendaWidget(), 330, 180)) + text(draw("contatori-pin", new CountersWidget(), 330, 200)) + text(draw("proposte-pin", new ProposalsWidget(), 330, 170));
        assertTrue(s, s.contains("bloccato") && s.contains("proposte da decidere"));
        for (String x : new String[] {"Dentista", "Marta", "acqua", "Trieste"}) assertFalse(x, s.contains(x));
    }

    @Test public void beforeTheFirstOpening() throws Exception {
        String s = text(draw("agenda-mai-aperto", new AgendaWidget(), 330, 180)) + text(draw("prova", new CountersWidget(), 330, 200)) + text(draw("prova", new ProposalsWidget(), 330, 84));
        assertTrue(s, s.contains("Apri il Diario una volta"));
    }

    @Test public void newProposalsNotifyOnce() throws Exception {
        payload(false, 1);
        DiarioPlugin.prefs(c).edit().putInt("pc_known", 1).putString("pc_title", "Proposte").putString("pc_one", "Una").putString("pc_many", "%d proposte").commit();
        shadowOf((Application) c).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS);
        android.app.NotificationManager n = c.getSystemService(android.app.NotificationManager.class);
        ProposalWorker.check(c, 1);
        assertEquals(0, shadowOf(n).size());
        ProposalWorker.check(c, 3);
        assertEquals(1, shadowOf(n).size());
        assertEquals("3 proposte", shadowOf(n).getNotification(ProposalWorker.NOTIFICATION).extras.getString("android.text"));
        assertTrue(text(draw("prova", new ProposalsWidget(), 330, 84)).startsWith("3|"));
        n.cancelAll();
        ProposalWorker.check(c, 3);
        assertEquals(0, shadowOf(n).size());
    }

    @Test public void notesForTheDiary() throws Exception {
        assertEquals(0, NodarioNotes.find(c, new JSONArray(), 5).length());
        assertFalse(c.getDatabasePath("nodario.db").exists());
    }

    @Test public void launchData() {
        assertEquals("new-event", DiarioActivity.launchData(new Intent().putExtra("diario_action", "new-event").putExtra("note", "n1").putExtra("note_title", "T")).getString("action"));
        assertEquals("Titolo\nciao", DiarioActivity.launchData(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "ciao").putExtra(Intent.EXTRA_SUBJECT, "Titolo")).getString("sharedText"));
        assertEquals(null, DiarioActivity.launchData(new Intent(Intent.ACTION_MAIN)));
    }

    @Test public void icons() throws Exception {
        for (int[] x : new int[][] {{R.mipmap.ic_launcher, 0}, {R.mipmap.ic_diario, 1}}) {
            android.graphics.drawable.Drawable d = c.getDrawable(x[0]);
            Bitmap b = Bitmap.createBitmap(384, 384, Bitmap.Config.ARGB_8888);
            d.setBounds(0, 0, 384, 384);
            d.draw(new Canvas(b));
            new File("build/widget").mkdirs();
            try (FileOutputStream s = new FileOutputStream(new File("build/widget/icona-" + (x[1] == 0 ? "nodario" : "diario") + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, s); }
        }
    }
}
