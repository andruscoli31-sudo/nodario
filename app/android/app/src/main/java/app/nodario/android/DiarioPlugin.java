package app.nodario.android;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.speech.RecognizerIntent;
import android.util.Base64;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.nio.file.Files;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Tutto il nativo che serve al Diario: archivio proprio, foto, scambio con Nodario, schermo protetto,
 * avvio da condivisione, scorciatoie e widget, impostazioni di sistema, colori, dettatura, impronta.
 */
@CapacitorPlugin(name = "DiarioNative")
public class DiarioPlugin extends Plugin {

    static final String PREFS = "diario_native";
    private static final String VAULT_ALIAS = "diario_vault";
    private static final String VAULT_KEY = "vault_ct";
    private static final String VAULT_IV = "vault_iv";

    private final ExecutorService dbThread = Executors.newSingleThreadExecutor();
    private final ExecutorService io = Executors.newFixedThreadPool(2);
    private Db db;

    private interface Work { JSObject run() throws Exception; }

    private void on(ExecutorService ex, PluginCall call, Work w) {
        ex.execute(() -> {
            try {
                JSObject r = w.run();
                if (r == null) call.resolve(); else call.resolve(r);
            } catch (Throwable t) {
                call.reject(t.getMessage() == null ? t.toString() : t.getMessage());
            }
        });
    }

    /** Le foto scattate vengono copiate nel Diario: gli scatti temporanei si tolgono dopo un giorno. */
    @Override
    public void load() {
        io.execute(() -> {
            File[] old = getContext().getExternalFilesDir(android.os.Environment.DIRECTORY_PICTURES) == null ? null
                : getContext().getExternalFilesDir(android.os.Environment.DIRECTORY_PICTURES).listFiles((d, n) -> n.startsWith("JPEG_"));
            if (old != null) for (File f : old) if (f.lastModified() < System.currentTimeMillis() - 86_400_000L) f.delete();
        });
    }

    @Override
    protected void handleOnDestroy() {
        dbThread.execute(() -> { if (db != null) { db.close(); db = null; } });
        dbThread.shutdown();
        io.shutdown();
    }

    /* ---------------- Archivio del Diario, separato da quello di Nodario ---------------- */

    private Db db() {
        if (db == null) db = new Db(getContext().getDatabasePath("diario.db").getPath());
        return db;
    }

    @PluginMethod
    public void query(PluginCall c) {
        on(dbThread, c, () -> JSObject.fromJSONObject(db().query(c.getString("sql"), c.getArray("params"))));
    }

    @PluginMethod
    public void batch(PluginCall c) {
        on(dbThread, c, () -> { db().batch(c.getArray("stmts")); return null; });
    }

    /* ---------------- Foto: un file ciascuna, fuori dall'archivio ---------------- */

    private File photos() {
        File d = new File(getContext().getFilesDir(), "diario-foto");
        d.mkdirs();
        return d;
    }

    private File photo(String name) {
        if (name == null || !name.matches("[\\w-]{1,120}")) throw new IllegalArgumentException("name");
        return new File(photos(), name);
    }

    @PluginMethod
    public void photoWrite(PluginCall c) {
        on(io, c, () -> { Store.writeAtomic(photo(c.getString("name")), Base64.decode(c.getString("data", ""), Base64.DEFAULT)); return null; });
    }

    @PluginMethod
    public void photoRead(PluginCall c) {
        on(io, c, () -> {
            File f = photo(c.getString("name"));
            return new JSObject().put("data", f.exists() ? Base64.encodeToString(Files.readAllBytes(f.toPath()), Base64.NO_WRAP) : null);
        });
    }

    @PluginMethod
    public void photoRemove(PluginCall c) {
        on(io, c, () -> {
            JSArray a = c.getArray("names", new JSArray());
            for (int i = 0; i < a.length(); i++) photo(a.getString(i)).delete();
            return null;
        });
    }

    @PluginMethod
    public void photoList(PluginCall c) {
        on(io, c, () -> {
            String[] all = photos().list((d, n) -> !n.endsWith(".tmp"));
            return new JSObject().put("names", all == null ? new JSONArray() : new JSONArray(all));
        });
    }

    /* ---------------- Chiavi, cifrate con la stessa cassaforte di Nodario ma con nomi propri ---------------- */

    @PluginMethod
    public void secretGet(PluginCall c) {
        on(io, c, () -> new JSObject().put("value", new Secrets(getContext()).get("diario." + c.getString("name", ""))));
    }

    @PluginMethod
    public void secretSet(PluginCall c) {
        on(io, c, () -> { new Secrets(getContext()).set("diario." + c.getString("name", ""), c.getString("value")); return null; });
    }

    /* ---------------- L'altra app: collegamenti e note in sola lettura ---------------- */

    @PluginMethod
    public void nodarioServer(PluginCall c) {
        on(io, c, () -> {
            String url = NodarioNotes.serverUrl(getContext());
            return new JSObject().put("url", url).put("key", url == null ? null : new Secrets(getContext()).get("sync_key"));
        });
    }

    @PluginMethod
    public void notesFind(PluginCall c) {
        on(io, c, () -> new JSObject().put("notes", NodarioNotes.find(getContext(), c.getArray("words", new JSArray()), c.getInt("limit", 20))));
    }

    @PluginMethod
    public void notesGet(PluginCall c) {
        on(io, c, () -> new JSObject().put("notes", NodarioNotes.get(getContext(), c.getArray("ids", new JSArray()))));
    }

    @PluginMethod
    public void noteCreate(PluginCall c) {
        on(io, c, () -> {
            String id = c.getString("id", "");
            if (!id.matches("[\\w-]{8,64}")) throw new IllegalArgumentException("id");
            Inbox.write(new File(Store.inbox(getContext()), "diario-" + id), new JSONObject().put("id", id).put("text", c.getString("text", "")).put("subject", c.getString("title", ""))
                .put("files", new JSONArray()).put("failed", 0).put("app", JSONObject.NULL).put("at", System.currentTimeMillis()).put("note", ""));
            return null;
        });
    }

    @PluginMethod
    public void openNodario(PluginCall c) {
        String to = c.getString("to", "home");
        if (!to.matches("[\\w/-]+")) { c.reject("to"); return; }
        getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("nodario://" + to + "?da=diario"), getContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        c.resolve();
    }

    @PluginMethod
    public void publishLinks(PluginCall c) {
        prefs(getContext()).edit().putString("links", c.getArray("links", new JSArray()).toString()).apply();
        c.resolve();
    }

    /** Voci del Diario collegate a una nota, per Nodario. */
    static JSONArray links(Context c, String note) throws JSONException {
        JSONArray all = new JSONArray(prefs(c).getString("links", "[]")), out = new JSONArray();
        for (int i = 0; i < all.length(); i++) if (note.equals(all.getJSONObject(i).optString("note"))) out.put(all.getJSONObject(i));
        return out;
    }

    /* ---------------- Proposte nuove, controllate ogni tanto ad app chiusa ---------------- */

    @PluginMethod
    public void proposalCheck(PluginCall c) {
        ProposalWorker.set(getContext(), c.getBoolean("on", false), c.getData());
        c.resolve();
    }

    /* ---------------- Schermo protetto (FLAG_SECURE) ---------------- */

    /** Le strisce dietro orologio e gesti prendono il colore della pagina, che cambia con il mese. */
    @PluginMethod
    public void setBackground(PluginCall call) {
        int color;
        try { color = android.graphics.Color.parseColor(call.getString("color", "")); } catch (RuntimeException e) { call.reject("Colore non valido"); return; }
        prefs(getContext()).edit().putInt("background", color).apply();
        getActivity().runOnUiThread(() -> { paint(getActivity(), color); call.resolve(); });
    }
    static void paint(Activity a, int color) {
        a.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(color));
        android.view.View page = a.findViewById(com.getcapacitor.android.R.id.webview);
        for (android.view.View v = page; v != null && v.getId() != android.R.id.content; v = v.getParent() instanceof android.view.View ? (android.view.View) v.getParent() : null) v.setBackgroundColor(color);
    }

    @PluginMethod
    public void setSecure(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        prefs(getContext()).edit().putBoolean("secure", on).apply();
        Activity a = getActivity();
        a.runOnUiThread(() -> {
            if (on) a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            call.resolve();
        });
    }

    /* ---------------- Avvio: condivisione, scorciatoie, widget ---------------- */

    @PluginMethod
    public void consumeLaunch(PluginCall call) {
        JSObject data = DiarioActivity.takeLaunch();
        call.resolve(data == null ? new JSObject() : data);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject data = DiarioActivity.launchData(intent);
        if (data != null) notifyListeners("launch", data, true);
    }

    /* ---------------- Impostazioni di sistema (guida Xiaomi, allarmi precisi) ---------------- */

    @PluginMethod
    public void openSettings(PluginCall call) {
        String target = call.getString("target", "app");
        Context ctx = getContext();
        String pkg = ctx.getPackageName();
        ArrayList<Intent> tries = new ArrayList<>();
        switch (target) {
            case "autostart":
                tries.add(new Intent().setComponent(new ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")));
                tries.add(new Intent().setComponent(new ComponentName("com.miui.securitycenter", "com.miui.appmanager.ApplicationsDetailsActivity")).putExtra("package_name", pkg));
                break;
            case "battery":
                tries.add(new Intent().setComponent(new ComponentName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity")).putExtra("package_name", pkg).putExtra("package_label", "Diario"));
                tries.add(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                break;
            case "notifications":
                tries.add(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg));
                break;
            case "exactAlarm":
                if (Build.VERSION.SDK_INT >= 31) tries.add(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + pkg)));
                break;
            default:
                break;
        }
        tries.add(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)));
        // `opened` è vero solo se si è aperta la schermata richiesta, non la scheda generica dell'app
        boolean opened = false;
        for (int k = 0; k < tries.size(); k++) {
            Intent i = tries.get(k);
            try {
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                opened = target.equals("app") || k < tries.size() - 1;
                break;
            } catch (Exception ignored) {
                // prova la successiva
            }
        }
        JSObject r = new JSObject();
        r.put("opened", opened);
        call.resolve(r);
    }

    /** Apre un link https nel browser o nell'app che lo gestisce (canzone del giorno). */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !url.startsWith("https://")) {
            call.reject("solo https");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("nessuna app per aprire il link");
        }
    }

    @PluginMethod
    public void deviceInfo(PluginCall call) {
        String m = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
        String low = m.toLowerCase(Locale.ROOT);
        JSObject r = new JSObject();
        r.put("manufacturer", m);
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("xiaomi", low.contains("xiaomi") || low.contains("redmi") || low.contains("poco"));
        call.resolve(r);
    }

    /* ---------------- Widget ---------------- */

    /** Widget: l'app scrive tutto ciò che serve ai widget ad app chiusa. Contratto: docs/diario/WIDGET.md. */
    @PluginMethod
    public void syncWidgets(PluginCall call) {
        JSObject data = call.getData();
        prefs(getContext()).edit().putString(WidgetStore.KEY_PAYLOAD, data.toString()).apply();
        WidgetStore.refreshAll(getContext());
        call.resolve();
    }

    /** Tocchi su − e + fatti dal widget ad app chiusa: restituiti e tolti dalla coda in un solo passaggio. */
    @PluginMethod
    public void consumeCounterDeltas(PluginCall call) {
        JSObject r = new JSObject();
        r.put("deltas", WidgetStore.takeDeltas(getContext()));
        call.resolve(r);
    }

    /* ---------------- Colori dinamici (Android 12+) ---------------- */

    @PluginMethod
    public void dynamicColors(PluginCall call) {
        JSObject r = new JSObject();
        if (Build.VERSION.SDK_INT >= 31) {
            Context c = getContext();
            r.put("available", true);
            r.put("light", hex(ContextCompat.getColor(c, android.R.color.system_accent1_700)));
            r.put("dark", hex(ContextCompat.getColor(c, android.R.color.system_accent1_200)));
        } else r.put("available", false);
        call.resolve(r);
    }

    private static String hex(int color) {
        return String.format("#%06X", 0xFFFFFF & color);
    }

    /* ---------------- Dettatura (riconoscimento vocale di sistema) ---------------- */

    @PluginMethod
    public void dictate(PluginCall call) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, call.getString("language", "it-IT"));
        i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        try {
            startActivityForResult(call, i, "onDictation");
        } catch (Exception e) {
            call.reject("unavailable");
        }
    }

    @ActivityCallback
    private void onDictation(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.reject("cancelled");
            return;
        }
        ArrayList<String> list = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        JSObject r = new JSObject();
        r.put("text", list != null && !list.isEmpty() ? list.get(0) : "");
        call.resolve(r);
    }

    /* ---------------- Cassaforte biometrica (Keystore + BiometricPrompt) ---------------- */

    @PluginMethod
    public void vaultStatus(PluginCall call) {
        int can = BiometricManager.from(getContext()).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        JSObject r = new JSObject();
        r.put("available", can == BiometricManager.BIOMETRIC_SUCCESS);
        r.put("stored", prefs(getContext()).contains(VAULT_KEY));
        call.resolve(r);
    }

    @PluginMethod
    public void vaultStore(PluginCall call) {
        String key = call.getString("key");
        if (key == null) {
            call.reject("missing key");
            return;
        }
        try {
            SecretKey sk = vaultKey(true);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, sk);
            authenticate(call, c, (cipher) -> {
                byte[] ct = cipher.doFinal(Base64.decode(key, Base64.NO_WRAP));
                prefs(getContext())
                    .edit()
                    .putString(VAULT_KEY, Base64.encodeToString(ct, Base64.NO_WRAP))
                    .putString(VAULT_IV, Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                    .apply();
                call.resolve();
            });
        } catch (Exception e) {
            call.reject("vault: " + e.getMessage());
        }
    }

    @PluginMethod
    public void vaultLoad(PluginCall call) {
        SharedPreferences p = prefs(getContext());
        String ct = p.getString(VAULT_KEY, null);
        String iv = p.getString(VAULT_IV, null);
        if (ct == null || iv == null) {
            call.reject("empty");
            return;
        }
        try {
            SecretKey sk = vaultKey(false);
            if (sk == null) {
                call.reject("empty");
                return;
            }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, sk, new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            authenticate(call, c, (cipher) -> {
                byte[] raw = cipher.doFinal(Base64.decode(ct, Base64.NO_WRAP));
                JSObject r = new JSObject();
                r.put("key", Base64.encodeToString(raw, Base64.NO_WRAP));
                java.util.Arrays.fill(raw, (byte) 0);
                call.resolve(r);
            });
        } catch (android.security.keystore.KeyPermanentlyInvalidatedException e) {
            clearVault();
            call.reject("invalidated");
        } catch (Exception e) {
            call.reject("vault: " + e.getMessage());
        }
    }

    @PluginMethod
    public void vaultClear(PluginCall call) {
        clearVault();
        call.resolve();
    }

    private void clearVault() {
        prefs(getContext()).edit().remove(VAULT_KEY).remove(VAULT_IV).apply();
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            ks.deleteEntry(VAULT_ALIAS);
        } catch (Exception ignored) {
            // nessuna chiave
        }
    }

    private SecretKey vaultKey(boolean create) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(VAULT_ALIAS)) {
            if (create) ks.deleteEntry(VAULT_ALIAS);
            else return (SecretKey) ks.getKey(VAULT_ALIAS, null);
        } else if (!create) return null;
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(VAULT_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);
        if (Build.VERSION.SDK_INT >= 30) b.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
        kg.init(b.build());
        return kg.generateKey();
    }

    private interface CipherUse {
        void run(Cipher c) throws Exception;
    }

    private void authenticate(PluginCall call, Cipher cipher, CipherUse use) {
        FragmentActivity act = (FragmentActivity) getActivity();
        act.runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt(act, ContextCompat.getMainExecutor(act), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    try {
                        BiometricPrompt.CryptoObject co = result.getCryptoObject();
                        use.run(co != null && co.getCipher() != null ? co.getCipher() : cipher);
                    } catch (Exception e) {
                        call.reject("vault: " + e.getMessage());
                    }
                }

                @Override
                public void onAuthenticationError(int code, CharSequence msg) {
                    call.reject("cancelled");
                }
            });
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(call.getString("title", "Diario"))
                .setNegativeButtonText(call.getString("cancel", "Cancel"))
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                .build();
            prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
        });
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

}
