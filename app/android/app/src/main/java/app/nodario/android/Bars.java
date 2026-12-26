package app.nodario.android;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.view.View;
import com.getcapacitor.PluginCall;

/** Le strisce dietro l'orologio e la barra dei gesti hanno il colore della pagina. */
final class Bars {
    private Bars() {}

    /**
     * Capacitor rimette lo sfondo del tema del telefono a ogni cambio di stile o di configurazione:
     * qui il colore giusto si ricontrolla prima di ogni disegno, e si tocca solo se è cambiato.
     */
    static void paint(Activity a, int color) {
        View decor = a.getWindow().getDecorView();
        boolean first = decor.getTag(R.id.bars_color) == null;
        decor.setTag(R.id.bars_color, color);
        if (first) decor.getViewTreeObserver().addOnPreDrawListener(() -> { apply(decor); return true; });
        apply(decor);
    }

    private static void apply(View decor) {
        int want = (Integer) decor.getTag(R.id.bars_color);
        if (!(decor.getBackground() instanceof ColorDrawable) || ((ColorDrawable) decor.getBackground()).getColor() != want) decor.setBackgroundColor(want);
    }

    static void fromPage(PluginCall call, Activity a) {
        int color;
        try { color = Color.parseColor(call.getString("color", "")); } catch (RuntimeException e) { call.reject("Colore non valido"); return; }
        a.runOnUiThread(() -> { paint(a, color); call.resolve(); });
    }
}
