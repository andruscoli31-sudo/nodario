package app.nodario.android;

import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Il Diario: seconda icona e seconda finestra della stessa installazione, con pagina e archivio propri. */
public class DiarioActivity extends BridgeActivity {
    private static JSObject pendingLaunch;

    @Override protected void onCreate(Bundle state) {
        registerPlugin(DiarioPlugin.class);
        // Schermo protetto attivo già prima che la pagina sia caricata, se non è stato spento.
        if (DiarioPlugin.prefs(this).getBoolean("secure", true)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (state == null) pendingLaunch = launchData(getIntent());
        config = config();
        super.onCreate(state);
        EdgeToEdge.enable(this);
        try { Bars.paint(this, android.graphics.Color.parseColor(DiarioPlugin.prefs(this).getString("background", ""))); } catch (RuntimeException e) { /* primo avvio: vale il tema */ }
    }

    /** Stessa configurazione di Nodario, tranne la pagina da cui partire. */
    private CapConfig config() {
        JSONObject all = new JSONObject();
        try (InputStream in = getAssets().open("capacitor.config.json"); ByteArrayOutputStream b = new ByteArrayOutputStream()) {
            Store.copy(in, b);
            all = new JSONObject(b.toString(StandardCharsets.UTF_8.name()));
        } catch (Exception e) { /* sotto valgono le scelte più prudenti */ }
        JSONObject android = all.optJSONObject("android"), plugins = all.optJSONObject("plugins");
        return new CapConfig.Builder(this).setStartPath("/diario/index.html").setLoggingEnabled(false).setAllowMixedContent(false)
            .setWebContentsDebuggingEnabled(android != null && android.optBoolean("webContentsDebuggingEnabled", false))
            .setPluginsConfiguration(plugins == null ? new JSONObject() : plugins).create();
    }

    /** Testo condiviso, scorciatoia, widget o richiesta di Nodario. */
    static JSObject launchData(Intent in) {
        if (in == null || (in.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        JSObject d = new JSObject();
        if (Intent.ACTION_SEND.equals(in.getAction()) && "text/plain".equals(in.getType())) {
            String text = in.getStringExtra(Intent.EXTRA_TEXT), subject = in.getStringExtra(Intent.EXTRA_SUBJECT);
            if (text != null && !text.trim().isEmpty()) d.put("sharedText", subject != null && !subject.isEmpty() && !text.contains(subject) ? subject + "\n" + text : text);
        }
        if (in.hasExtra("diario_action")) d.put("action", in.getStringExtra("diario_action"));
        if (in.hasExtra("from")) d.put("from", in.getStringExtra("from"));
        if (in.hasExtra("note")) d.put("note", new JSObject().put("id", in.getStringExtra("note")).put("title", in.getStringExtra("note_title")));
        return d.has("action") || d.has("sharedText") ? d : null;
    }
    static JSObject takeLaunch() { JSObject d = pendingLaunch; pendingLaunch = null; return d; }
}
