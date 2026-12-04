package com.azat.izleme;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/* İzleme Listem kabuğu. (2026-12-04) İki ayrı uygulama aynı kabuktan derlenir (bkz. build.gradle productFlavors):
     İzleme Listem   → index.html  (liste)
     İzleme Yönetici → admin.html  (yönetici paneli)
   Kayıt alanları ayrı: ayarlar ve liste eşitleme koduyla taşınır. Yönetici'deki "İzleme Listem'e bağla", İzleme Listem'i
   izlemelistem://bagla?kod=… ile açar; kabuk kodu sayfaya #bagla=… olarak verir (bkz. index.html baglaHash).
   Sayfalar APK'ya gömülüdür (bkz. ver()); TMDB, afişler ve telefonlar arası eşitleme (Firebase) internetten gelir. */
public class Ana extends Activity {
    private static final String EV = "azataslan065-png.github.io", YOL = BuildConfig.YOL;
    private static final String ZEMIN = "#0F0D16";
    private static final int DOSYA = 41;
    private WebView w;
    private ValueCallback<Uri[]> dosyaGeri;

    private String adres(Intent i) {
        String u = "https://" + EV + YOL + BuildConfig.SAYFA;
        Uri d = i == null ? null : i.getData();
        if (d != null && "bagla".equals(d.getHost())) {
            String k = d.getQueryParameter("kod");
            if (k != null && k.matches("[0-9A-Za-z-]{12,14}")) u += "#bagla=" + k;
        }
        return u;
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i); setIntent(i);
        if (w != null && i.getData() != null) w.loadUrl(adres(i));
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (Build.VERSION.SDK_INT >= 28) getWindow().getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        w = new WebView(this);
        w.setBackgroundColor(Color.parseColor(ZEMIN));
        setContentView(w);
        WebSettings s = w.getSettings();
        Yakinlastirma.kur(w);   // iki parmakla yakınlaştırma kapalı (bkz. Yakinlastirma)
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // liste ve ayarlar localStorage'da
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);   // fragman (YouTube) oynatma
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUserAgentString(s.getUserAgentString() + " IzlemeApp/" + BuildConfig.VERSION_CODE + " (" + BuildConfig.FLAVOR + ")");
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        Indirme.kur(w, this);   // yönetici panelindeki "Yedek indir (JSON)" (bkz. Indirme)
        if (Build.VERSION.SDK_INT >= 26) w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        w.setWebViewClient(new WebViewClient() {
            @Override public void onPageCommitVisible(WebView v, String u) { super.onPageCommitVisible(v, u); Yakinlastirma.engelle(v); }
            @Override public void onPageFinished(WebView v, String u) { super.onPageFinished(v, u); Yakinlastirma.engelle(v); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;
                Uri u = r.getUrl(); String p = u.getPath();
                if (EV.equals(u.getHost()) && p != null && p.startsWith(YOL)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return ver(r); }
        });
        // dosya seçimi: kapak / bant fotoğrafı ya da JSON (<input type=file>)
        w.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> g, FileChooserParams p) {
                if (dosyaGeri != null) dosyaGeri.onReceiveValue(null);
                dosyaGeri = g;
                // (2026-12-04) Seçici sayfanın istediği türü açar: fotoğraf (kapak/bant) ya da JSON (film ekleme / içe aktarma).
                // Önceden hep image/* açılıyordu; JSON dosyası seçilemiyordu. Birçok dosya yöneticisi .json'u tanımadığı için tüm dosyalar gösterilir.
                boolean json = false;
                for (String t : p.getAcceptTypes()) if (t != null && (t.contains("json") || t.contains(".json"))) json = true;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(json ? "*/*" : "image/*");
                try { startActivityForResult(Intent.createChooser(i, json ? "JSON dosyası seç" : "Fotoğraf seç"), DOSYA); }
                catch (ActivityNotFoundException e) { dosyaGeri = null; return false; }
                return true;
            }
        });
        w.loadUrl(adres(getIntent()));
        Magaza.denetle(this);   // güncelleme varsa Uygulama Merkezi'ne yönlendirir (bkz. Magaza)
    }

    @Override protected void onActivityResult(int kod, int sonuc, Intent veri) {
        super.onActivityResult(kod, sonuc, veri);
        if (kod != DOSYA || dosyaGeri == null) return;
        Uri[] r = null;
        if (sonuc == RESULT_OK && veri != null && veri.getData() != null) r = new Uri[]{ veri.getData() };
        dosyaGeri.onReceiveValue(r);
        dosyaGeri = null;
    }

    /* Sayfaların kendisi ve simgeler APK içinden verilir; TMDB, afişler ve Firebase ağdan gelir. */
    private WebResourceResponse ver(WebResourceRequest r) {
        try {
            Uri u = r.getUrl();
            if (!"GET".equalsIgnoreCase(r.getMethod()) || !EV.equals(u.getHost())) return null;
            String p = u.getPath();
            if (p == null || !p.startsWith(YOL)) return null;
            String ad = p.substring(YOL.length());
            if (ad.isEmpty()) ad = BuildConfig.SAYFA;
            if (ad.contains("..") || ad.startsWith("/")) return null;
            // uygulamada service worker yok: sayfalar her zaman APK içinden gelsin (sw.js ağdan yüklenip araya girmesin)
            if (ad.equals("sw.js")) return new WebResourceResponse("text/javascript", "utf-8", 404, "Yok", new HashMap<String, String>(), new java.io.ByteArrayInputStream(new byte[0]));
            String tur = ad.endsWith(".html") ? "text/html"
                       : ad.endsWith(".js") ? "text/javascript"
                       : ad.endsWith(".png") ? "image/png"
                       : ad.endsWith(".svg") ? "image/svg+xml"
                       : ad.endsWith(".webmanifest") ? "application/manifest+json" : null;
            if (tur == null) return null;
            InputStream in = getAssets().open(ad);
            Map<String, String> hd = new HashMap<>();
            hd.put("Cache-Control", "no-store");
            return new WebResourceResponse(tur, tur.startsWith("image/png") ? null : "utf-8", 200, "OK", hd, in);
        } catch (Exception e) { return null; }
    }

    @Override public void onBackPressed() {
        if (w.canGoBack()) w.goBack(); else finish();
    }

    @Override protected void onPause() { super.onPause(); w.onPause(); }
    @Override protected void onResume() { super.onResume(); w.onResume(); Magaza.denetle(this); }
    @Override protected void onDestroy() { if (w != null) w.destroy(); super.onDestroy(); }
}
