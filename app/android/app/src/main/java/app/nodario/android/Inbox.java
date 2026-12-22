package app.nodario.android;

import android.content.Context;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Contenuti condivisi in attesa di entrare nell'archivio. */
final class Inbox {
    private Inbox() {}

    static void write(File box, JSONObject item) throws IOException {
        box.mkdirs();
        Store.writeAtomic(new File(box, "item.json"), item.toString());
    }
    static JSONObject read(File box) throws IOException, JSONException {
        return new JSONObject(new String(Files.readAllBytes(new File(box, "item.json").toPath()), StandardCharsets.UTF_8));
    }
    static JSONArray list(Context c) {
        JSONArray out = new JSONArray();
        File[] boxes = Store.inbox(c).listFiles();
        if (boxes == null) return out;
        Arrays.sort(boxes);
        for (File b : boxes) try { out.put(read(b).put("box", b.getName())); } catch (IOException | JSONException e) { /* scrittura in corso o incompleta */ }
        return out;
    }
    static void done(Context c, String box) {
        if (box.matches("[\\w-]+")) Store.delete(new File(Store.inbox(c), box));
    }
}
