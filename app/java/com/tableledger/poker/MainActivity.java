package com.tableledger.poker;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String START_PAGE = "file:///android_asset/index.html";
    private static final int BACKGROUND = Color.rgb(17, 30, 27);
    private static final int PICK_CHIP_PHOTO = 1;
    private WebView web;
    private int photoRequest;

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

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent result) {
        super.onActivityResult(requestCode, resultCode, result);
        if (requestCode != PICK_CHIP_PHOTO || resultCode != RESULT_OK) return;
        final int request = photoRequest;
        final Uri uri = result == null ? null : result.getData();
        if (uri == null) {
            deliverPhoto(request, null);
            return;
        }
        new Thread(() -> {
            String source = null;
            try {
                source = decodePhoto(uri);
            } catch (IOException | RuntimeException ignored) {
                // A provider may revoke access or return an unreadable image.
            }
            final String image = source;
            runOnUiThread(() -> deliverPhoto(request, image));
        }, "chip-photo-decoder").start();
    }

    private void deliverPhoto(int request, String source) {
        if (isDestroyed()) return;
        String value = source == null ? "null" : JSONObject.quote(source);
        web.evaluateJavascript("if (typeof receiveChipPhoto === 'function') "
                + "receiveChipPhoto(" + request + "," + value + ")", null);
    }

    private String decodePhoto(Uri uri) throws IOException {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (InputStream input = getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(input, null, options);
        }
        int edge = Math.max(options.outWidth, options.outHeight);
        if (edge <= 0) return null;
        options.inSampleSize = 1;
        while (edge / options.inSampleSize > 1600) options.inSampleSize *= 2;
        options.inJustDecodeBounds = false;
        Bitmap bitmap;
        try (InputStream input = getContentResolver().openInputStream(uri)) {
            bitmap = BitmapFactory.decodeStream(input, null, options);
        }
        if (bitmap == null) return null;

        int orientation = ExifInterface.ORIENTATION_NORMAL;
        try (InputStream input = getContentResolver().openInputStream(uri)) {
            if (input != null) {
                orientation = new ExifInterface(input).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            }
        } catch (IOException ignored) {
            // A decodable image can have no EXIF metadata.
        }
        Matrix matrix = new Matrix();
        switch (orientation) {
            case 2: matrix.setScale(-1, 1); break;
            case 3: matrix.setRotate(180); break;
            case 4: matrix.setScale(1, -1); break;
            case 5: matrix.setRotate(90); matrix.postScale(-1, 1); break;
            case 6: matrix.setRotate(90); break;
            case 7: matrix.setRotate(-90); matrix.postScale(-1, 1); break;
            case 8: matrix.setRotate(-90); break;
            default: break;
        }
        if (!matrix.isIdentity()) {
            Bitmap rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.getWidth(),
                    bitmap.getHeight(), matrix, true);
            if (rotated != bitmap) bitmap.recycle();
            bitmap = rotated;
        }
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        boolean encoded = bitmap.compress(Bitmap.CompressFormat.JPEG, 92, output);
        if (encoded && output.size() > 320000) {
            output.reset();
            Bitmap smaller = Bitmap.createScaledBitmap(bitmap, Math.max(1, bitmap.getWidth() * 3 / 4),
                    Math.max(1, bitmap.getHeight() * 3 / 4), true);
            encoded = smaller.compress(Bitmap.CompressFormat.JPEG, 80, output);
            if (smaller != bitmap) smaller.recycle();
        }
        bitmap.recycle();
        return encoded && output.size() <= 450000 ? "data:image/jpeg;base64,"
                + Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP) : null;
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

        @JavascriptInterface
        public void pickChipPhoto(int request) {
            runOnUiThread(() -> {
                photoRequest = request;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/*");
                try {
                    startActivityForResult(pick, PICK_CHIP_PHOTO);
                } catch (ActivityNotFoundException ignored) {
                    deliverPhoto(request, null);
                }
            });
        }
    }
}
