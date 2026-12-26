package app.nodario.android;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Base64;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Scanner;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Circa una volta all'ora chiede al server quante proposte aspettano. Solo il numero: nessun titolo passa di qui. */
public class ProposalWorker extends Worker {
    private static final String NAME = "diario-proposte", CHANNEL = "proposte";
    static final int NOTIFICATION = 7101;

    public ProposalWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    static void set(Context c, boolean on, JSONObject o) {
        SharedPreferences.Editor e = DiarioPlugin.prefs(c).edit();
        // Con l'app aperta la persona ha già visto le proposte: da qui si avvisa solo se crescono.
        if (on) {
            e.putInt("pc_known", Integer.parseInt(o.optString("known", "0"))).putString("pc_title", o.optString("title")).putString("pc_one", o.optString("one")).putString("pc_many", o.optString("many")).apply();
            c.getSystemService(NotificationManager.class).cancel(NOTIFICATION);
            WorkManager.getInstance(c).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, new PeriodicWorkRequest.Builder(ProposalWorker.class, 1, TimeUnit.HOURS)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).setRequiresBatteryNotLow(true).build()).build());
        } else WorkManager.getInstance(c).cancelUniqueWork(NAME);
    }

    @NonNull @Override public Result doWork() {
        Context c = getApplicationContext();
        try {
            // Codice salvato dal Diario: DIARIO6.<[indirizzo, chiave, chiave del diario]>
            String code = new Secrets(c).get("diario.diario_server");
            if (code == null || !code.startsWith("DIARIO6.")) return Result.success();
            JSONArray s = new JSONArray(new String(Base64.decode(code.substring(8), Base64.URL_SAFE), StandardCharsets.UTF_8));
            check(c, count(s.getString(0), s.getString(1)));
            return Result.success();
        } catch (Exception e) {
            return Result.success(); // si riprova al giro successivo
        }
    }

    private static int count(String url, String key) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url.replaceAll("/+$", "") + "/diary/pending").openConnection();
        try {
            h.setConnectTimeout(15_000);
            h.setReadTimeout(15_000);
            h.setInstanceFollowRedirects(false);
            h.setRequestProperty("Authorization", "Bearer " + key);
            if (h.getResponseCode() != 200) throw new IOException("HTTP " + h.getResponseCode());
            try (Scanner in = new Scanner(h.getInputStream(), "UTF-8").useDelimiter("\\A")) { return new JSONObject(in.next()).getInt("count"); }
        } finally {
            h.disconnect();
        }
    }

    static void check(Context c, int n) {
        SharedPreferences p = DiarioPlugin.prefs(c);
        int known = p.getInt("pc_known", 0);
        p.edit().putInt("pc_known", n).apply();
        WidgetStore.setProposalCount(c, n);
        if (n <= known) return;
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager m = c.getSystemService(NotificationManager.class);
        String title = p.getString("pc_title", "Diario");
        m.createNotificationChannel(new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_DEFAULT));
        String text = n == 1 ? p.getString("pc_one", "") : String.format(p.getString("pc_many", "%d"), n);
        m.notify(NOTIFICATION, new NotificationCompat.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_stat_diario).setColor(0xFFBF4326).setContentTitle(title).setContentText(text)
            .setAutoCancel(true).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setContentIntent(WidgetStore.openApp(c, "proposals", 5)).build());
    }
}
