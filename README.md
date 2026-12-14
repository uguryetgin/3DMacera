# Elektrik Haritası

Avrupa ülkelerinin ve Türkiye'nin elektrik üretim karışımını harita üzerinde gösteren,
tamamen durağan (sunucusuz) bir web sayfası. Her ülke, üretim kaynaklarının payına göre
yatay renk bantlarıyla boyanır.

> **Durum: 4. adım.** Avrupa ülkeleri için gerçek veri gösterilir (elle toplanan günler).
> Türkiye verisi ve otomatik güncelleme sonraki adımlarda eklenecektir; o zamana kadar Türkiye
> haritada "Veri yok" olarak görünür. Birleşik Krallık da "Veri yok" görünür: kaynaktaki veri ülkenin
> yalnızca küçük bir bölümünü kapsadığı için kullanılmamıştır.

## Neler var

- Ülke başına renk bantları; bantların **alanı** kaynağın payıyla orantılıdır.
- Toplam üretim etiketleri (GW), renk açıklaması, üzerine gelince ayrıntı kutusu.
- Sağ panelde seçili ülkenin ya da tüm ülkelerin üretim karışımı.
- Zaman kaydırıcı ve oynatma: gün boyunca 15 dakikalık adımlarla ilerler (Türkiye saati).
- Gece/gündüz: gün doğumu / batımı çizgisi ve gece tarafının karartılması, seçili ana göre hesaplanır.
- Sağ panelde dört grafik: gün içi üretim, talep ve üretim, rüzgâr/güneş için gerçekleşen ve gün öncesi
  tahmin, planlanan net sınır ötesi ticaret (komşulara göre dökümüyle). Grafiğe tıklayınca o an seçilir;
  her grafiğin tablo karşılığı vardır.
- Eksik veri sıfır gibi değil, "Veri yok" olarak gösterilir.
- Tablo görünümü: haritadaki her değer tablo olarak da okunabilir.
- Türkçe / İngilizce arayüz.

## Çalıştırma

```bash
npm install
npm run dev      # geliştirme sunucusu
npm run build    # dist/ klasörüne derler
npm run preview  # derlenmiş siteyi yerelde açar
```

Veri dosyalarını üretmek için:

```bash
npm run collect -- 2026-12-13   # gerçek gün: public/data/days/<tarih>.json
npm run geo                     # public/geo/countries.json (ülke sınırları)
npm run sample                  # public/data/sample-day.json (örnek gün)
```

Toplayıcı, kaynağın hız sınırına uymak için istekler arasında 31 saniye bekler. Üretim ve talep yaklaşık
15 dakika, tahmin ve ticaretle birlikte bir gün yaklaşık 45 dakika sürer (`--no-extras` ile yalnızca ilki çekilir). Sayfa en yeni günü açar; adrese `?day=2026-12-04` eklenerek başka bir gün,
`?day=sample` ile örnek veri açılabilir.

## Dosya yapısı

| Yol | İçerik |
| --- | --- |
| `index.html` | Sayfa düzeni |
| `src/main.js` | Açılış, panel, tablo, dil ve görünüm düğmeleri |
| `src/map.js` | Haritanın çizimi ve etkileşimi (D3, SVG) |
| `src/chart.js` | Paneldeki zaman serisi grafikleri (çizgi, yığılmış alan, tablo) |
| `src/bands.js` | Payları alanla orantılı bantlara çeviren hesap |
| `src/sun.js` | Güneşin konumu ve gece yarıküresi |
| `src/state.js` | Ortak durum ("seçili an", dil, seçim) |
| `src/config.js` | Ülke listesi, kaynak renkleri, arayüz metinleri |
| `public/geo/` | Ülke sınırları |
| `public/data/` | Günlük veri dosyaları |
| `scripts/collect.mjs` | Gerçek veri toplayıcı (Energy-Charts ve EPİAŞ) |
| `.github/workflows/collect.yml` | Toplayıcıyı GitHub Actions'ta elle çalıştırır |
| `scripts/` | Sınır ve örnek veri üreten betikler |
| `.github/workflows/deploy.yml` | GitHub Pages yayını |

## Türkiye verisi (EPİAŞ)

Türkiye verisi EPİAŞ Şeffaflık Platformu servislerinden gelir ve hesap gerektirir. Kullanıcı adı ve şifre
koda ya da depoya **yazılmaz**; toplayıcı bunları `EPIAS_USERNAME` ve `EPIAS_PASSWORD` ortam
değişkenlerinden okur. GitHub'da: *Settings → Secrets and variables → Actions* altında bu iki gizli değer
tanımlanır, sonra *Actions → Veri topla → Run workflow* ile çalıştırılır.

```bash
npm run collect -- 2026-12-13 --source=epias   # yalnızca Türkiye; dosyadaki Avrupa verisi korunur
```

- Üretim: kaynak bazında saatlik gerçek zamanlı üretim; alanlar yedi sınıfa toplanır
  (eşleme `scripts/lib/epias.mjs` içinde). "Uluslararası" kalemi üretim sayılmaz.
- Talep: saatlik gerçek zamanlı tüketim (kaynakta yaklaşık iki saat geriden gelir).
- Rüzgâr tahmini: izlenebilen rüzgâr santrallerinin tahmini ve aynı santrallerin gerçekleşen üretimi
  (RİTM); Avrupa'daki gün öncesi tahminle aynı tür değildir.
- Sınır ötesi alışveriş: planlanan ticaret (nomine kapasite) yaklaşık iki ay gecikmeli yayımlandığı için
  güncel günlerde üretim servisindeki "Uluslararası" kalemi, yani **gerçekleşen** net alışveriş kullanılır
  (pozitif ithalat, negatif ihracat). Komşu bazında döküm yoktur; Bulgaristan ve Yunanistan ile planlanan
  alışveriş o ülkelerin grafiklerinde görülebilir.
- Gerçek zamanlı üretim, lisanssız santralleri (özellikle çatı ve arazi güneşini) içermez; bu yüzden
  Türkiye'de güneş payı olduğundan düşük, gündüz saatlerinde üretim talepten belirgin biçimde az görünür.

## Veri dosyası biçimi

`public/data/days/` altındaki her dosya Türkiye saatiyle bir günü kapsar; `public/data/index.json`
hangi günlerin bulunduğunu listeler:

- `meta.start`: günün başladığı an (UTC), `meta.stepMinutes`: adım uzunluğu, `meta.timezone`: gösterim saat dilimi.
- `zones.<ülke>.generation.<kaynak>`: adım başına MW değerleri; her değer, döneminin **başlangıcını** gösterir.
- `zones.<ülke>.demand` (MW) aynı uzunlukta bir dizidir.
- `zones.<ülke>.forecast.wind` / `.solar` (MW): gün öncesi tahmin; yalnızca yayımlanan ülkelerde bulunur.
- `zones.<ülke>.trade.net` ve `.partners.<komşu>` (MW): planlanan ticaret; pozitif ithalat, negatif ihracat.
- Değeri olmayan adım `null` yazılır; dosyada hiç bulunmayan ülkenin verisi yoktur.
- Saatlik yayımlanan veriler 15 dakikalık adımlara aynı değerle yazılır (`resolutionMinutes` asıl çözünürlüğü belirtir).

## Güvenlik ve gizlilik

- Sayfa yalnızca kendi adresinden dosya yükler; dış betik, yazı tipi, reklam ya da izleyici yoktur.
  Bu, derlemede eklenen içerik güvenlik kuralıyla (CSP) tarayıcı düzeyinde de zorlanır.
- Ziyaretçiden veri toplanmaz; giriş, form ve çerez yoktur. Yalnızca dil seçimi tarayıcıda saklanır.

## Veri ve lisanslar

- Avrupa üretim ve talep verisi: [Energy-Charts](https://www.energy-charts.info) (Fraunhofer ISE),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Toplayıcı her yanıtın lisans alanını denetler;
  CC BY 4.0 olmayan veri dosyaya yazılmaz. **Değişiklik:** kaynağın üretim kalemleri yedi sınıfa toplanmıştır
  (eşleme `scripts/lib/energy-charts.mjs` içinde). "Kömür" sınıfı linyit, taş kömürü ve kömürden türetilen gazı;
  "Diğer" sınıfı biyokütle, jeotermal, petrol, atık ve benzerlerini içerir. Pompaj tüketimi ve sınır ticareti
  üretim sayılmaz. Tahmin ve ticaret verisi de aynı kaynaktan ve aynı lisansla gelir; ticaret değerleri
  GW'tan MW'a çevrilmiştir.
- Ülkelerin toplamını gösteren grafiklerde, bir adımda veri veren ülke sayısı günün en yükseğinden azsa
  o adım boş bırakılır; böylece eksik ülke yüzünden toplam yapay olarak düşmüş görünmez.
- Ülke sınırları: [Natural Earth](https://www.naturalearthdata.com/) (kamu malı), `world-atlas` paketi üzerinden.
- Renkler, koyu zeminde komşu bantlar için renk körlüğü denetiminden geçirilmiştir. Yedi rengin tümü
  her çift için ayırt edilebilir olamayacağından, bant sırası sabittir ve her değer ayrıca ipucunda,
  panelde ve tabloda yazılıdır.
- Gece/gündüz çizgisi güneş merkezinin ufukta olduğu yerleri gösterir; atmosferdeki kırılma hesaba
  katılmadığı için yayımlanan gün doğumu/batımı saatlerinden birkaç dakika sapabilir.
