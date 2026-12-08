package com.stockroom.shop;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final int SAVE_RECEIPT = 10;
    private static final String ORIGIN = "https://" + WebViewAssetLoader.DEFAULT_DOMAIN;
    private WebView webView;
    private LocalStore store;
    private String pendingReceipt;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        store = new LocalStore(this);
        pendingReceipt = state == null ? null : state.getString("pendingReceipt");
        FrameLayout shell = new FrameLayout(this);
        shell.setBackgroundColor(Color.rgb(247, 248, 252));
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (Build.VERSION.SDK_INT >= 35) {
            shell.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return insets;
            });
        }
        webView = new WebView(this);
        shell.addView(webView);
        setContentView(shell);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/app/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.addJavascriptInterface(new ShopBridge(), "ShopAndroid");
        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                return !("https".equals(url.getScheme())
                        && WebViewAssetLoader.DEFAULT_DOMAIN.equals(url.getHost())
                        && url.getPath() != null && url.getPath().startsWith("/app/"));
            }
        });
        webView.loadUrl(ORIGIN + "/app/index.html");
    }

    @Override
    protected void onResume() {
        super.onResume();
        SyncWorker.schedule(this);
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString("pendingReceipt", pendingReceipt);
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != SAVE_RECEIPT) return;
        String receipt = pendingReceipt;
        pendingReceipt = null;
        if (result != RESULT_OK || data == null || data.getData() == null || receipt == null) return;
        try (OutputStream output = getContentResolver().openOutputStream(data.getData())) {
            if (output == null) throw new IOException("Receipt file unavailable");
            output.write(receipt.getBytes(StandardCharsets.UTF_8));
        } catch (IOException error) {
            Toast.makeText(this, "Could not save the receipt.", Toast.LENGTH_SHORT).show();
        }
    }

    private final class ShopBridge {
        @JavascriptInterface public String apiBase() { return BuildConfig.SHOP_SERVER_URL; }
        @JavascriptInterface public String get(String key) { return store.get(key); }
        @JavascriptInterface public void put(String key, String value) { store.put(key, value); }

        @JavascriptInterface
        public String list(String account) {
            try {
                return store.list(account).toString();
            } catch (JSONException error) {
                throw new IllegalStateException(error);
            }
        }

        @JavascriptInterface
        public void enqueue(String entry) {
            try {
                store.enqueue(new JSONObject(entry));
            } catch (JSONException error) {
                throw new IllegalArgumentException(error);
            }
            SyncWorker.schedule(MainActivity.this);
        }

        @JavascriptInterface
        public void finish(String account, String response) {
            try {
                store.finish(account, new JSONObject(response));
            } catch (JSONException error) {
                throw new IllegalArgumentException(error);
            }
        }

        @JavascriptInterface
        public void downloadReceipt(String name, String html) {
            runOnUiThread(() -> {
                pendingReceipt = html;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("text/html");
                intent.putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(intent, SAVE_RECEIPT);
            });
        }

        @JavascriptInterface
        public void printReceipt(String html) {
            runOnUiThread(() -> {
                WebView printable = new WebView(MainActivity.this);
                printable.setWebViewClient(new WebViewClient() {
                    @Override public void onPageFinished(WebView view, String url) {
                        PrintManager manager = getSystemService(PrintManager.class);
                        manager.print("Stockroom receipt", view.createPrintDocumentAdapter("Stockroom receipt"),
                                new PrintAttributes.Builder().build());
                    }
                });
                printable.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
            });
        }

        @JavascriptInterface
        public void whatsApp(String text) {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/?text=" + Uri.encode(text)));
                try {
                    startActivity(intent);
                } catch (ActivityNotFoundException error) {
                    Intent share = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(share, "Share receipt"));
                }
            });
        }
    }
}
