# Birlikte İzle

Bağımlılıksız (npm install gerekmez) birlikte film izleme sitesi. Node.js 22.5+ gerekir.

## Çalıştırma

    node server.js

Sonra http://localhost:3000 adresini aç, kendi ismine (Erdal / Asude) dokun, ortak odaya direkt girersiniz.

## Linkler

- YouTube linki: oynat/durdur/sarma herkeste senkron.
- Doğrudan video dosyası (.mp4 / .webm): aynı şekilde senkron.
- Google Drive: "Bağlantıya sahip olan herkes" olarak paylaşılan video linki (büyük dosyalarda Google engelleyebilir).

## Uygulama içi YouTube araması (isteğe bağlı)

Google'dan ücretsiz bir YouTube Data API anahtarı al ve şöyle başlat:

    YOUTUBE_API_KEY=anahtarin node server.js

Anahtar yoksa "Ara" düğmesi YouTube'u yeni sekmede açar; videoyu bulup linkini yapıştırırsın.

## İnternetten erişim

İkiniz aynı ağda değilseniz sunucuyu bir yere yüklemeniz gerekir (Render, Railway, Fly.io veya kendi VPS'iniz).
Veriler (oda durumu, sohbet geçmişi) data.db SQLite dosyasında tutulur; bu dosyanın kalıcı diskte durduğundan emin olun.

## Yayına alma (link haline getirme)

1. Bu klasörü bir GitHub deposuna yükle.
2. render.com'da hesap aç, New > Blueprint (ya da Web Service) de, depoyu seç. render.yaml her şeyi ayarlar.
3. Birkaç dakika sonra https://birlikte-izle.onrender.com gibi bir adres verir; ikiniz de telefondan bu adrese girersiniz.

Notlar:
- Ücretsiz planda site bir süre kullanılmazsa uyur, ilk açılış yavaş olabilir. Sohbet geçmişi yeniden başlatmalarda silinebilir.
- İsteğe bağlı SITE_PASSWORD ortam değişkeni koyarsan siteye girişte tarayıcı bir kez şifre sorar (kullanıcı adı boş geçilebilir). Link bilen herkes odaya girebildiği için önerilir.
- Ekran paylaşımı için https gerekir; Render bunu otomatik sağlar.
