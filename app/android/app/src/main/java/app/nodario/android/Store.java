package app.nodario.android;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/** Allegati salvati con la loro impronta come nome: lo stesso file occupa spazio una volta sola. */
final class Store {
    private Store() {}

    static File files(Context c) { return dir(new File(c.getFilesDir(), "files")); }
    static File inbox(Context c) { return dir(new File(c.getFilesDir(), "inbox")); }
    static File work(Context c) { return dir(new File(c.getCacheDir(), "work")); }
    private static File dir(File f) { f.mkdirs(); return f; }

    static File file(Context c, String sha) {
        if (!sha.matches("[0-9a-f]{64}")) throw new IllegalArgumentException("sha256");
        return new File(files(c), sha);
    }
    static File workFile(Context c, String name) {
        if (!name.matches("[\\w][\\w. -]{0,120}")) throw new IllegalArgumentException("name");
        return new File(work(c), name);
    }

    static JSONObject put(Context c, InputStream in, String name, String mime) throws IOException, JSONException {
        File tmp = new File(files(c), "tmp-" + UUID.randomUUID());
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long size = 0;
            try (DigestInputStream d = new DigestInputStream(in, md); FileOutputStream out = new FileOutputStream(tmp)) {
                byte[] b = new byte[1 << 16];
                for (int n; (n = d.read(b)) > 0; size += n) out.write(b, 0, n);
                out.getFD().sync();
            }
            StringBuilder hex = new StringBuilder();
            for (byte x : md.digest()) hex.append(String.format(Locale.ROOT, "%02x", x));
            File to = file(c, hex.toString());
            if (!to.exists() && !tmp.renameTo(to)) throw new IOException("rename");
            return new JSONObject().put("name", name).put("mime", mime).put("size", size).put("sha256", hex.toString());
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        } finally {
            tmp.delete();
        }
    }

    static JSONObject put(Context c, Uri uri) throws IOException, JSONException {
        // Un'altra app non deve poterci far copiare i nostri stessi file privati.
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) throw new IOException("scheme");
        if ((c.getPackageName() + ".fileprovider").equals(uri.getAuthority())) throw new IOException("authority");
        String name = displayName(c, uri), mime = c.getContentResolver().getType(uri);
        String ext = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT) : "";
        if (mime == null || mime.equals("application/octet-stream") || mime.endsWith("/*")) {
            String byExt = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            mime = byExt != null ? byExt : "application/octet-stream";
        }
        try (InputStream in = c.getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("open");
            return put(c, in, name, mime);
        }
    }

    static String displayName(Context c, Uri uri) {
        try (Cursor q = c.getContentResolver().query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (q != null && q.moveToFirst() && q.getString(0) != null) return q.getString(0);
        } catch (RuntimeException ignored) { /* alcune app non dichiarano il nome */ }
        String s = uri.getLastPathSegment();
        return s != null ? s.substring(s.lastIndexOf('/') + 1) : "file";
    }

    static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] b = new byte[1 << 16];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
    }

    static void writeAtomic(File f, String text) throws IOException { writeAtomic(f, text.getBytes(StandardCharsets.UTF_8)); }
    static void writeAtomic(File f, byte[] data) throws IOException {
        File tmp = new File(f.getPath() + ".tmp");
        try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(data); o.getFD().sync(); }
        if (!tmp.renameTo(f)) throw new IOException("rename");
    }
    static void delete(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) delete(k);
        f.delete();
    }
}
