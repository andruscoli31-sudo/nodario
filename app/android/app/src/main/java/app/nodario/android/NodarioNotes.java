package app.nodario.android;

import android.content.Context;
import java.io.File;
import java.text.Normalizer;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Le note di Nodario viste dal Diario: sola lettura, e mai private, da rivedere o nel cestino. */
final class NodarioNotes {
    private NodarioNotes() {}

    private static final String SELECT = "SELECT n.id, COALESCE(n.title, (SELECT value FROM derived d WHERE d.note_id = n.id AND d.kind = 'title' AND d.deleted_at IS NULL LIMIT 1),"
        + " (SELECT value FROM derived d WHERE d.note_id = n.id AND d.kind = 'page_title' AND d.deleted_at IS NULL LIMIT 1), '') AS title, substr(n.body, 1, 20000), n.created_at"
        + " FROM notes n LEFT JOIN categories c ON c.id = n.category_id WHERE n.deleted_at IS NULL AND n.private = 0 AND n.pending = 0 AND COALESCE(c.private, 0) = 0";

    /** Null se Nodario non è mai stato aperto: qui non si crea nulla. */
    private static Db open(Context c) {
        File f = c.getDatabasePath("nodario.db");
        return f.exists() ? new Db(f.getPath()) : null;
    }

    static String fold(String s) { return Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT); }

    private static JSONObject note(JSONArray r) throws JSONException {
        String title = r.getString(1).trim(), body = r.getString(2).trim(), first = body.split("\n", 2)[0];
        String shown = title.isEmpty() ? first.substring(0, Math.min(first.length(), 140)) : title;
        return new JSONObject().put("id", r.getString(0)).put("title", shown).put("excerpt", body.substring(0, Math.min(body.length(), 160))).put("at", r.getLong(3));
    }

    static JSONArray find(Context c, JSONArray words, int limit) throws JSONException {
        JSONArray out = new JSONArray();
        try (Db db = open(c)) {
            if (db == null) return out;
            for (int from = 0; ; from += 200) {
                JSONArray rows = db.query(SELECT + " ORDER BY n.created_at DESC LIMIT 200 OFFSET ?", new JSONArray().put(from)).getJSONArray("rows");
                for (int i = 0; i < rows.length() && out.length() < limit; i++) {
                    JSONArray r = rows.getJSONArray(i);
                    String text = words.length() == 0 ? "" : fold(r.getString(1) + " " + r.getString(2));
                    boolean ok = true;
                    for (int w = 0; ok && w < words.length(); w++) ok = text.contains(words.getString(w));
                    if (ok) out.put(note(r));
                }
                if (rows.length() < 200 || out.length() >= limit) return out;
            }
        }
    }

    static JSONArray get(Context c, JSONArray ids) throws JSONException {
        JSONArray out = new JSONArray();
        try (Db db = open(c)) {
            if (db == null) return out;
            JSONArray rows = db.query(SELECT + " AND n.id IN (SELECT value FROM json_each(?))", new JSONArray().put(ids.toString())).getJSONArray("rows");
            for (int i = 0; i < rows.length(); i++) out.put(note(rows.getJSONArray(i)));
        }
        return out;
    }

    static String serverUrl(Context c) throws JSONException {
        try (Db db = open(c)) {
            if (db == null) return null;
            JSONArray rows = db.query("SELECT value FROM settings WHERE key = 'sync_config'", new JSONArray()).getJSONArray("rows");
            JSONObject s = rows.length() == 0 ? new JSONObject() : new JSONObject(rows.getJSONArray(0).getString(0));
            return s.optBoolean("on") && !s.optString("url").isEmpty() ? s.getString("url") : null;
        }
    }
}
