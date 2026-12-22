package app.nodario.android;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;
import java.io.File;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Riceve ciò che si condivide da altre app. Salva subito, senza aspettare la conferma, in una cartella
 * che l'app svuota alla prossima apertura: il contenuto è al sicuro anche se il telefono si spegne.
 */
public class ShareActivity extends Activity {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable leave = this::finish;
    private File box;
    private JSONObject item;
    private boolean saved;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.share);
        getWindow().setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
        findViewById(R.id.share_root).setOnClickListener(v -> done());
        findViewById(R.id.share_card).setOnClickListener(v -> { });
        findViewById(R.id.share_done).setOnClickListener(v -> done());
        findViewById(R.id.share_open).setOnClickListener(v -> { done(); startActivity(new Intent(this, MainActivity.class)); });
        EditText note = findViewById(R.id.share_note);
        note.setOnFocusChangeListener((v, f) -> { if (f) ui.removeCallbacks(leave); });
        note.setOnClickListener(v -> ui.removeCallbacks(leave));
        String id = state != null ? state.getString("box") : null;
        if (id != null) { // schermo ruotato: è già stato salvato
            box = new File(Store.inbox(this), id);
            io.execute(() -> { try { item = Inbox.read(box); ui.post(() -> show(true)); } catch (Exception e) { ui.post(() -> show(false)); } });
            return;
        }
        box = new File(Store.inbox(this), System.currentTimeMillis() + "-" + UUID.randomUUID());
        Intent in = getIntent();
        io.execute(() -> {
            boolean ok;
            try { ok = save(in); } catch (Exception | OutOfMemoryError e) { ok = false; }
            boolean r = ok;
            ui.post(() -> show(r));
        });
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); if (saved) out.putString("box", box.getName()); }

    private boolean save(Intent in) throws Exception {
        Set<Uri> uris = new LinkedHashSet<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(in.getAction())) {
            ArrayList<Uri> l = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) uris.addAll(l);
        } else {
            Uri u = in.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        }
        if (in.getClipData() != null) for (int i = 0; i < in.getClipData().getItemCount(); i++) { Uri u = in.getClipData().getItemAt(i).getUri(); if (u != null) uris.add(u); }
        uris.remove(null);
        JSONArray files = new JSONArray();
        int failed = 0;
        for (Uri u : uris) try { files.put(Store.put(getApplicationContext(), u)); } catch (Exception e) { failed++; }
        List<String> texts = new ArrayList<>();
        ArrayList<CharSequence> many = in.getCharSequenceArrayListExtra(Intent.EXTRA_TEXT);
        if (many != null) for (CharSequence s : many) texts.add(s.toString());
        CharSequence one = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (one == null) one = in.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
        if (one != null) texts.add(one.toString());
        String text = String.join("\n\n", texts);
        if (files.length() == 0 && text.trim().isEmpty()) return false;
        String subject = in.getStringExtra(Intent.EXTRA_SUBJECT);
        Uri ref = getReferrer();
        item = new JSONObject().put("text", text).put("subject", subject == null ? "" : subject).put("files", files).put("failed", failed)
            .put("app", ref != null && "android-app".equals(ref.getScheme()) ? ref.getHost() : JSONObject.NULL).put("at", System.currentTimeMillis()).put("note", "");
        Inbox.write(box, item);
        return true;
    }

    private void show(boolean ok) {
        saved = ok;
        TextView title = findViewById(R.id.share_title), detail = findViewById(R.id.share_detail);
        title.setText(ok ? R.string.share_saved : R.string.share_failed);
        if (ok) {
            title.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            int n = item.optJSONArray("files") == null ? 0 : item.optJSONArray("files").length();
            String t = item.optString("subject").isEmpty() ? item.optString("text") : item.optString("subject");
            String what = n > 0 ? getResources().getQuantityString(R.plurals.share_files, n, n) : t;
            if (item.optInt("failed") > 0) what += " · " + getString(R.string.share_partial, item.optInt("failed"));
            detail.setText(what);
            findViewById(R.id.share_note).setVisibility(View.VISIBLE);
            findViewById(R.id.share_actions).setVisibility(View.VISIBLE);
            ui.postDelayed(leave, 4500);
        } else {
            detail.setText(R.string.share_failed_detail);
            ui.postDelayed(leave, 3500);
        }
    }

    private void done() {
        ui.removeCallbacks(leave);
        String note = ((EditText) findViewById(R.id.share_note)).getText().toString().trim();
        if (saved && !note.isEmpty()) {
            JSONObject it = item;
            File b = box;
            Toast.makeText(this, R.string.share_note_added, Toast.LENGTH_SHORT).show();
            try { Inbox.write(b, it.put("note", note)); } catch (Exception e) { Toast.makeText(this, R.string.share_failed, Toast.LENGTH_LONG).show(); return; }
        }
        InputMethodManager im = getSystemService(InputMethodManager.class);
        im.hideSoftInputFromWindow(findViewById(R.id.share_root).getWindowToken(), 0);
        finish();
    }

    @Override protected void onDestroy() { ui.removeCallbacks(leave); io.shutdown(); super.onDestroy(); }
}
