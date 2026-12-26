package app.nodario.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import com.capacitorjs.plugins.localnotifications.LocalNotification;
import com.capacitorjs.plugins.localnotifications.LocalNotificationRestoreReceiver;
import com.capacitorjs.plugins.localnotifications.LocalNotificationSchedule;
import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONObject;

/**
 * Cambio di fuso orario, ora legale o ora di sistema: i promemoria sono legati all'ora locale
 * dell'impegno, quindi l'istante di consegna si ricalcola dal campo `local` salvato con la notifica
 * e il sistema li riprogramma, anche ad app chiusa. All'apertura l'app ricalcola comunque tutto.
 */
public class TimeChangeReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            NotificationStorage storage = new NotificationStorage(context);
            SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.ROOT);
            fmt.setTimeZone(TimeZone.getDefault());
            List<LocalNotification> changed = new ArrayList<>();
            for (LocalNotification n : storage.getSavedNotifications()) {
                Object extra = n.getExtra();
                LocalNotificationSchedule s = n.getSchedule();
                if (s == null || extra == null) continue;
                String local = new JSONObject(extra.toString()).optString("local", "");
                if (local.isEmpty()) continue;
                Date at = fmt.parse(local);
                if (at == null || (s.getAt() != null && s.getAt().getTime() == at.getTime())) continue;
                s.setAt(at);
                n.setSchedule(s);
                changed.add(n);
            }
            if (!changed.isEmpty()) storage.appendNotifications(changed);
        } catch (Exception ignored) {
            // in caso di errore restano gli orari precedenti; l'app li ricalcola all'apertura
        }
        new LocalNotificationRestoreReceiver().onReceive(context, intent);
        // i widget passano al giorno giusto anche ad app chiusa
        WidgetStore.refreshAll(context);
    }
}
