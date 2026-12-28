package app.nodario.android;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PermissionState;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "Nodario", permissions = @Permission(alias = "avvisi", strings = { "android.permission.POST_NOTIFICATIONS" }))
public class NodarioPlugin extends Plugin {
    private final ExecutorService dbThread = Executors.newSingleThreadExecutor();
    private final ExecutorService io = Executors.newFixedThreadPool(2);
    private Db db;
    private Secrets secrets;

    private interface Work { JSObject run() throws Exception; }
    private void on(ExecutorService ex, PluginCall call, Work w) {
        ex.execute(() -> {
            try { JSObject r = w.run(); if (r == null) call.resolve(); else call.resolve(r); }
            catch (Throwable t) { call.reject(t.getMessage() == null ? t.toString() : t.getMessage()); }
        });
    }
    private static JSObject js(JSONObject o) throws Exception { return JSObject.fromJSONObject(o); }

    @Override public void load() {
        secrets = new Secrets(getContext());
        dbThread.execute(() -> { try { db(); } catch (RuntimeException e) { /* se non si apre, lo dice la prima richiesta */ } }); // intanto che la pagina si carica
    }
    @Override protected void handleOnDestroy() { dbThread.execute(() -> { if (db != null) { db.close(); db = null; } }); dbThread.shutdown(); io.shutdown(); }
    @Override protected void handleOnResume() { notifyListeners("inbox", new JSObject()); }

    // ---------- database
    private Db db() { if (db == null) db = new Db(getContext().getDatabasePath("nodario.db").getPath()); return db; }
    @PluginMethod public void query(PluginCall c) { on(dbThread, c, () -> js(db().query(c.getString("sql"), c.getArray("params")))); }
    @PluginMethod public void batch(PluginCall c) { on(dbThread, c, () -> { db().batch(c.getArray("stmts")); return null; }); }

    // ---------- contenuti condivisi
    @PluginMethod public void inbox(PluginCall c) { on(io, c, () -> new JSObject().put("items", Inbox.list(getContext()))); }
    @PluginMethod public void inboxDone(PluginCall c) { on(io, c, () -> { Inbox.done(getContext(), c.getString("box", "")); return null; }); }

    // ---------- il Diario, l'altra app: solo collegamenti, mai i suoi contenuti
    @PluginMethod public void diaryLinks(PluginCall c) { on(io, c, () -> new JSObject().put("links", DiarioPlugin.links(getContext(), c.getString("note", "")))); }
    @PluginMethod public void setBackground(PluginCall c) { Bars.fromPage(c, getActivity()); }
    @PluginMethod public void diaryOpen(PluginCall c) {
        Intent i = new Intent(getContext(), DiarioActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("diario_action", c.getString("to", "today")).putExtra("from", "nodario");
        if (c.getString("note") != null) i.putExtra("note", c.getString("note")).putExtra("note_title", c.getString("title", ""));
        getActivity().startActivity(i);
        c.resolve();
    }

    // ---------- file
    @PluginMethod public void dirs(PluginCall c) { c.resolve(new JSObject().put("files", Store.files(getContext()).getPath()).put("work", Store.work(getContext()).getPath())); }
    @PluginMethod public void pick(PluginCall c) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, c.getBoolean("multiple", true));
        JSArray t = c.getArray("types", new JSArray());
        String[] types = new String[t.length()];
        for (int k = 0; k < types.length; k++) types[k] = t.optString(k);
        if (types.length > 0) i.putExtra(Intent.EXTRA_MIME_TYPES, types);
        start(c, i, "picked");
    }
    private void start(PluginCall c, Intent i, String cb) {
        try { startActivityForResult(c, i, cb); } catch (ActivityNotFoundException e) { c.reject("NO_APP"); }
    }
    @ActivityCallback private void picked(PluginCall c, ActivityResult r) {
        if (c == null) return;
        on(io, c, () -> {
            JSONArray out = new JSONArray();
            Intent d = r.getData();
            if (r.getResultCode() == Activity.RESULT_OK && d != null) {
                List<Uri> uris = new ArrayList<>();
                ClipData clip = d.getClipData();
                if (clip != null) for (int k = 0; k < clip.getItemCount(); k++) uris.add(clip.getItemAt(k).getUri());
                else if (d.getData() != null) uris.add(d.getData());
                for (Uri u : uris) out.put(Store.put(getContext(), u));
            }
            return new JSObject().put("files", out);
        });
    }
    @PluginMethod public void camera(PluginCall c) {
        boolean video = c.getBoolean("video", false);
        File f = Store.workFile(getContext(), video ? "camera.mp4" : "camera.jpg");
        f.delete();
        Intent i = new Intent(video ? MediaStore.ACTION_VIDEO_CAPTURE : MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri(f))
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        start(c, i, "shot");
    }
    @ActivityCallback private void shot(PluginCall c, ActivityResult r) {
        if (c == null) return;
        boolean video = c.getBoolean("video", false);
        on(io, c, () -> {
            JSONArray out = new JSONArray();
            File f = Store.workFile(getContext(), video ? "camera.mp4" : "camera.jpg");
            if (r.getResultCode() == Activity.RESULT_OK && f.length() > 0) out.put(Store.put(getContext(), new FileInputStream(f), video ? "video.mp4" : "foto.jpg", video ? "video/mp4" : "image/jpeg"));
            f.delete();
            return new JSObject().put("files", out);
        });
    }
    /** Scrittura a pezzi: un backup o una registrazione lunga non devono stare tutti in memoria. */
    @PluginMethod public void append(PluginCall c) {
        on(io, c, () -> {
            byte[] b = Base64.decode(c.getString("data", ""), Base64.DEFAULT);
            try (FileOutputStream o = new FileOutputStream(Store.workFile(getContext(), c.getString("name", "")), !c.getBoolean("reset", false))) { o.write(b); }
            return null;
        });
    }
    @PluginMethod public void commit(PluginCall c) {
        on(io, c, () -> {
            File f = Store.workFile(getContext(), c.getString("work", ""));
            JSObject o = js(Store.put(getContext(), new FileInputStream(f), c.getString("name", "file"), c.getString("mime", "application/octet-stream")));
            f.delete();
            return o;
        });
    }
    @PluginMethod public void discard(PluginCall c) { on(io, c, () -> { Store.workFile(getContext(), c.getString("name", "")).delete(); return null; }); }
    /** Toglie i file non più citati da nessuna nota, tranne quelli arrivati nell'ultima giornata. */
    @PluginMethod public void sweep(PluginCall c) {
        on(io, c, () -> {
            java.util.Set<String> keep = new java.util.HashSet<>();
            JSArray k = c.getArray("keep");
            if (k == null) throw new IllegalArgumentException("keep");
            for (int i = 0; i < k.length(); i++) keep.add(k.getString(i));
            JSONArray in = Inbox.list(getContext());
            for (int i = 0; i < in.length(); i++) { JSONArray f = in.getJSONObject(i).getJSONArray("files"); for (int j = 0; j < f.length(); j++) keep.add(f.getJSONObject(j).getString("sha256")); }
            int n = 0;
            File[] all = Store.files(getContext()).listFiles();
            if (all != null) for (File f : all) if (!keep.contains(f.getName()) && f.lastModified() < System.currentTimeMillis() - 86_400_000L && f.delete()) n++;
            return new JSObject().put("removed", n);
        });
    }
    @PluginMethod public void has(PluginCall c) { on(io, c, () -> { File f = Store.file(getContext(), c.getString("sha256", "")); return new JSObject().put("has", f.exists()).put("size", f.length()); }); }
    /** Lettura di un tratto di file, per backup e ripristino di qualunque dimensione. */
    @PluginMethod public void readAt(PluginCall c) {
        on(io, c, () -> {
            byte[] b = new byte[Math.min(c.getInt("length", 0), 1 << 20)];
            try (java.io.RandomAccessFile f = new java.io.RandomAccessFile(Store.file(getContext(), c.getString("sha256", "")), "r")) { f.seek(c.getData().getLong("offset")); f.readFully(b); }
            return new JSObject().put("data", Base64.encodeToString(b, Base64.NO_WRAP));
        });
    }

    private Uri uri(File f) { return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f); }
    @PluginMethod public void open(PluginCall c) {
        on(io, c, () -> {
            File from = Store.file(getContext(), c.getString("sha256", ""));
            String safe = c.getString("name", "file").replaceAll("[^\\w. -]", "_");
            File to = Store.workFile(getContext(), "v " + safe.substring(Math.max(0, safe.length() - 80)).replaceAll("^\\W+", ""));
            try (FileInputStream i = new FileInputStream(from); FileOutputStream o = new FileOutputStream(to)) { Store.copy(i, o); }
            String mime = c.getString("mime", "*/*");
            boolean share = c.getBoolean("share", false);
            Intent i = new Intent(share ? Intent.ACTION_SEND : Intent.ACTION_VIEW).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (share) i.setType(mime).putExtra(Intent.EXTRA_STREAM, uri(to)); else i.setDataAndType(uri(to), mime);
            i.setClipData(ClipData.newRawUri("", uri(to)));
            getActivity().startActivity(Intent.createChooser(i, null));
            return null;
        });
    }

    // ---------- backup: scelta del luogo da parte dell'utente
    @PluginMethod public void saveAs(PluginCall c) {
        start(c, new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(c.getString("mime", "application/zip")).putExtra(Intent.EXTRA_TITLE, c.getString("title", "nodario.zip")), "savedAs");
    }
    @ActivityCallback private void savedAs(PluginCall c, ActivityResult r) {
        if (c == null) return;
        on(io, c, () -> {
            boolean ok = r.getResultCode() == Activity.RESULT_OK && r.getData() != null && r.getData().getData() != null;
            if (ok) copyOut(Store.workFile(getContext(), c.getString("work", "")), r.getData().getData());
            Store.workFile(getContext(), c.getString("work", "")).delete();
            return new JSObject().put("saved", ok);
        });
    }
    private void copyOut(File f, Uri to) throws IOException {
        try (InputStream i = new FileInputStream(f); OutputStream o = getContext().getContentResolver().openOutputStream(to, "w")) {
            if (o == null) throw new IOException("open");
            Store.copy(i, o);
        }
    }
    @PluginMethod public void pickFolder(PluginCall c) { start(c, new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION), "folder"); }
    @ActivityCallback private void folder(PluginCall c, ActivityResult r) {
        if (c == null) return;
        Uri u = r.getData() == null ? null : r.getData().getData();
        if (r.getResultCode() != Activity.RESULT_OK || u == null) { c.resolve(new JSObject()); return; }
        getContext().getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions())
            if (!p.getUri().equals(u)) getContext().getContentResolver().releasePersistableUriPermission(p.getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        c.resolve(new JSObject().put("uri", u.toString()).put("name", DocumentsContract.getTreeDocumentId(u).replaceFirst("^[^:]*:", "")));
    }
    /** Salva nella cartella scelta e conserva solo le ultime copie con lo stesso prefisso. */
    @PluginMethod public void saveInFolder(PluginCall c) {
        on(io, c, () -> {
            Uri tree = Uri.parse(c.getString("uri", ""));
            String root = DocumentsContract.getTreeDocumentId(tree), prefix = c.getString("prefix", "nodario-auto-");
            File f = Store.workFile(getContext(), c.getString("work", ""));
            Uri doc = DocumentsContract.createDocument(getContext().getContentResolver(), DocumentsContract.buildDocumentUriUsingTree(tree, root), c.getString("mime", "application/octet-stream"), c.getString("title", "nodario.zip"));
            if (doc == null) throw new IOException("create");
            copyOut(f, doc);
            f.delete();
            TreeMap<String, String> mine = new TreeMap<>();
            try (android.database.Cursor q = getContext().getContentResolver().query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, root),
                new String[] {DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_DOCUMENT_ID}, null, null, null)) {
                while (q != null && q.moveToNext()) if (q.getString(0).startsWith(prefix)) mine.put(q.getString(0), q.getString(1));
            }
            int keep = c.getInt("keep", 5);
            while (mine.size() > keep) DocumentsContract.deleteDocument(getContext().getContentResolver(), DocumentsContract.buildDocumentUriUsingTree(tree, mine.pollFirstEntry().getValue()));
            return null;
        });
    }

    // ---------- testo dalle immagini, sul telefono
    @PluginMethod public void ocr(PluginCall c) {
        on(io, c, () -> {
            File f = Store.file(getContext(), c.getString("sha256", ""));
            StringBuilder out = new StringBuilder();
            if ("application/pdf".equals(c.getString("mime"))) {
                try (ParcelFileDescriptor fd = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY); PdfRenderer pdf = new PdfRenderer(fd)) {
                    int pages = Math.min(pdf.getPageCount(), c.getInt("pages", 60));
                    for (int i = 0; i < pages; i++) {
                        Bitmap b;
                        try (PdfRenderer.Page p = pdf.openPage(i)) {
                            float k = 1800f / Math.max(p.getWidth(), p.getHeight());
                            b = Bitmap.createBitmap(Math.max(1, Math.round(p.getWidth() * k)), Math.max(1, Math.round(p.getHeight() * k)), Bitmap.Config.ARGB_8888);
                            b.eraseColor(Color.WHITE);
                            p.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                        }
                        String t = read(InputImage.fromBitmap(b, 0));
                        b.recycle();
                        if (!t.isEmpty()) out.append(out.length() > 0 ? "\n\n" : "").append(t);
                    }
                }
            } else out.append(read(InputImage.fromFilePath(getContext(), Uri.fromFile(f))));
            return new JSObject().put("text", out.toString());
        });
    }
    static String read(InputImage img) throws Exception {
        String latin, zh;
        try (TextRecognizer r = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)) { latin = Tasks.await(r.process(img)).getText(); }
        try (TextRecognizer r = TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build())) { zh = Tasks.await(r.process(img)).getText(); }
        // Il modello cinese legge anche le lettere latine ma perde gli accenti: si usa solo se ci sono ideogrammi.
        long han = zh.codePoints().filter(Character::isIdeographic).count();
        return han >= 2 && han * 10 >= zh.length() ? zh : latin;
    }

    // ---------- dettatura con il servizio vocale del telefono
    @PluginMethod public void dictate(PluginCall c) {
        start(c, new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, c.getString("lang", Locale.getDefault().toLanguageTag())), "dictated");
    }
    @ActivityCallback private void dictated(PluginCall c, ActivityResult r) {
        if (c == null) return;
        ArrayList<String> l = r.getData() == null ? null : r.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        c.resolve(new JSObject().put("text", l == null || l.isEmpty() ? "" : l.get(0)));
    }

    // ---------- chiavi, widget, sistema
    @PluginMethod public void secretSet(PluginCall c) { on(io, c, () -> { secrets.set(c.getString("name", ""), c.getString("value")); return null; }); }
    @PluginMethod public void secretGet(PluginCall c) { on(io, c, () -> new JSObject().put("value", secrets.get(c.getString("name", "")))); }
    /** Il testo negli appunti, chiesto solo quando la persona tocca «Incolla»: dentro la pagina Android non lo lascia leggere. */
    @PluginMethod public void pasted(PluginCall c) {
        getActivity().runOnUiThread(() -> {
            try {
                android.content.ClipData d = ((android.content.ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE)).getPrimaryClip();
                CharSequence s = d == null || d.getItemCount() == 0 ? null : d.getItemAt(0).coerceToText(getContext());
                c.resolve(s == null ? new JSObject() : new JSObject().put("text", s.toString()));
            } catch (RuntimeException e) { c.resolve(new JSObject()); }
        });
    }
    @PluginMethod public void widget(PluginCall c) {
        SharedPreferences p = getContext().getSharedPreferences("widget", Context.MODE_PRIVATE);
        p.edit().putString("last", c.getString("last", "")).apply();
        CaptureWidget.refresh(getContext());
        c.resolve();
    }
    // ---------- promemoria del ripasso
    @PluginMethod public void remind(PluginCall c) { on(io, c, () -> { Reminder.set(getContext(), c.getArray("list", new JSArray()), c.getString("channel", "Nodario")); return null; }); }
    @PluginMethod public void canNotify(PluginCall c) {
        if (!Reminder.allowed(getContext()) && c.getBoolean("ask", false) && Build.VERSION.SDK_INT >= 33 && getPermissionState("avvisi") != PermissionState.GRANTED) requestPermissionForAlias("avvisi", c, "asked");
        else asked(c);
    }
    @PermissionCallback private void asked(PluginCall c) { if (c != null) c.resolve(new JSObject().put("ok", Reminder.allowed(getContext()))); }
    @PluginMethod public void appSettings(PluginCall c) {
        getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())));
        c.resolve();
    }
}
