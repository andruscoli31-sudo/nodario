package app.nodario.android;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override protected void onCreate(Bundle state) {
        registerPlugin(NodarioPlugin.class);
        super.onCreate(state);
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
