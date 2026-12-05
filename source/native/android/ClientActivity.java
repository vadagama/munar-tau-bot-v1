package com.wails.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;

/** Доставляет результат системного браузера в WebView именно этого приложения. */
public final class ClientActivity extends MainActivity {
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
