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
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || uri == null) return;
        boolean systemCallback = getPackageName().equals(uri.getScheme())
                && "auth".equals(uri.getEncodedAuthority()) && "/callback".equals(uri.getEncodedPath());
        boolean residentAppLink = "kz.munartau.resident".equals(getPackageName())
                && "https".equals(uri.getScheme())
                && "android-return.osi-admin.pages.dev".equals(uri.getEncodedAuthority())
                && "/resident".equals(uri.getEncodedPath());
        if (!systemCallback && !residentAppLink) return;
        intent.setData(null);
        Uri.Builder target = Uri.parse("https://wails.localhost/").buildUpon();
        String code = uri.getQueryParameter("code");
        if (uri.getQueryParameter("error") != null || code == null || !code.matches("[A-Za-z0-9_-]{1,256}"))
            target.appendQueryParameter("error", "access_denied");
        else target.appendQueryParameter("code", code);
        WebView view = findViewById(R.id.webview);
        view.loadUrl(target.build().toString());
    }
}
