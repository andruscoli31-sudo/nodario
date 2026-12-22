package app.nodario.android;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** Esegue sul motore SQLite incluso nell'app ciò da cui dipende la ricerca. */
public class DbTest {
    @Test public void searchAndTypes() throws Exception {
        try (Db db = new Db(":memory:")) {
            db.batch(new JSONArray("[{\"sql\":\"CREATE VIRTUAL TABLE f USING fts5(t, tokenize = 'unicode61', prefix = '2 3')\"},{\"sql\":\"CREATE VIRTUAL TABLE v USING fts5vocab(f, row)\"},{\"sql\":\"INSERT INTO f(rowid,t) VALUES (?,?)\",\"params\":[1,\"citta 北 京 calligrafia\"]}]"));
            assertEquals(1, db.query("SELECT rowid FROM f WHERE f MATCH ?", new JSONArray().put("\"北 京\" AND \"callig\"*")).getJSONArray("rows").length());
            assertEquals(4, db.query("SELECT term, doc FROM v", null).getJSONArray("rows").length());
            JSONObject r = db.query("SELECT ? AS i, ? AS d, ? AS n, ? AS s, typeof(?) AS t", new JSONArray().put(1700000000000L).put(0.5).put(JSONObject.NULL).put("è").put(5.0));
            assertEquals("[[1700000000000,0.5,null,\"è\",\"integer\"]]", r.getJSONArray("rows").toString());
        }
    }
    @Test public void batchIsAtomic() throws Exception {
        try (Db db = new Db(":memory:")) {
            db.batch(new JSONArray("[{\"sql\":\"CREATE TABLE x(a)\"}]"));
            assertThrows(Exception.class, () -> db.batch(new JSONArray("[{\"sql\":\"INSERT INTO x VALUES (1)\"},{\"sql\":\"INSERT INTO manca VALUES (1)\"}]")));
            assertEquals("[[0]]", db.query("SELECT count(*) FROM x", null).getJSONArray("rows").toString());
        }
    }
}
