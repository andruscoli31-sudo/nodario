package app.nodario.android;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.content.FileProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.mlkit.vision.common.InputImage;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.util.function.Predicate;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Verifiche che hanno senso solo su Android vero: condivisione, OCR, archivio sicuro, database. */
@RunWith(AndroidJUnit4.class)
public class DeviceTest {
    private final Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();

    @Before public void clean() { Store.delete(Store.inbox(c)); }

    private JSONObject share(Intent i, Predicate<JSONObject> until) throws Exception {
        c.startActivity(i.setClass(c, ShareActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        for (int k = 0; k < 100; k++) {
            JSONArray l = Inbox.list(c);
            if (l.length() > 0 && until.test(l.getJSONObject(0))) return l.getJSONObject(0);
            Thread.sleep(100);
        }
        throw new AssertionError("condivisione non salvata: " + Inbox.list(c));
    }

    @Test public void shareText() throws Exception {
        JSONObject o = share(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "https://example.com 你好").putExtra(Intent.EXTRA_SUBJECT, "Titolo"), x -> true);
        assertEquals("https://example.com 你好", o.getString("text"));
        assertEquals("Titolo", o.getString("subject"));
        Inbox.done(c, o.getString("box"));
        assertEquals(0, Inbox.list(c).length());
    }

    private Notification shown() {
        for (StatusBarNotification n : c.getSystemService(NotificationManager.class).getActiveNotifications()) if (n.getId() == Reminder.ID) return n.getNotification();
        return null;
    }
    @Test public void reminder() throws Exception {
        if (Build.VERSION.SDK_INT >= 33) InstrumentationRegistry.getInstrumentation().getUiAutomation().grantRuntimePermission(c.getPackageName(), "android.permission.POST_NOTIFICATIONS");
        long now = System.currentTimeMillis();
        JSONArray l = new JSONArray().put(new JSONObject().put("at", now + 60_000).put("title", "8 domande").put("text", "x")).put(new JSONObject().put("at", now + 86_400_000).put("title", "9 domande").put("text", "y"));
        Reminder.set(c, l, "Ripasso");
        assertEquals(null, shown());
        // Quando suona si vede l'avviso e resta in attesa il prossimo.
        assertEquals(now + 86_400_000, Reminder.next(c, now + 61_000));
        for (int k = 0; k < 50 && shown() == null; k++) Thread.sleep(100);
        assertEquals("8 domande", shown().extras.getString(Notification.EXTRA_TITLE));
        // Telefono rimasto spento per giorni: niente avvisi vecchi.
        Reminder.set(c, l, "Ripasso");
        assertEquals(0, Reminder.next(c, now + 3 * 86_400_000L));
        Thread.sleep(500);
        assertEquals(null, shown());
        Reminder.set(c, new JSONArray(), "Ripasso");
    }

    @Test public void ownPrivateFilesAreRefused() throws Exception {
        File f = Store.workFile(c, "mio.txt");
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(1); }
        Uri own = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", f);
        JSONObject o = share(new Intent(Intent.ACTION_SEND).setType("*/*").putExtra(Intent.EXTRA_STREAM, own).putExtra(Intent.EXTRA_TEXT, "x"), x -> true);
        assertEquals(0, o.getJSONArray("files").length());
        assertEquals(1, o.getInt("failed"));
    }

    @Test public void diaryPhotosAndBackupsCanBeHandedOver() {
        String a = c.getPackageName() + ".fileprovider";
        FileProvider.getUriForFile(c, a, new File(c.getExternalFilesDir(android.os.Environment.DIRECTORY_PICTURES), "JPEG_1.jpg"));
        FileProvider.getUriForFile(c, a, new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOCUMENTS), "Diario 6/diario.zip"));
    }

    @Test public void sameFileStoredOnce() throws Exception {
        JSONObject a = Store.put(c, new ByteArrayInputStream("ciao".getBytes()), "a.txt", "text/plain");
        JSONObject b = Store.put(c, new ByteArrayInputStream("ciao".getBytes()), "b.txt", "text/plain");
        assertEquals(a.getString("sha256"), b.getString("sha256"));
        assertTrue(Store.file(c, a.getString("sha256")).exists());
    }

    private static InputImage page(String... lines) {
        Bitmap b = Bitmap.createBitmap(1200, 200 * lines.length + 100, Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(b);
        k.drawColor(Color.WHITE);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setTextSize(90);
        for (int i = 0; i < lines.length; i++) k.drawText(lines[i], 60, 160 + 200 * i, p);
        return InputImage.fromBitmap(b, 0);
    }
    @Test public void ocrLatinAndChinese() throws Exception {
        String it = NodarioPlugin.read(page("Binario 9 per Lisbona", "Perché città"));
        assertTrue(it, it.contains("Lisbona") && it.contains("citt"));
        String zh = NodarioPlugin.read(page("北京学习书法"));
        assertTrue(zh, zh.contains("北京"));
    }

    @Test public void secrets() throws Exception {
        Secrets s = new Secrets(c);
        s.set("prova", "chiave-segreta");
        assertEquals("chiave-segreta", new Secrets(c).get("prova"));
        assertTrue(!c.getSharedPreferences("secrets", 0).getString("prova", "").contains("segreta"));
        s.set("prova", null);
        assertEquals(null, s.get("prova"));
    }

    @Test public void databaseSurvivesReopen() throws Exception {
        File f = new File(c.getCacheDir(), "t.db");
        c.deleteDatabase(f.getPath());
        f.delete();
        try (Db d = new Db(f.getPath())) { d.batch(new JSONArray("[{\"sql\":\"CREATE VIRTUAL TABLE f USING fts5(t)\"},{\"sql\":\"INSERT INTO f VALUES ('è vivo')\"}]")); }
        try (Db d = new Db(f.getPath())) { assertEquals("[[\"è vivo\"]]", d.query("SELECT t FROM f WHERE f MATCH 'vivo'", null).getJSONArray("rows").toString()); }
    }
}
