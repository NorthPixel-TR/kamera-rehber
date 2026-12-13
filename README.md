# Kamera Rehber 📷🌍

Telefonun kamerasını bir yere tut, yapay zekâ (Google Gemini) orası hakkında bilgi versin.

**Web:** https://northpixel-tr.github.io/kamera-rehber/

**Android (APK):** https://github.com/NorthPixel-TR/kamera-rehber/releases/latest/download/kamera-rehber.apk
İndir → aç → "Bilinmeyen kaynaklardan yüklemeye izin ver" → Yükle. İlk açılışta kamera, mikrofon ve konum iznini Android sorar.

## Özellikler
- **Kamera:** Arka kamerayla gördüğün yeri, binayı, bitkiyi, ürünü ya da yazıyı tanır.
- **Otomatik tarama:** Kamerayı sabit tutunca kendiliğinden bakar. İstersen ortadaki pembe butona basarak elle de taratabilirsin.
- **Konum + pusula:** GPS, adres (OpenStreetMap) ve kameranın baktığı yön de gönderilir, böylece tanıma daha isabetli olur.
- **Mikrofon:** "Sor" butonuna basıp sesli soru sorabilirsin.
- **Sesli okuma:** Cevaplar seçilen dilde sesli okunur.
- **8 dil:** Türkçe, English, Deutsch, Français, Español, العربية, Русский, 中文
- **Google araması ile doğrulama** (isteğe bağlı)
- Ana ekrana eklenebilir (PWA).

## Kullanım
1. Uygulamayı aç → **Başla** → kamera, konum ve mikrofon izinlerine **İzin ver**
2. Kamerayı bir yere tut. Hepsi bu! Kullanıcıların anahtar girmesine gerek yok, **ortak API** kullanılır.
3. Varsayılan model `gemini-3.8-flash`. Çalışmazsa Ayarlar'da **Modelleri getir**'e basıp listeden bir Flash modeli seç.

İsteyen Ayarlar'a **kendi** Gemini anahtarını girebilir. O zaman istekler doğrudan Google'a gider ve anahtar sadece o telefonda saklanır.

## Ortak API (Cloudflare Worker)
`worker/worker.js` → `https://kamera-rehber-api.kadraj-kopru.workers.dev`

- Gemini anahtarı Worker'da **`GEMINI_KEY`** adlı gizli değişkende (secret) durur. Depoda ve uygulamada yoktur.
- Sadece `northpixel-tr.github.io` adresinden gelen istekleri kabul eder.
- Sadece **Flash** modellerine izin verir.
- Kişi başı dakikada en fazla ~8 istek.
- Herkes aynı ücretsiz Gemini kotasını paylaşır. Kota dolarsa uygulama "limit doldu" der.

**Anahtarı eklemek/değiştirmek:** Cloudflare → Workers & Pages → `kamera-rehber-api` → Settings → Variables and Secrets → Add → Type: *Secret*, Name: `GEMINI_KEY`, Value: anahtar → Deploy.

## GitHub Pages'i açma
Settings → Pages → *Source: Deploy from a branch* → Branch: `main`, klasör: `/ (root)` → Save.
Birkaç dakika sonra uygulama yukarıdaki adreste açılır.

## Gizlilik
- Kamera karesi, konum ve soru, cevap üretmek için **Google Gemini API**'ye gönderilir. Ücretsiz katmanda Google bu verileri ürünlerini geliştirmek için kullanabilir.
- Adresi bulmak için konum **OpenStreetMap Nominatim**'e gönderilir.
- Ücretsiz katmanın dakika ve gün başına istek sınırı vardır. Sınır dolarsa uygulama biraz bekler.

## Dosyalar
| Dosya | Görevi |
|---|---|
| `index.html` | Sayfa yapısı |
| `style.css` | Görünüm |
| `app.js` | Kamera, konum, pusula, mikrofon, Gemini, otomatik tarama |
| `i18n.js` | Dil metinleri (yeni dil eklemek için buraya bir blok ekle) |
| `sw.js`, `manifest.json`, `icons/` | Ana ekrana ekleme (PWA) |
| `android/` | Android uygulaması (web sayfasını açan, izinleri isteyen kabuk) |
| `.github/workflows/android.yml` | APK'yı GitHub'da derleyip Releases'e koyar |
| `worker/worker.js` | Ortak API (Cloudflare Worker) |

## Ücretsiz kota
Gemini ücretsiz katmanında **her modelin günlük ayrı bir kotası** var (ör. `gemini-3.8-flash` için günde 20 istek).
Kota dolunca uygulama ve ortak API sıradaki Flash modeline (3.7 → 3.6 → 3.5 → …) kendiliğinden geçer.
Otomatik tarama kotayı hızlı bitirdiği için varsayılan olarak kapalıdır.

## Sürümler
- **0.3** — Takılan modelde 12 sn sonra sıradakine geçme, hızlı Lite modeller yedekte öne alındı, "Bakıyorum"da sonsuza kadar kalma düzeltildi
- **0.2** — Android APK, sesli soru WAV kaydı, model kotası dolunca otomatik model değiştirme, otomatik tarama varsayılan kapalı
- **0.1** — Sürüm etiketi, önbellek düzeltmesi, kamera izni yardım ekranı
