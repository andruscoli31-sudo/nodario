package app.nodario.android;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    @Override protected void onCreate(Bundle state) {
        registerPlugin(NodarioPlugin.class);
        super.onCreate(state);
        // Un riquadro del laboratorio non può aprire indirizzi, né qui né in un'altra app: la pagina che contiene è un dato.
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request.isForMainFrame()) return super.shouldOverrideUrlLoading(view, request);
                String scheme = request.getUrl().getScheme();
                return !("about".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme));
            }
        });
        EdgeToEdge.enable(this);
        toDiary(getIntent());
    }
    @Override protected void onNewIntent(Intent in) { if (!toDiary(in)) super.onNewIntent(in); }

    /** Dopo un riavvio del telefono le notifiche si aprono con la prima icona dell'app, ma sono tutte del Diario. */
    private boolean toDiary(Intent in) {
        if (in == null || !in.hasExtra("LocalNotificationId")) return false;
        startActivity(new Intent(in).setClass(this, DiarioActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        in.removeExtra("LocalNotificationId");
        return true;
    }
}
