package app.nodario.android;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override protected void onCreate(Bundle state) {
        registerPlugin(NodarioPlugin.class);
        super.onCreate(state);
        EdgeToEdge.enable(this);
    }
}
