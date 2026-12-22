package app.nodario.android;

import androidx.sqlite.SQLiteConnection;
import androidx.sqlite.SQLiteStatement;
import androidx.sqlite.driver.bundled.BundledSQLiteDriver;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** SQLite incluso nell'app: stessa versione, con ricerca testuale, su qualunque telefono. */
final class Db implements AutoCloseable {
    private static final int INTEGER = 1, FLOAT = 2, NULL = 5;
    private final SQLiteConnection c;

    Db(String path) {
        c = new BundledSQLiteDriver().open(path);
        run("PRAGMA journal_mode = WAL");
        run("PRAGMA synchronous = FULL");
        run("PRAGMA busy_timeout = 5000");
        run("PRAGMA cache_size = -16000");
    }

    private void run(String sql) {
        try (SQLiteStatement s = c.prepare(sql)) { while (s.step()) { /* consuma il risultato */ } }
    }

    private static void bind(SQLiteStatement s, JSONArray p) throws JSONException {
        for (int i = 0; p != null && i < p.length(); i++) {
            Object v = p.get(i);
            if (v == JSONObject.NULL) s.bindNull(i + 1);
            else if (v instanceof Integer || v instanceof Long) s.bindLong(i + 1, ((Number) v).longValue());
            else if (v instanceof Number) {
                double d = ((Number) v).doubleValue();
                // JavaScript non distingue 5 da 5.0: un numero intero va salvato come intero.
                if (d == Math.rint(d) && Math.abs(d) < 9e15) s.bindLong(i + 1, (long) d); else s.bindDouble(i + 1, d);
            } else if (v instanceof Boolean) s.bindLong(i + 1, (Boolean) v ? 1 : 0);
            else s.bindText(i + 1, v.toString());
        }
    }

    synchronized JSONObject query(String sql, JSONArray params) throws JSONException {
        try (SQLiteStatement s = c.prepare(sql)) {
            bind(s, params);
            int n = s.getColumnCount();
            JSONArray cols = new JSONArray(), rows = new JSONArray();
            for (int i = 0; i < n; i++) cols.put(s.getColumnName(i));
            while (s.step()) {
                JSONArray r = new JSONArray();
                for (int i = 0; i < n; i++) {
                    switch (s.getColumnType(i)) {
                        case NULL: r.put(JSONObject.NULL); break;
                        case INTEGER: r.put(s.getLong(i)); break;
                        case FLOAT: r.put(s.getDouble(i)); break;
                        default: r.put(s.getText(i));
                    }
                }
                rows.put(r);
            }
            return new JSONObject().put("cols", cols).put("rows", rows);
        }
    }

    synchronized void batch(JSONArray stmts) throws JSONException {
        run("BEGIN IMMEDIATE");
        try {
            for (int i = 0; i < stmts.length(); i++) {
                JSONObject o = stmts.getJSONObject(i);
                try (SQLiteStatement s = c.prepare(o.getString("sql"))) {
                    bind(s, o.optJSONArray("params"));
                    while (s.step()) { /* consuma il risultato */ }
                }
            }
            run("COMMIT");
        } catch (Throwable t) {
            run("ROLLBACK");
            throw t;
        }
    }

    @Override public synchronized void close() { c.close(); }
}
