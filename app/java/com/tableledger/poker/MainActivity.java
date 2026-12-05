package com.tableledger.poker;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public final class MainActivity extends Activity {
    private static final String START_PAGE = "file:///android_asset/index.html";
    private static final int BACKGROUND = Color.rgb(17, 30, 27);
    private WebView web;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(BACKGROUND);
        getWindow().setNavigationBarColor(BACKGROUND);

        web = new WebView(this);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setBackgroundColor(BACKGROUND);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return true;
            }
        });
        web.addJavascriptInterface(new LocalData(), "TableLedgerAndroid");
        setContentView(web);
        web.loadUrl(START_PAGE);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
            "typeof handleBack === 'function' && handleBack()",
            handled -> {
                if ("false".equals(handled) || "null".equals(handled)) {
                    finish();
                }
            }
        );
    }

    public final class LocalData {
        private final SharedPreferences preferences = getSharedPreferences("ledger", MODE_PRIVATE);

        @JavascriptInterface
        public String load() {
            return preferences.getString("games", "");
        }

        @JavascriptInterface
        public boolean save(String state) {
            return preferences.edit().putString("games", state).commit();
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> {
                ClipboardManager clipboard = getSystemService(ClipboardManager.class);
                clipboard.setPrimaryClip(ClipData.newPlainText(getString(android.R.string.copy), text));
            });
        }
    }
}
