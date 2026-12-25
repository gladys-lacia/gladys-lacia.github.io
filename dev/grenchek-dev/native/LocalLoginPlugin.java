package com.ding.grenchek;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;

import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import org.json.JSONObject;

@CapacitorPlugin(name = "LocalLogin")
public class LocalLoginPlugin extends Plugin {
    private static final String FOLDER = "primary:GDLC Apps/grenchek-app";
    private static final String FILE = "local-login.json";
    private static final String GROCERY_FILE = "localdata-grocerylist.json";
    private static final String QUEUE_FILE = "data2sync-grocerylist.json";
    private static final String TASK_FILE = "localdata-task.json";
    private static final String TASK_QUEUE_FILE = "data2sync-task.json";
    private static final String ALIAS = "grenchek_local_login";
    private static final int ITERATIONS = 100000;
    private static final long MAX_AGE = 30L * 24 * 60 * 60 * 1000; // 30 days

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    private Uri folder() {
        for (UriPermission p : resolver().getPersistedUriPermissions()) {
            if (p.isWritePermission() && FOLDER.equalsIgnoreCase(DocumentsContract.getTreeDocumentId(p.getUri()))) return p.getUri();
        }
        return null;
    }

    @PluginMethod
    public void hasFolder(PluginCall call) {
        call.resolve(new JSObject().put("value", true));
    }

    @PluginMethod
    public void chooseFolder(PluginCall call) {
        startActivityForResult(call, new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), "folderPicked");
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("No folder was chosen.");
            return;
        }
        Uri uri = data.getData();
        if (!"com.android.externalstorage.documents".equals(uri.getAuthority())
                || !FOLDER.equalsIgnoreCase(DocumentsContract.getTreeDocumentId(uri))) {
            call.reject("Choose Internal storage > GDLC Apps > grenchek-app.");
            return;
        }
        resolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        call.resolve();
    }

    private Uri findFile(Uri tree) throws Exception {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String[] columns = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME };
        try (Cursor c = resolver().query(children, columns, null, null, null)) {
            while (c != null && c.moveToNext()) {
                if (FILE.equals(c.getString(1))) return DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0));
            }
        }
        return null;
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    private static byte[] hash(String password, byte[] salt) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, ITERATIONS, 256);
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
    }

    private static String b64(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    private static byte[] unb64(String text) {
        return Base64.decode(text, Base64.NO_WRAP);
    }

    @PluginMethod
    public void save(PluginCall call) {
        try {
            byte[] salt = new byte[16];
            new SecureRandom().nextBytes(salt);
            JSONObject record = new JSONObject()
                    .put("username", call.getString("username"))
                    .put("saved", System.currentTimeMillis())
                    .put("salt", b64(salt))
                    .put("hash", b64(hash(call.getString("password"), salt)));
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            byte[] sealed = cipher.doFinal(record.toString().getBytes(StandardCharsets.UTF_8));
            String out = new JSONObject().put("iv", b64(cipher.getIV())).put("data", b64(sealed)).toString();

            try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), FILE))) {
                stream.write(out.getBytes(StandardCharsets.UTF_8));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline login could not be saved.");
        }
    }

    @PluginMethod
    public void verify(PluginCall call) {
        SharedPreferences tries = getContext().getSharedPreferences("local_login", Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        boolean fresh = now - tries.getLong("since", 0) >= 15 * 60 * 1000;
        int fails = fresh ? 0 : tries.getInt("fails", 0);
        if (fails >= 5) {
            call.reject("Too many failed log-in attempts. Wait a few minutes and try again.");
            return;
        }
        try {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), FILE))) {
                byte[] buffer = new byte[4096];
                for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            }
            JSONObject box = new JSONObject(bytes.toString("UTF-8"));
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, unb64(box.getString("iv"))));
            JSONObject record = new JSONObject(new String(cipher.doFinal(unb64(box.getString("data"))), StandardCharsets.UTF_8));
            boolean passwordOk = MessageDigest.isEqual(hash(call.getString("password"), unb64(record.getString("salt"))), unb64(record.getString("hash")));
            if (passwordOk && record.getString("username").equalsIgnoreCase(call.getString("username"))) {
                tries.edit().clear().apply();
                // A negative age means the phone's clock was set back.
                long age = now - record.optLong("saved", 0);
                if (age < 0 || age > MAX_AGE) {
                    call.reject("Your offline login has expired. Log in once with internet.");
                    return;
                }
                call.resolve(new JSObject().put("username", record.getString("username")));
                return;
            }
            tries.edit().putInt("fails", fails + 1).putLong("since", fresh ? now : tries.getLong("since", now)).apply();
            call.reject("Incorrect username or password.");
        } catch (Exception e) {
            call.reject("No offline login is saved on this phone. Log in once with internet.");
        }
    }

    // Same private folder as local-login.json, so Android deletes both when the app is uninstalled.
    @PluginMethod
    public void saveGrocery(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), GROCERY_FILE))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline grocery list could not be saved.");
        }
    }

    @PluginMethod
    public void readGrocery(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), GROCERY_FILE))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline grocery list is saved on this phone.");
        }
    }

    @PluginMethod
    public void saveQueue(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), QUEUE_FILE))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline grocery changes could not be saved.");
        }
    }

    @PluginMethod
    public void readQueue(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), QUEUE_FILE))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline grocery changes is saved on this phone.");
        }
    }

    @PluginMethod
    public void saveTask(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), TASK_FILE))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline task list could not be saved.");
        }
    }

    @PluginMethod
    public void readTask(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), TASK_FILE))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline task list is saved on this phone.");
        }
    }

    @PluginMethod
    public void saveTaskQueue(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), TASK_QUEUE_FILE))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline task changes could not be saved.");
        }
    }

    @PluginMethod
    public void readTaskQueue(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), TASK_QUEUE_FILE))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline task changes is saved on this phone.");
        }
    }

    @PluginMethod
    public void saveRoutine(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), "localdata-taskroutine.json"))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline routine data could not be saved.");
        }
    }

    @PluginMethod
    public void readRoutine(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), "localdata-taskroutine.json"))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline routine data is saved on this phone.");
        }
    }

    @PluginMethod
    public void saveRoutineQueue(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), "data2sync-taskroutine.json"))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline routine data could not be saved.");
        }
    }

    @PluginMethod
    public void readRoutineQueue(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), "data2sync-taskroutine.json"))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline routine data is saved on this phone.");
        }
    }

    @PluginMethod
    public void saveNotes(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), "localdata-tasknotes.json"))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline notes could not be saved.");
        }
    }

    @PluginMethod
    public void readNotes(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), "localdata-tasknotes.json"))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline notes is saved on this phone.");
        }
    }

    @PluginMethod
    public void saveNotesQueue(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), "data2sync-tasknotes.json"))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline note changes could not be saved.");
        }
    }

    @PluginMethod
    public void readNotesQueue(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), "data2sync-tasknotes.json"))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline note changes is saved on this phone.");
        }
    }

    @PluginMethod
    public void saveCountdown(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), "localdata-countdown.json"))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline countdown data could not be saved.");
        }
    }

    @PluginMethod
    public void readCountdown(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), "localdata-countdown.json"))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline countdown data is saved on this phone.");
        }
    }

    @PluginMethod
    public void saveCountdownQueue(PluginCall call) {
        try (OutputStream stream = new FileOutputStream(new File(getContext().getNoBackupFilesDir(), "data2sync-countdown.json"))) {
            stream.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject("The offline countdown changes could not be saved.");
        }
    }

    @PluginMethod
    public void readCountdownQueue(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), "data2sync-countdown.json"))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            call.resolve(new JSObject().put("data", bytes.toString("UTF-8")));
        } catch (Exception e) {
            call.reject("No offline countdown changes is saved on this phone.");
        }
    }

    // When the saved offline login stops working, for the time shown in the sidebar.
    @PluginMethod
    public void offlineLogin(PluginCall call) {
        try (InputStream in = new FileInputStream(new File(getContext().getNoBackupFilesDir(), FILE))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
            JSONObject box = new JSONObject(bytes.toString("UTF-8"));
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, unb64(box.getString("iv"))));
            JSONObject record = new JSONObject(new String(cipher.doFinal(unb64(box.getString("data"))), StandardCharsets.UTF_8));
            long saved = record.optLong("saved", 0);
            // A saved time in the future means the phone's clock was set back.
            long until = saved > System.currentTimeMillis() ? 0 : saved + MAX_AGE;
            call.resolve(new JSObject().put("username", record.getString("username")).put("until", until));
        } catch (Exception e) {
            call.reject("No offline login is saved on this phone.");
        }
    }
}
