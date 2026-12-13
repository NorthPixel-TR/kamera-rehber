# Kamera Rehber 📷🌍

Telefonun kamerasını bir yere tut, yapay zekâ (Google Gemini) orası hakkında bilgi versin.

**Uygulama:** https://northpixel-tr.github.io/kamera-rehber/ (GitHub Pages açıldıktan sonra çalışır)

## Özellikler
- **Kamera:** Arka kamerayla gördüğün yeri, binayı, bitkiyi, ürünü ya da yazıyı tanır.
- **Otomatik tarama:** Kamerayı sabit tutunca kendiliğinden bakar. İstersen ortadaki pembe butona basarak elle de taratabilirsin.
- **Konum + pusula:** GPS, adres (OpenStreetMap) ve kameranın baktığı yön de gönderilir, böylece tanıma daha isabetli olur.
- **Mikrofon:** "Sor" butonuna basıp sesli soru sorabilirsin.
- **Sesli okuma:** Cevaplar seçilen dilde sesli okunur.
- **8 dil:** Türkçe, English, Deutsch, Français, Español, العربية, Русский, 中文
- **Google araması ile doğrulama** (isteğe bağlı)
- Ana ekrana eklenebilir (PWA).

## Kurulum
1. **Ücretsiz Gemini API anahtarı al:** https://aistudio.google.com/apikey → *Create API key*
2. Uygulamayı aç → **Başla** → kamera, konum ve mikrofon izinlerine **İzin ver**
3. Açılan **Ayarlar** penceresine anahtarı yapıştır → **Kaydet**
4. Varsayılan model `gemini-3.8-flash`. Çalışmazsa Ayarlar'da **Modelleri getir**'e basıp listeden bir Flash modeli seç.

Anahtar sadece kendi telefonunda (tarayıcının localStorage'ında) saklanır, depoda yoktur.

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
