package com.wails.app;

import android.content.Intent;
import android.content.ClipData;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.IOException;

/** Доставляет результат системного браузера в WebView именно этого приложения. */
public final class ClientActivity extends MainActivity {
    private static final int WEB_PHOTO_PERMISSION = 7301;
    private static final int WEB_PHOTO_CAPTURE = 7302;
    private ValueCallback<Uri[]> webPhoto;
    private File captureFile;
    private Uri captureUri;

    public void captureReportPhoto(ValueCallback<Uri[]> callback) {
        finishWebPhoto(false);
        webPhoto = callback;
        if (checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            openWebCamera();
        } else {
            requestPermissions(new String[]{android.Manifest.permission.CAMERA}, WEB_PHOTO_PERMISSION);
        }
    }

    private void openWebCamera() {
        try {
            File directory = new File(getCacheDir(), "captures");
            if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Camera cache unavailable");
            captureFile = File.createTempFile("report-", ".jpg", directory);
            captureUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", captureFile);
            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            camera.putExtra(MediaStore.EXTRA_OUTPUT, captureUri);
            camera.setClipData(ClipData.newRawUri("Фото отчёта", captureUri));
            camera.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            startActivityForResult(camera, WEB_PHOTO_CAPTURE);
        } catch (IOException | RuntimeException error) {
            finishWebPhoto(false);
        }
    }

    private void finishWebPhoto(boolean complete) {
        Uri result = complete && captureFile != null && captureFile.length() > 0 ? captureUri : null;
        if (result == null && captureFile != null) captureFile.delete();
        ValueCallback<Uri[]> callback = webPhoto;
        webPhoto = null;
        captureFile = null;
        captureUri = null;
        if (callback != null) callback.onReceiveValue(result == null ? null : new Uri[]{result});
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != WEB_PHOTO_PERMISSION || webPhoto == null) return;
        if (results.length != 0 && results[0] == PackageManager.PERMISSION_GRANTED) openWebCamera();
        else finishWebPhoto(false);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == WEB_PHOTO_CAPTURE) finishWebPhoto(result == RESULT_OK);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        receiveCallback(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        receiveCallback(intent);
    }

    private void receiveCallback(Intent intent) {
        Uri uri = intent.getData();
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || uri == null ||
                !getPackageName().equals(uri.getScheme()) ||
                !"auth".equals(uri.getAuthority()) || !"/callback".equals(uri.getPath())) return;
        intent.setData(null);
        Uri.Builder target = Uri.parse("https://wails.localhost/").buildUpon();
        String code = uri.getQueryParameter("code");
        if (code == null || code.isEmpty()) target.appendQueryParameter("error", "access_denied");
        else target.appendQueryParameter("code", code);
        WebView view = findViewById(R.id.webview);
        view.loadUrl(target.build().toString());
    }
}
