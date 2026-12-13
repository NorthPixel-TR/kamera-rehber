package io.github.northpixeltr.kamerarehber;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Kamera Rehber web uygulamasını tam ekran gösterir.
 * Açılışta kamera, mikrofon ve konum iznini Android'in kendi penceresiyle ister
 * ve sayfanın bu izin isteklerini onaylar.
 */
public class MainActivity extends Activity {
    private static final String HOST = "northpixel-tr.github.io";
    private static final String URL = "https://" + HOST + "/kamera-rehber/?app=android";
    private static final int REQ_START = 1, REQ_PAGE = 2;
    private static final String[] PERMS = {
            Manifest.permission.CAMERA,
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
    };

    private WebView web;
    private PermissionRequest pendingMedia;
    private GeolocationPermissions.Callback pendingGeo;
    private String pendingGeoOrigin;
    private TextToSpeech tts;
    private boolean ttsReady;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.parseColor("#0a2540"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0a2540"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);   // her açılışta en yeni sürüm
        s.setUserAgentString(s.getUserAgentString() + " KameraRehberApp/0.2");

        tts = new TextToSpeech(this, status -> ttsReady = status == TextToSpeech.SUCCESS);
        web.addJavascriptInterface(new Bridge(), "AndroidApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (HOST.equals(u.getHost())) return false;
                // dış linkler (ör. anahtar alma sayfası) normal tarayıcıda açılsın
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) showOffline();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest req) {
                runOnUiThread(() -> {
                    if (hasAll(neededFor(req.getResources()))) grantMedia(req);
                    else {
                        pendingMedia = req;
                        ask(neededFor(req.getResources()), REQ_PAGE);
                    }
                });
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION)) {
                    cb.invoke(origin, true, false);
                } else {
                    pendingGeo = cb;
                    pendingGeoOrigin = origin;
                    ask(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_PAGE);
                }
            }
        });

        if (saved != null) web.restoreState(saved);
        else web.loadUrl(URL);

        // Açılışta tüm izinleri sor
        if (!hasAll(PERMS)) ask(PERMS, REQ_START);
    }

    // ---------- izinler ----------
    private boolean has(String p) {
        return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasAll(String[] ps) {
        for (String p : ps) if (!has(p)) return false;
        return true;
    }

    private void ask(String[] ps, int code) {
        List<String> missing = new ArrayList<>();
        for (String p : ps) if (!has(p)) missing.add(p);
        if (!missing.isEmpty()) requestPermissions(missing.toArray(new String[0]), code);
    }

    private String[] neededFor(String[] resources) {
        List<String> out = new ArrayList<>();
        for (String r : resources) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) out.add(Manifest.permission.CAMERA);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) out.add(Manifest.permission.RECORD_AUDIO);
        }
        return out.toArray(new String[0]);
    }

    private void grantMedia(PermissionRequest req) {
        List<String> ok = new ArrayList<>();
        for (String r : req.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && has(Manifest.permission.CAMERA)) ok.add(r);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && has(Manifest.permission.RECORD_AUDIO)) ok.add(r);
        }
        if (ok.isEmpty()) req.deny();
        else req.grant(ok.toArray(new String[0]));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (pendingMedia != null) { grantMedia(pendingMedia); pendingMedia = null; }
        if (pendingGeo != null) {
            boolean loc = has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION);
            pendingGeo.invoke(pendingGeoOrigin, loc, false);
            pendingGeo = null;
        }
        // Kamera reddedildi ve Android artık sormuyorsa: ayarlara yönlendir
        if (!has(Manifest.permission.CAMERA) && !shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) {
            new AlertDialog.Builder(this)
                    .setTitle("Kamera izni / Camera permission")
                    .setMessage("Kamera izni kapalı. Ayarlar → İzinler → Kamera → İzin ver.\n\nCamera permission is off. Settings → Permissions → Camera → Allow.")
                    .setPositiveButton("Ayarlar / Settings", (d, w) -> {
                        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null));
                        startActivity(i);
                    })
                    .setNegativeButton("Kapat / Close", null)
                    .show();
        } else if (code == REQ_START && has(Manifest.permission.CAMERA)) {
            // izin yeni verildiyse sayfa kamerayı tekrar denesin
            web.evaluateJavascript("window.__appPermsChanged && window.__appPermsChanged()", null);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.__appPermsChanged && window.__appPermsChanged()", null);
    }

    // ---------- diğer ----------
    private void showOffline() {
        String html = "<html><body style='margin:0;background:#0a2540;color:#fff;font-family:sans-serif;display:grid;place-items:center;height:100vh;text-align:center'>"
                + "<div><h2>İnternet bağlantısı yok</h2><p>No internet connection</p>"
                + "<button style='font-size:18px;padding:14px 28px;border:0;border-radius:14px;background:#ff5c8a;color:#fff' "
                + "onclick=\"location.href='" + URL + "'\">Tekrar dene / Retry</button></div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        web.destroy();
        super.onDestroy();
    }

    /** Sayfanın kullandığı yerel köprü: sesli okuma ve sürüm. */
    private class Bridge {
        @JavascriptInterface
        public boolean speak(String text, String lang) {
            if (!ttsReady) return false;
            Locale loc = Locale.forLanguageTag(lang);
            if (tts.isLanguageAvailable(loc) >= TextToSpeech.LANG_AVAILABLE) tts.setLanguage(loc);
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "kr");
            return true;
        }

        @JavascriptInterface
        public void stop() {
            if (tts != null) tts.stop();
        }

        @JavascriptInterface
        public String version() {
            return "0.2";
        }
    }
}
