# Elektrik Haritası

Avrupa ülkelerinin ve Türkiye'nin elektrik üretim karışımını harita üzerinde gösteren,
tamamen durağan (sunucusuz) bir web sayfası. Her ülke, üretim kaynaklarının payına göre
yatay renk bantlarıyla boyanır.

> **Durum: 2. adım.** Sayfadaki değerler **örnek olarak üretilmiştir, gerçek ölçüm değildir.**
> Gerçek veri bağlantısı sonraki adımlarda eklenecektir.

## Neler var

- Ülke başına renk bantları; bantların **alanı** kaynağın payıyla orantılıdır.
- Toplam üretim etiketleri (GW), renk açıklaması, üzerine gelince ayrıntı kutusu.
- Sağ panelde seçili ülkenin ya da tüm ülkelerin üretim karışımı.
- Zaman kaydırıcı ve oynatma: gün boyunca 15 dakikalık adımlarla ilerler (Türkiye saati).
- Gece/gündüz: gün doğumu / batımı çizgisi ve gece tarafının karartılması, seçili ana göre hesaplanır.
- Tablo görünümü: haritadaki her değer tablo olarak da okunabilir.
- Türkçe / İngilizce arayüz.

## Çalıştırma

```bash
npm install
npm run dev      # geliştirme sunucusu
npm run build    # dist/ klasörüne derler
npm run preview  # derlenmiş siteyi yerelde açar
```

Veri dosyalarını yeniden üretmek için:

```bash
npm run geo      # public/geo/countries.json (ülke sınırları)
npm run sample   # public/data/sample-day.json (örnek gün)
```

## Dosya yapısı

| Yol | İçerik |
| --- | --- |
| `index.html` | Sayfa düzeni |
| `src/main.js` | Açılış, panel, tablo, dil ve görünüm düğmeleri |
| `src/map.js` | Haritanın çizimi ve etkileşimi (D3, SVG) |
| `src/bands.js` | Payları alanla orantılı bantlara çeviren hesap |
| `src/sun.js` | Güneşin konumu ve gece yarıküresi |
| `src/state.js` | Ortak durum ("seçili an", dil, seçim) |
| `src/config.js` | Ülke listesi, kaynak renkleri, arayüz metinleri |
| `public/geo/` | Ülke sınırları |
| `public/data/` | Günlük veri dosyaları |
| `scripts/` | Sınır ve örnek veri üreten betikler |
| `.github/workflows/deploy.yml` | GitHub Pages yayını |

## Veri dosyası biçimi

`public/data/` altındaki her dosya Türkiye saatiyle bir günü kapsar:

- `meta.start`: günün başladığı an (UTC), `meta.stepMinutes`: adım uzunluğu, `meta.timezone`: gösterim saat dilimi.
- `zones.<ülke>.generation.<kaynak>`: adım başına MW değerleri; her değer, döneminin **başlangıcını** gösterir.
- `zones.<ülke>.demand` (MW) ve `zones.<ülke>.price` aynı uzunlukta dizilerdir.

## Güvenlik ve gizlilik

- Sayfa yalnızca kendi adresinden dosya yükler; dış betik, yazı tipi, reklam ya da izleyici yoktur.
  Bu, derlemede eklenen içerik güvenlik kuralıyla (CSP) tarayıcı düzeyinde de zorlanır.
- Ziyaretçiden veri toplanmaz; giriş, form ve çerez yoktur. Yalnızca dil seçimi tarayıcıda saklanır.

## Veri ve lisanslar

- Ülke sınırları: [Natural Earth](https://www.naturalearthdata.com/) (kamu malı), `world-atlas` paketi üzerinden.
- Renkler, koyu zeminde komşu bantlar için renk körlüğü denetiminden geçirilmiştir. Yedi rengin tümü
  her çift için ayırt edilebilir olamayacağından, bant sırası sabittir ve her değer ayrıca ipucunda,
  panelde ve tabloda yazılıdır.
- Gece/gündüz çizgisi güneş merkezinin ufukta olduğu yerleri gösterir; atmosferdeki kırılma hesaba
  katılmadığı için yayımlanan gün doğumu/batımı saatlerinden birkaç dakika sapabilir.
