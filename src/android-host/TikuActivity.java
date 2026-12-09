package local.tiku.internal;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

@SuppressWarnings("deprecation")
public final class TikuActivity extends Activity {
    private static final String ORIGIN = "https://tiku-v1-internal.invalid";
    private static final String PAGE = ORIGIN + "/core.html";
    private static final String KEY = "tiku-android-test-only-environment-v1";
    private static final String INTERNAL_APP = "local.tiku.internal";
    private static final String LICENSE_CANDIDATE_APP = "local.tiku.internal.licensecandidate";
    private static final String CAPACITY_CANDIDATE_APP = "local.tiku.internal.capacitycandidate";
    private static final String CAPACITY_BACKUP = "local.tiku.internal.CAPACITY_BACKUP";
    private static final String UUID = "[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}";
    private static final int OPEN_JSON = 404;
    private static final int SAVE_JSON = 405;
    private static final int MAX_BYTES = 512 * 1024;
    private static final int MAX_PICKED_FILES = 10;

    private final Set<String> requestIds = new HashSet<>();
    private WebView view;
    private WebMessagePort port;
    private ValueCallback<Uri[]> picker;
    private boolean pickerAllowsMultiple;
    private PendingExport export;
    private boolean savingDocument;
    private int nextSaveRequest=SAVE_JSON, activeSaveRequest;
    private BackupUpload upload;
    private String uploadToken, uploadName;
    private static boolean capacityCachePrepared;
    private boolean capacityBackup;
    private byte[] core;
    private String digest;
    private String session;

    private boolean usesIndependentLicense() {
        return true;
    }

    static boolean supportsCapacityBackup(String app, boolean standardUpgrade) {
        return CAPACITY_CANDIDATE_APP.equals(app) || (INTERNAL_APP.equals(app) && standardUpgrade);
    }

    private Path backupCache() throws IOException {
        Path cache=Files.createDirectories(getCacheDir().toPath().resolve("capacity-backups"));
        if (!capacityCachePrepared) {
            try (java.nio.file.DirectoryStream<Path> old=Files.newDirectoryStream(cache,"tiku-backup-*.part")) {
                for (Path item : old) Files.deleteIfExists(item);
            }
            capacityCachePrepared=true;
        }
        return cache;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            core = readAsset("core.html");
            digest = hex(MessageDigest.getInstance("SHA-256").digest(core));
            if (!new String(readAsset("core.sha256"), StandardCharsets.UTF_8).trim().equals(digest))
                throw new IOException("core digest differs");
            Bundle features = getPackageManager().getApplicationInfo(getPackageName(),PackageManager.GET_META_DATA).metaData;
            capacityBackup = supportsCapacityBackup(getPackageName(),features != null && features.getBoolean(CAPACITY_BACKUP));
            if (capacityBackup) {
                try { backupCache(); }
                catch (IOException error) { android.util.Log.w("Tiku","Private backup staging cleanup failed"); }
            }
            view = new WebView(this);
            WebView.setWebContentsDebuggingEnabled(false);
            view.getSettings().setJavaScriptEnabled(true);
            view.getSettings().setDomStorageEnabled(true);
            view.getSettings().setAllowFileAccess(false);
            view.getSettings().setAllowContentAccess(true); // Only the system picker's selected document is handed to the page.
            view.getSettings().setSupportMultipleWindows(false);
            view.getSettings().setBlockNetworkLoads(true);
            view.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            view.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView web, WebResourceRequest request) {
                    return true;
                }
                @Override public WebResourceResponse shouldInterceptRequest(WebView web, WebResourceRequest request) {
                    if (request.isForMainFrame() && "GET".equals(request.getMethod()) && PAGE.equals(request.getUrl().toString()))
                        return new WebResourceResponse("text/html","utf-8", new ByteArrayInputStream(core));
                    return new WebResourceResponse("text/plain","utf-8",403,"Forbidden",
                            java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
                }
                @Override public void onPageFinished(WebView web, String url) {
                    if (PAGE.equals(url) && PAGE.equals(web.getUrl()) && port == null) {
                        try { connect(); }
                        catch (JSONException error) { showError("无法建立内部工作区连接。"); }
                    }
                }
                @Override public boolean onRenderProcessGone(WebView web, android.webkit.RenderProcessGoneDetail detail) {
                    closePort();
                    showError("页面进程已结束。请关闭应用后重新打开。");
                    web.destroy();
                    view = null;
                    return true;
                }
            });
            view.setWebChromeClient(new WebChromeClient() {
                @Override public boolean onShowFileChooser(WebView web, ValueCallback<Uri[]> callback, FileChooserParams params) {
                    if (!PAGE.equals(web.getUrl()) || picker != null || export != null || upload != null) {
                        callback.onReceiveValue(null);
                        return true;
                    }
                    picker = callback;
                    pickerAllowsMultiple = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    if (pickerAllowsMultiple) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try { startActivityForResult(intent, OPEN_JSON); }
                    catch (ActivityNotFoundException error) { picker = null; pickerAllowsMultiple = false; callback.onReceiveValue(null); }
                    return true;
                }
            });
            setContentView(view);
            view.loadUrl(PAGE);
            if (state != null && state.getBoolean("pendingDocumentOperation")) {
                android.widget.Toast.makeText(this,
                    "上次选择文件的操作已中断，请重新选择。",android.widget.Toast.LENGTH_LONG).show();
            }
        } catch (Exception error) {
            showError("内部版核心或 Android System WebView 无法启动。");
        }
    }

    private void showError(String text) {
        TextView error = new TextView(this);
        error.setPadding(30,40,30,40);
        error.setText(text);
        setContentView(error);
    }

    private void connect() throws JSONException {
        byte[] id = new byte[24];
        new SecureRandom().nextBytes(id);
        session = hex(id);
        WebMessagePort[] channel = view.createWebMessageChannel();
        port = channel[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort source, WebMessage message) {
                if (source == port && view != null && PAGE.equals(view.getUrl())) receive(message.getData());
            }
        });
        view.postWebMessage(new WebMessage("tiku-android-internal-port-v1",new WebMessagePort[]{channel[1]}),Uri.parse(ORIGIN));
        send(new JSONObject().put("hello",true).put("v",1).put("session",session).put("artifact",digest).put("origin",ORIGIN));
    }

    private void receive(String input) {
        String requestId = "";
        try {
            int inputByteLength = input == null ? 0 : input.getBytes(StandardCharsets.UTF_8).length;
            if (input == null || inputByteLength > 710 * 1024)
                throw new IllegalArgumentException("BAD_REQUEST");
            JSONObject frame = new JSONObject(input);
            requestId = frame.getString("requestId");
            JSONObject args = frame.getJSONObject("params");
            String method = frame.getString("method");
            if (frame.length() != 6 || frame.getInt("v") != 1 || !session.equals(frame.getString("session")) ||
                    !requestId.matches(UUID) || frame.getInt("length") < 2 || frame.getInt("length") > Math.min(700 * 1024, inputByteLength))
                throw new IllegalArgumentException("BAD_REQUEST");
            if (!method.equals("alive") && (requestIds.size() >= 4096 || !requestIds.add(requestId)))
                throw new IllegalArgumentException("REQUEST_REPLAY");
            switch (method) {
                case "alive": respond(requestId,new JSONObject().put("alive",true)); break;
                case "initialize-identity": respond(requestId,identity(true)); break;
                case "identity": respond(requestId,identity(false)); break;
                case "sign": respond(requestId,sign(args)); break;
                case "save-local-json": chooseExport(requestId,args); break;
                case "backup-start":
                case "backup-chunk":
                case "backup-finish":
                case "backup-abort":
                    if (!capacityBackup) reject(requestId,"METHOD_DENIED");
                    else receiveBackup(requestId,method,args);
                    break;
                default: reject(requestId,"METHOD_DENIED");
            }
        } catch (Exception error) {
            reject(requestId,usesIndependentLicense() && "IDENTITY_MISSING".equals(error.getMessage())
                    ? "IDENTITY_MISSING" : "ANDROID_INTERNAL_IO");
        }
    }

    private void send(JSONObject data) {
        if (port != null) port.postMessage(new WebMessage(data.toString()));
    }
    private void respond(String id, JSONObject data) throws JSONException {
        send(new JSONObject().put("requestId",id).put("ok",true).put("result",data));
    }
    private void reject(String id, String code) {
        try { send(new JSONObject().put("requestId",id).put("ok",false).put("code",code)); }
        catch (JSONException ignored) { closePort(); }
    }

    private KeyStore keyStore() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private JSONObject identity(boolean create) throws Exception {
        KeyStore store = keyStore();
        if (create && !store.containsAlias(KEY)) {
            KeyPairGenerator generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore");
            generator.initialize(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256).build());
            generator.generateKeyPair();
            store = keyStore();
        }
        if (!store.containsAlias(KEY)) throw new IllegalArgumentException("IDENTITY_MISSING");
        ECPublicKey key = (ECPublicKey)store.getCertificate(KEY).getPublicKey();
        byte[] raw = new byte[65];
        raw[0] = 4;
        copyCoordinate(key.getW().getAffineX().toByteArray(),raw,1);
        copyCoordinate(key.getW().getAffineY().toByteArray(),raw,33);
        return new JSONObject().put("raw",b64(raw)).put("sha256",hex(MessageDigest.getInstance("SHA-256").digest(raw)));
    }

    static boolean validProofBinding(boolean independent, String purpose, String binding) {
        if (!independent) return false;
        if ("REQUEST".equals(purpose)) return binding.matches("[a-f0-9]{64}");
        return "ACTIVATE".equals(purpose) && binding.matches("android-license-"+UUID);
    }

    private JSONObject sign(JSONObject args) throws Exception {
        byte[] challenge = Base64.decode(args.getString("challenge"),Base64.DEFAULT);
        String binding = args.getString("binding");
        String purpose = args.getString("purpose");
        if (args.length() != 4 || challenge.length != 32 || !digest.equals(args.getString("artifact")) ||
                !validProofBinding(usesIndependentLicense(),purpose,binding))
            throw new IllegalArgumentException("BAD_CHALLENGE");
        KeyStore.PrivateKeyEntry entry = (KeyStore.PrivateKeyEntry)keyStore().getEntry(KEY,null);
        if (entry == null) throw new IllegalArgumentException("IDENTITY_MISSING");
        Signature signer = Signature.getInstance("SHA256withECDSA");
        signer.initSign(entry.getPrivateKey());
        signer.update(("TIKU-ANDROID-V1-INTERNAL-"+purpose+"\n1\n"+binding+"\n"+digest+"\n").getBytes(StandardCharsets.UTF_8));
        signer.update(challenge);
        return new JSONObject().put("sig",b64(fixedSignature(signer.sign())));
    }

    private static void copyCoordinate(byte[] value, byte[] output, int offset) {
        int start = value.length == 33 && value[0] == 0 ? 1 : 0;
        int count = value.length - start;
        if (count < 1 || count > 32) throw new IllegalArgumentException("Invalid P-256 integer");
        System.arraycopy(value,start,output,offset+32-count,count);
    }

    static byte[] fixedSignature(byte[] der) {
        if (der.length < 8 || der[0] != 0x30 || (der[1] & 0xff) != der.length-2 || der[2] != 2)
            throw new IllegalArgumentException("Invalid DER signature");
        int split = 4 + (der[3] & 0xff);
        if (split + 2 >= der.length || der[split] != 2 || split + 2 + (der[split+1] & 0xff) != der.length)
            throw new IllegalArgumentException("Invalid DER integers");
        byte[] signature = new byte[64];
        copyCoordinate(Arrays.copyOfRange(der,4,split),signature,0);
        copyCoordinate(Arrays.copyOfRange(der,split+2,der.length),signature,32);
        return signature;
    }

    static boolean validExportName(boolean independent, String name) {
        return name.matches("learning-backup-[a-f0-9-]{36}\\.json")
                || (independent && name.matches("activation-request-"+UUID+"\\.json"));
    }

    private void chooseExport(String id, JSONObject args) throws Exception {
        String name = args.getString("name");
        byte[] bytes = Base64.decode(args.getString("content"),Base64.DEFAULT);
        if (args.length() != 2 || !validExportName(usesIndependentLicense(),name)
                || bytes.length < 1 || bytes.length > MAX_BYTES || picker != null || export != null || upload != null)
            throw new IllegalArgumentException("EXPORT_INPUT");
        new JSONObject(new String(bytes,StandardCharsets.UTF_8));
        launchExport(new PendingExport(id,name,bytes,null));
    }

    private void receiveBackup(String id, String method, JSONObject args) throws Exception {
        if ("backup-start".equals(method)) {
            String name=args.getString("name");
            if (args.length()!=3 || !name.matches("learning-backup-"+UUID+"\\.json") ||
                    picker!=null || export!=null || upload!=null)
                throw new IllegalArgumentException("EXPORT_INPUT");
            upload=new BackupUpload(backupCache(),args.getInt("length"),args.getString("sha256"));
            uploadToken=id;
            uploadName=name;
            respond(id,new JSONObject().put("token",uploadToken));
            return;
        }
        if (upload==null || !uploadToken.equals(args.getString("token")))
            throw new IllegalArgumentException("BACKUP_TOKEN");
        try {
            if ("backup-chunk".equals(method) && args.length()==3) {
                int next=upload.append(args.getInt("index"),args.getString("content"));
                respond(id,new JSONObject().put("next",next));
            } else if ("backup-finish".equals(method) && args.length()==1) {
                upload.finish();
                PendingExport pending=new PendingExport(id,uploadName,null,upload);
                upload=null;
                uploadName=uploadToken=null;
                launchExport(pending);
            } else if ("backup-abort".equals(method) && args.length()==1) {
                clearUpload();
                respond(id,new JSONObject().put("aborted",true));
            } else throw new IllegalArgumentException("EXPORT_INPUT");
        } catch (Exception error) {
            clearUpload();
            throw error;
        }
    }

    private void launchExport(PendingExport item) {
        export = item;
        activeSaveRequest=nextSaveRequest++;
        if (nextSaveRequest>65535) nextSaveRequest=SAVE_JSON;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE,item.name);
        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try { startActivityForResult(intent,activeSaveRequest); }
        catch (RuntimeException error) {
            export = null;
            discardBackup(item.staged);
            reject(item.id,"SAVE_UNAVAILABLE");
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code,result,data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (code == OPEN_JSON && picker != null) {
            ValueCallback<Uri[]> callback = picker;
            picker = null;
            boolean multiple = pickerAllowsMultiple;
            pickerAllowsMultiple = false;
            ClipData selected = result == RESULT_OK && data != null ? data.getClipData() : null;
            if (selected == null || !multiple || selected.getItemCount() == 0) {
                callback.onReceiveValue(uri == null ? null : new Uri[]{uri});
                return;
            }
            // Pass one extra item so the import screen can reject an oversized selection.
            Uri[] files = new Uri[Math.min(selected.getItemCount(), MAX_PICKED_FILES + 1)];
            for (int index = 0; index < files.length; index++) {
                Uri item = selected.getItemAt(index).getUri();
                if (item == null || !"content".equals(item.getScheme())) {
                    callback.onReceiveValue(null);
                    return;
                }
                files[index] = item;
            }
            callback.onReceiveValue(files);
        } else if (code == activeSaveRequest && export != null && !savingDocument) {
            PendingExport item = export;
            if (uri == null) {
                discardBackup(item.staged);
                finishDocument(item,"DOWNLOAD_CANCELLED");
            } else if (item.staged==null) {
                finishDocument(item,writeDocument(item,uri));
            } else {
                final Uri destination=uri;
                savingDocument=true;
                new Thread(()->{
                    String failure=writeDocument(item,destination);
                    discardBackup(item.staged);
                    runOnUiThread(()->finishDocument(item,failure));
                },"TikuBackupWriter").start();
            }
        }
    }

    private String writeDocument(PendingExport item, Uri destination) {
        try (OutputStream output = getContentResolver().openOutputStream(destination,"w")) {
            if (output == null) throw new IOException("save descriptor unavailable");
            if (item.staged!=null) item.staged.copyTo(output);
            else output.write(item.bytes);
            output.flush();
            return null;
        } catch (Exception error) {
            return item.staged==null || discardIncompleteDocument(destination) ? "SAVE_FAILED" : "SAVE_PARTIAL";
        }
    }

    private void finishDocument(PendingExport item, String failure) {
        if (export!=item) return;
        export=null;
        savingDocument=false;
        if(failure!=null) {reject(item.id,failure);return;}
        try { respond(item.id,new JSONObject().put("name",item.name)); }
        catch (JSONException error) { reject(item.id,"SAVE_RESULT_UNKNOWN"); }
    }

    private byte[] readAsset(String name) throws IOException {
        try (InputStream in = getAssets().open(name); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] part = new byte[8192];
            int size;
            while ((size = in.read(part)) != -1) out.write(part,0,size);
            return out.toByteArray();
        }
    }

    private static String b64(byte[] bytes) { return Base64.encodeToString(bytes,Base64.NO_WRAP); }
    private static String hex(byte[] bytes) {
        StringBuilder text = new StringBuilder(bytes.length*2);
        for (byte b : bytes) text.append(String.format(Locale.ROOT,"%02x",b & 0xff));
        return text.toString();
    }

    private boolean discardIncompleteDocument(Uri uri) {
        try { return DocumentsContract.isDocumentUri(this,uri) && DocumentsContract.deleteDocument(getContentResolver(),uri); }
        catch (Exception error) { return false; }
    }

    private void discardBackup(BackupUpload item) {
        if (item==null) return;
        try { item.close(); }
        catch (IOException error) { android.util.Log.w("Tiku","Private backup staging cleanup failed"); }
    }

    private void clearUpload() {
        discardBackup(upload);
        upload=null;
        uploadName=uploadToken=null;
    }

    private void closePort() {
        if (port != null) { port.close(); port = null; }
        clearUpload();
        if (export!=null && !savingDocument) discardBackup(export.staged);
        export=null;
        savingDocument=false;
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putBoolean("pendingDocumentOperation",picker != null || export != null || upload != null);
        super.onSaveInstanceState(state);
    }

    @Override protected void onPause() { if (view != null) view.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); if (view != null) view.onResume(); }
    @Override protected void onDestroy() {
        if (picker != null) { picker.onReceiveValue(null); picker = null; }
        closePort();
        if (view != null) view.destroy();
        super.onDestroy();
    }

    private static final class PendingExport {
        final String id, name;
        final byte[] bytes;
        final BackupUpload staged;
        PendingExport(String id, String name, byte[] bytes, BackupUpload staged) {
            this.id=id; this.name=name; this.bytes=bytes; this.staged=staged;
        }
    }
}
