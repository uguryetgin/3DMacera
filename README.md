# Elektrik Haritası

Avrupa ülkelerinin ve Türkiye'nin elektrik üretim karışımını harita üzerinde gösteren,
tamamen durağan (sunucusuz) bir web sayfası. Her ülke, üretim kaynaklarının payına göre
yatay renk bantlarıyla boyanır.

> **Durum:** Site kendiliğinden güncellenir. Avrupa verisi ENTSO-E'den, Türkiye verisi EPİAŞ'tan,
> Danimarka verisi Energinet'ten, Büyük Britanya verisi NESO'dan gelir. Almanya'nın rüzgârı ve güneşi ENTSO-E'de
> yoksa dört iletim işletmecisinin değerleri toplanır. İrlanda'nın güneşi EirGrid'den gelir.

## Neler var

- Haritada ülkeler kendi bayrağıyla boyanır (ülke sınırına kırpılır; uzun ya da yayvan ülkelerde oran en çok
  %25 esnetilir); etikette birimiyle toplam üretim yazar (ör. "67,3 GW"). O anda verisi olmayan ülkenin bayrağı
  soluktur ve etiketinde "Veri yok" yazar. Kaynak payları sağ panelde, tabloda ve ipucunda gösterilir.
- Üzerine gelince ayrıntı kutusu.
- Sağ panelde seçili ülkenin ya da tüm ülkelerin üretim karışımı.
- Zaman kaydırıcı ve oynatma: gün boyunca 15 dakikalık adımlarla ilerler (Türkiye saati).
- Gece/gündüz: gün doğumu / batımı çizgisi ve gece tarafının karartılması, seçili ana göre hesaplanır.
- Sağ panelde dört grafik: gün içi üretim, talep ve üretim, rüzgâr/güneş için gerçekleşen ve gün öncesi
  tahmin, planlanan net sınır ötesi ticaret (komşulara göre dökümüyle). Grafiğe tıklayınca o an seçilir;
  her grafiğin tablo karşılığı vardır.
- Fiyat kipi: haritanın üstündeki "Üretim | Fiyat" düğmesiyle ülkeler gün öncesi piyasa fiyatına göre boyanır:
  ucuzdan pahalıya yeşil → sarı → turuncu → kırmızı → bordo (altı sınıf; sınır değerleri açıklamada). Etikette
  "145 €" gibi €/MWh fiyatı yazar. Panelde gün içi fiyat grafiği vardır; Türkiye için TL karşılığı da gösterilir.
- Gün özeti çizelgesi (haritanın altında): fiyat, ülkeler arası fiyat farkı, rüzgâr, güneş, talep ve sınır akışı
  şeritleri; her şeritte gün içi çizgi ve olay kutuları. Her şeritte en çok bir tepe (▲) ve bir dip (▼) kutusu
  vardır: günün en yüksek ve en düşük anı; kutu, değerin bu uca yakın kaldığı (günün değer aralığının yüzde 5'i
  içinde) dönemi kapsar. Sınır akışında kutular ithalat ve ihracat dönemleridir. Süren günde verisi henüz
  yayımlanmamış kısım taralıdır. Çizelgeye tıklamak o saate, kutuya tıklamak olayın en uç anına götürür.
- Gün özetinin altında "Türkiye" bölümü: fiyat (PTF), talep, üretim, rüzgâr ve güneş şeritleri; her birinde
  günün tepe (▲) ve dip (▼) anı birer tuş olarak durur (güneşte yalnızca tepe). Tuşa basınca o saate gidilir;
  fiyatın ayrıntısında TL karşılığı da yazar. Türkiye seçiliyken üstteki şeritler zaten Türkiye'yi gösterdiği
  için bu bölüm gizlenir.
- Türkiye kıyası (sağ panel): seçili anda Türkiye ile Türkiye hariç Avrupa'nın (ya da seçili ülkenin) fiyatı,
  yenilenebilir ve fosil payları, talebi ve üretim karışımı; altında gün boyu iki fiyatın grafiği.
- Türkiye dahil / hariç: ülke seçili değilken her toplam ve ortalama iki kez verilir (panel, tablolar, grafikler
  ve gün özeti; grafiklerde Türkiye hariç kesikli çizgidir).
- Ortalama fiyat, fiyatı olan ülkelerin **o günkü ortalama talebine göre ağırlıklı** ortalamasıdır; talep
  verisi olmayan ülke (ör. Danimarka) ortalamaya girmez. Ağırlık günlük olduğu için talebi henüz yayımlanmamış
  saatlerde de ortalama hesaplanır.
- Gün seçici: önceki/sonraki gün ve tarih listesi. En yeni gün açıkken sayfa beş dakikada bir yeni veri
  olup olmadığına bakar ve varsa kendini yeniler.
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
npm run collect -- 2026-12-13        # belirli bir gün: public/data/days/<tarih>.json
npm run collect -- --live            # süren günler (bugün ve kesinleşmemişse dün)
npm run collect -- --finalize=7      # son 7 günden kesinleşmemiş olanlar
npm run collect -- --renew 2026-12-04:2026-12-27   # kesinleşmiş günleri kaynakların güncel değerleriyle yeniler
npm run geo                          # public/geo/countries.json (ülke sınırları)
npm run sample                       # public/data/sample-day.json (örnek gün)
```

Toplayıcı, kaynağın hız sınırının altında kalmak için aynı anda en çok altı istek gönderir. Üretim, talep, tahmin
ve ticaretle birlikte bir gün yaklaşık 8 dakika sürer (29.12.2026'da ölçüldü; ENTSO-E'nin yanıt hızına bağlıdır). Gün listesi (`public/data/index.json`)
her derlemede klasördeki dosyalardan yeniden kurulur ve depoda tutulmaz. Adrese `?day=2026-12-04` eklenerek
belirli bir gün, `?day=sample` ile örnek veri açılabilir.

## Otomatik güncelleme

İki iş akışı birbirini beklemeden çalışır:

**`.github/workflows/update.yml`** ("Güncelle ve yayımla") saatte bir, `main` dalına her gönderimde, bir gün
kesinleşince ve elle çalışır:

1. Bir önceki çalışmanın yayımladığı süren gün dosyalarını siteden geri alır.
2. Süren günün üretim ve talebini günceller; tahmin, ticaret ve fiyat günde bir kez çekilir. Süren gün depoya
   kaydedilmez, yalnızca yayımlanır (her saat kayıt birikmesin diye).
3. Siteyi derler ve GitHub Pages'e yayımlar.
4. Kesinleştirilecek gün varsa "Geçmiş günleri kesinleştir" iş akışını başlatır. GitHub zamanlanmış
   çalışmaları geciktirebildiği ya da atlayabildiği için, günlerin kaydedilmesi zamanlamaya bağlı kalmaz.
5. "Saatlik tetikleyici" yürümüyorsa onu yeniden başlatır.

Süren günün dosyası, ülkelerin en az yarısının üretim verisi gelene kadar yazılmaz; gece yarısından sonraki
ilk saatlerde site bir önceki günü gösterir.

**`.github/workflows/heartbeat.yml`** ("Saatlik tetikleyici"): GitHub bu depoda zamanlanmış çalışmaları
başlatmadığı için (Aralık 2026'da gözlendi) saatlik güncellemeyi bu iş akışı sağlar. Yaklaşık 55 dakika bekler,
"Güncelle ve yayımla"yı başlatır ve kendini yeniden başlatır. Açık depoda GitHub Actions ücretsizdir; bekleyiş
süresince bir GitHub sunucusu meşgul olur. Durdurmak için Actions sekmesinden iş akışı devre dışı bırakılır.

Bütün iş akışları, sırada beklemiş olsalar bile, başladıkları andaki en güncel `main` dalını alır.

**`.github/workflows/finalize.yml`** ("Geçmiş günleri kesinleştir") saatte bir çalışır. Son 7 günden bitmiş
olup kesinleşmemiş günleri (çalışma başına en çok dört gün) tam olarak toplar ve her birini ayrı ayrı depoya
kaydeder. Bir gün, bitiminden üç saat sonra kesinleştirilir ve veri sağlayıcının yanıt hızına göre yaklaşık 10 dakika
kadar sürebilir. Kaydedilen her günün ardından yayın iş akışını başlatır; böylece gün hemen siteye girer.

Kesinleşmiş günde sonradan yayımlanan veri de eklenir: Büyük Britanya'nın talebi ertesi sabah gelir, bazı
ülkelerin talebi ya da üretimi gün kesinleştiğinde henüz eksik olabilir. Gün bittikten **14–17 saat** sonra, sonra
yedinci güne kadar günde bir kez (26–29, 50–53, … saat; UTC 11–14 ve 23–02 arası), talebi ya da üretimi tam
olmayan ülkeler yalnızca kendi kaynaklarından yeniden istenir. Yeni adım
geldiyse ve kaynak o ülkenin dosyada değeri olan her adımını da veriyorsa, ülkenin talebi ve üretimi kaynağın
güncel hâliyle değiştirilir; kaynaklar ilk yayımladıkları değeri sonradan düzeltebiliyor (14 Aralık'ta İsviçre'nin
talebi ilk yayımda iki kat yüksekti). Kaynak daha azını veriyorsa (ya da bir üretim serisi geçici olarak eksik
görünüyorsa) yalnızca boş adımlar doldurulur. Dosyadaki veri hiçbir durumda kaybolmaz; tahmin, ticaret ve fiyat korunur, gün kesin kalır (`meta.toppedUpAt`; ilk toplanma anı `meta.fullyCollectedAt` olur). Yeni adım
gelmezse dosya yazılmaz. Bu aralıklar dışında denenmez; böylece kaynakta hiç gelmeyen boşluklar (ör. İrlanda)
için her saat boşuna çalışılmaz. Elle de yapılabilir (`--source=` ile yalnızca belirli kaynaklar):

```bash
npm run collect -- --topup 2026-12-14   # kesinleşmiş günün eksik adımlarını kaynaklardan tamamlar
```

Kaynaklar ilk yayımladıkları değeri günler sonra da düzeltebiliyor (Aralık 2026'da İsviçre hidrosu, Belçika gazı ve
bazı yanlış sıfırlar). Bu yüzden kesinleşmiş her gün, bitiminden **3 ve 14 gün** sonra birer kez yeniden toplanır:
üretim, talep ve ticaret kaynağın güncel değeriyle değiştirilir; kaynağın artık vermediği değer, tahmin ve fiyat
korunur. Avrupa yanıtı eksikse gün değişmez ve yedi gün boyunca yeniden denenir. Sırası gelen günler tek aralıkla
istenir; günlük iş yaklaşık 10 dakika sürer. Elle: Actions → "Geçmiş günleri kesinleştir" → `renew` alanı.

Süren günde yayımlanabilir bölgelerinin fiyatı eksik kalan ülkelerin (ör. Belçika, İsviçre; kaynak bazı bölgeleri
gün içinde geç yayımlayabiliyor) fiyatı her saatlik çalışmada yalnızca bu bölgeler için yeniden denenir.

`collect.yml` ise belirli bir günü ya da tek bir kaynağı elle yeniden toplamak içindir.

## Dosya yapısı

| Yol | İçerik |
| --- | --- |
| `index.html` | Sayfa düzeni |
| `src/main.js` | Açılış, panel, tablo, dil ve görünüm düğmeleri |
| `src/map.js` | Haritanın çizimi ve etkileşimi (D3, SVG) |
| `src/chart.js` | Paneldeki zaman serisi grafikleri (çizgi, yığılmış alan, tablo) |
| `src/timeline.js` | Gün özeti çizelgesi (şeritler, olay kutuları) |
| `src/events.js` | Serilerden olay aralıklarını çıkaran kurallar |
| `src/bands.js` | Payları alanla orantılı bantlara çeviren hesap |
| `src/sun.js` | Güneşin konumu ve gece yarıküresi |
| `src/state.js` | Ortak durum ("seçili an", dil, seçim) |
| `src/config.js` | Ülke listesi, kaynak renkleri, arayüz metinleri |
| `public/geo/` | Ülke sınırları ve uydu zemini |
| `public/data/` | Günlük veri dosyaları |
| `scripts/collect.mjs` | Gerçek veri toplayıcı (ENTSO-E, SMARD, EPİAŞ, Energinet, NESO, EirGrid, SEMO) |
| `scripts/monthly.mjs` | Aylık üretim karışımı (Ember) |
| `.github/workflows/collect.yml` | Toplayıcıyı GitHub Actions'ta elle çalıştırır |
| `scripts/` | Sınır ve örnek veri üreten betikler |
| `.github/workflows/update.yml` | Saatlik veri güncelleme ve GitHub Pages yayını |
| `.github/workflows/finalize.yml` | Biten günleri kesinleştirip depoya kaydeder |
| `.github/workflows/heartbeat.yml` | Saatlik tetikleyici (zamanlama yerine) |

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

## Danimarka ve Büyük Britanya verisi

- **Danimarka** ([Energinet, Energi Data Service](https://www.energidataservice.dk), CC BY 4.0): beş dakikalık
  gerçek zamanlı üretim ve sınır akışı (`ElectricityProdex5MinRealtime`), DK1 ve DK2 bölgelerinin toplamı,
  15 dakikalık adımlara ortalanır. Termik santraller bu kayıtta yakıt türüne ayrılmaz; gün
  bitince saatlik yakıt kaydıyla (`GenerationProdTypeExchange`) kömür, gaz ve kalanı "Diğer" olarak ayrılır (bkz. GENERATION.md). Talep = üretim + net ithalat. Sınır akışı **gerçekleşen** akıştır (Almanya, Hollanda,
  Büyük Britanya, Norveç, İsveç). Fiyat SMARD'dan gelir (DK1, DK2).
- **Büyük Britanya** ([NESO veri portalı](https://www.neso.energy/data-portal), NESO Open Data Licence):
  yarım saatlik üretim karışımı ("Historic generation mix", UTC); ithalat üretim sayılmaz, pompaj depolama
  hidroya, biyokütle "Diğer"e sayılır. Talep, günde bir kez yayımlanan "Demand Data Update" veri setinin
  gerçekleşen değerleridir: ulusal talep (ND) + dağıtım şebekesine bağlı rüzgâr ve güneş üretimi. Talep ertesi
  sabah geldiği için süren günde boştur; kesinleşmiş güne sonradan eklenir (bkz. "Otomatik güncelleme"). Fiyat yoktur (kaynakta yayımlanabilir
  fiyat bulunamadı). Veri Büyük Britanya'yı kapsar; Kuzey İrlanda (İrlanda ile ortak piyasada) bu veride yoktur,
  ama haritada Birleşik Krallık'ın parçası olarak aynı renklerle görünür.

```bash
npm run collect -- --source=energinet,neso --patch 2026-12-12   # kesinleşmiş günü bu iki kaynakla tamamlar
```

## Kısıtlı lisanslı fiyatlar

Gün öncesi fiyatlar yalnızca açık lisansla (CC BY 4.0) yayımlayan SMARD'ın verdiği 15 teklif bölgesi için alınır.
Diğer bölgelerin (İspanya, Portekiz, İtalya'nın diğer bölgeleri, Kuzey ve Baltık ülkeleri, Romanya, Bulgaristan,
Yunanistan, Hırvatistan, Slovakya, İrlanda) fiyatlarını borsalar yeniden yayıma kapalı tutar; ENTSO-E'de görünseler
de **hiç istenmez, toplanmaz ve yayımlanmaz**. Haritada bu ülkeler fiyat kipinde "Veri yok" görünür, birden çok
bölgeli ülkelerde fiyat yalnızca açık lisanslı bölgelerin ortalamasıdır (yıldızla işaretli).

## Veri dosyası biçimi

`public/data/days/` altındaki her dosya Türkiye saatiyle bir günü kapsar; `public/data/index.json`
hangi günlerin bulunduğunu ve kesinleşmiş her günün değerlerinin son değiştiği anı (`collected`; dosyadaki
`meta.collectedAt` ile aynıdır, sonradan tamamlanınca ikisi birlikte ilerler) listeler. `meta.partial` günün sürdüğünü, `meta.final` verinin kesinleştiğini belirtir:

- `meta.start`: günün başladığı an (UTC), `meta.stepMinutes`: adım uzunluğu, `meta.timezone`: gösterim saat dilimi.
- `zones.<ülke>.generation.<kaynak>`: adım başına MW değerleri; her değer, döneminin **başlangıcını** gösterir.
- `zones.<ülke>.demand` (MW) aynı uzunlukta bir dizidir.
- `zones.<ülke>.forecast.wind` / `.solar` (MW): gün öncesi tahmin; yalnızca yayımlanan ülkelerde bulunur. Kaynağı ENTSO-E'dir
  (A69; Danimarka, Büyük Britanya ve Türkiye'de ülkenin kendi kaynağı). Almanya'nınki SMARD'ın gün öncesi tahminiyle aynıdır.
- `zones.DE.estimate.solar` (MW): Almanya güneşinin **tahmini**, yalnız ölçümü henüz yayımlanmayan adımlarda. Yayımlayan işletmecinin
  ölçümü (SMARD, TenneT) ile `estimate.forecastOf` içindeki işletmecilerin SMARD'daki gün öncesi tahmininin toplamıdır. Amprion
  güneşi bir gün geç yayımladığı için en son günde bulunur, ölçüm gelince silinir. Günlük toplamın ortalama sapması 4–29 Aralık
  2026'da 1,5 GWh, yalnız gün öncesi tahminle 5,7 GWh. Haritada gösterilmez, üretime katılmaz.
- `zones.<ülke>.trade.net` ve `.partners.<komşu>` (MW): planlanan ticaret; pozitif ithalat, negatif ihracat.
- `zones.<ülke>.price.eur` (EUR/MWh): gün öncesi piyasa fiyatı; çok bölgeli ülkelerde bölgelerin ortalaması,
  bölgeler `price.zones` altında. Türkiye'de `price.try` TL/MWh karşılığıdır.
- Değeri olmayan adım `null` yazılır; dosyada hiç bulunmayan ülkenin verisi yoktur.
- ENTSO-E'de Hollanda'nın rüzgâr, güneş, "Diğer", talep ve tahmin serileri çok eksik kapsamlıdır (14–27 Aralık
  2026'da önceki kaynağın yüzde 5 ila 74'ü). Yanıltmasın diye alınmaz, boş bırakılır. İsviçre'nin güneş ve talebi de
  önceki kaynaktan düşüktür (yüzde 52 ve 84); olduğu gibi yazılır, sayfa altında not vardır.
- Bosna-Hersek'in rüzgâr, güneş, "Diğer" ve talep serileri de aynı nedenle boş bırakılır: 14–28 Aralık 2026'da rüzgâr ve
  güneş ülkenin kendi tahmininin yüzde 14 ve 13'ünde kaldı, güneş öğlen de sıfır yazdı, talep iletim işletmecisinin
  sitesindeki değerin belirgin altındaydı. Hidro, kömür, tahmin ve ticaret yazılır.
- Kıbrıs'ın üretimi iletim işletmecisinin sitesindekinin yaklaşık yüzde 80'idir; olduğu gibi yazılır, sayfa altında not vardır.
- Arnavutluk'ta üretim ve planlanan net ithalatın toplamı tüketimden günde ortalama 120 ila 405 MW düşüktür (14–28 Aralık
  2026). Nedeni doğrulanamadı; değerler olduğu gibi yazılır, sayfa altında not vardır.
- Litvanya güneşi ve Letonya rüzgârı gün öncesi tahminin belirgin altındadır (yüzde 23 ve 68), ama iletim
  işletmecilerinin yayımladığı gerçekleşen değerlerle örtüşür; fark tahmindedir.
- İrlanda'nın güneşi ENTSO-E'de hep sıfır yayımlandığı için oradan alınmaz; EirGrid'den gelir.
- Pompaj ve batarya net bildirilir: yalnız tüketim yazılan adımda üretim sıfırdır; iki yön de yazılmamışsa çalışmıyor
  sayılır ve toplam kalan türlerden kurulur.
- Saatlik yayımlanan veriler 15 dakikalık adımlara aynı değerle yazılır (`resolutionMinutes` asıl çözünürlüğü belirtir).

`public/data/monthly.json` ayrı bir dosyadır; günlük ve saatlik verinin yerine geçmez, onlarla toplanmaz:

- `countries.<ülke>.month`: ülkenin Ember'deki son tam ayı (ülkeden ülkeye değişir), `gwh.<kaynak>`: ayın üretimi (GWh), `total`: Ember'in toplamı.
  Ember'in satır vermediği tür `null`dur, sıfır değildir.
- `missing.<ülke>`: gösterilmeyen ülke ve nedeni. Son ayı bir yıldan eski ülke de buradadır.
- `source.modifiedAt` kaynağın değiştiği an, `collectedAt` alındığı andır. "Geçmiş günleri kesinleştir" işi, kaynak değiştiyse dosyayı yeniler.

## Güvenlik ve gizlilik

- Sayfa yalnızca kendi adresinden dosya yükler; dış betik, yazı tipi, reklam ya da izleyici yoktur.
  Bu, derlemede eklenen içerik güvenlik kuralıyla (CSP) tarayıcı düzeyinde de zorlanır.
- Ziyaretçiden veri toplanmaz; giriş, form ve çerez yoktur. Yalnızca dil seçimi tarayıcıda saklanır.

## Veri ve lisanslar

- Avrupa üretim, talep, tahmin ve planlanan ticaret verisi: [ENTSO-E Şeffaflık Platformu](https://transparency.entsoe.eu).
  **Değişiklik:** üretim türleri yedi sınıfa toplanmıştır (eşleme `scripts/lib/entsoe.mjs` içinde). "Kömür" sınıfı
  linyit, taş kömürü ve kömürden türetilen gazı; "Diğer" sınıfı biyokütle, jeotermal, petrol, atık ve benzerlerini
  içerir. Pompaj tüketimi ve sınır ticareti üretim sayılmaz. Bir türün değeri kaynakta yoksa boş bırakılır, sıfır yazılmaz.
- Ukrayna ve Malta'nın üretimi ve talebi ENTSO-E'de yayımlanmaz; bu iki ülkenin yalnız planlanan ticareti alınır.
  Kosova'nın rüzgârı, Sırbistan ve Karadağ'ın güneşi kaynakta ayrı yayımlanmaz, boş kalır. Lüksemburg'daki Vianden
  pompajlı santrali kaynakta Lüksemburg üretiminde görünmez. Lüksemburg'un fiyatı Almanya ile ortak bölgenin (DE-LU) fiyatıdır.
- Bosna-Hersek, Sırbistan, Karadağ, Kuzey Makedonya, Arnavutluk, Kosova, Moldova, Kıbrıs, Lüksemburg, Gürcistan,
  Ukrayna ve Malta 28 Aralık 2026'dan başlayarak toplanır; daha eski günlerde dosyada bulunmayabilir.
- 29 Aralık 2026'dan önce toplanan günlerde bu veriler [Energy-Charts](https://www.energy-charts.info) (Fraunhofer ISE,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) kaynaklıdır; her gün dosyası kendi kaynağını `meta.attribution`
  altında yazar.
- Almanya'nın rüzgârı ve güneşi, bir iletim işletmecisi değer göndermediğinde ENTSO-E'de ve SMARD'da ülke olarak
  yayımlanmaz (27 Aralık 2026 akşamından beri TenneT). Boş kalan adımlar 50Hertz, Amprion ve TransnetBW için
  [Bundesnetzagentur | SMARD.de](https://www.smard.de) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), TenneT için
  [TenneT TSO GmbH saydamlık sayfası](https://netztransparenz.tennet.eu/electricity-market/transparency-pages/transparency-germany)
  ([kullanım koşulu](https://netztransparenz.tennet.eu/disclaimer)) verisiyle doldurulur. **Değişiklik:** dört bölge toplanmıştır; biri
  boşsa adım boş kalır. Amprion'un güneşi SMARD'a bir gün geç gelir.
- Danimarka: [Energinet](https://www.energidataservice.dk) ("Kaynak: Energinet (www.energidataservice.dk)"),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([kullanım koşulları](https://www.energidataservice.dk/terms-and-conditions));
  fiyat veri setleri bu lisansın dışındadır ve kullanılmaz. **Değişiklik:** iki bölge toplanmış, 15 dakikaya
  ortalanmış, termik üretim gün bitene kadar "Diğer" sınıfına konmuş, talep üretim ve net ithalattan hesaplanmıştır.
- İrlanda'nın güneşi ve ENTSO-E'de boş kalan rüzgâr ile tüketim adımları: [EirGrid](https://www.smartgriddashboard.com/roi/),
  [Open Data Licence](https://www.smartgriddashboard.com/roi/open-data-license/) ("Supported by EirGrid Group Data").
  **Değişiklik:** değerler tam sayıya yuvarlanmış, gün doğumu ve batımındaki küçük eksi güneş ölçümleri sıfır sayılmıştır.
- İrlanda'nın gaz, kömür, diğer ve hidroelektriği, gün bittikten yaklaşık iki gün sonra: [SEMO BM-086](https://www.sem-o.com/market-data/dynamic-reports/#BM-086)
  santral ölçümü, aynı lisans; lisans SEMO'yu adıyla kapsar ("Supported by EirGrid Group Data"). **Değişiklik:** santraller türlerine
  toplanmıştır (liste `scripts/lib/semo.mjs` içinde). Son iki gün ENTSO-E'den gelir; ENTSO-E Huntstown 1, Poolbeg, Tynagh, çöp yakma ve
  küçük gaz santrallerini saymadığı için SEMO'ya geçen günde toplam artar (4–29 Aralık 2026'da ortalama 480, günden güne 200–1.030 MW).
  Geçen günün dosyasında `meta.fuelSource.IE` `"semo"`dur. Türler ENTSO-E'nin sınıfıyladır: Great Island (gaz) "diğer"de, Edenderry
  (biyokütle) "kömür"dedir.
- Aylık üretim karışımı (`monthly.json`): [Ember, Monthly Electricity Data](https://ember-energy.org/data/monthly-electricity-data/),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). **Değişiklik:** her ülkenin yalnız son tam ayı alınmış, değerler GWh'ye
  çevrilmiş, biyoenerji ile öteki fosil ve yenilenebilir kaynaklar "diğer"de toplanmıştır.
- Büyük Britanya: NESO, [NESO Open Data Licence](https://www.neso.energy/data-portal/neso-open-licence)
  ("Supported by National Energy SO Open Data"). **Değişiklik:** üretim kalemleri yedi sınıfa toplanmış,
  talep ulusal talep ile gömülü rüzgâr ve güneşin toplamı olarak hesaplanmıştır.
- Gün öncesi fiyatlar: Avrupa için [Bundesnetzagentur | SMARD.de](https://www.smard.de),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); yalnızca SMARD'ın yayımladığı teklif bölgeleri.
  Türkiye fiyatı (PTF) EPİAŞ'tan gelir; EUR değeri EPİAŞ'ın TCMB kuruyla verdiği değerdir.
- Ülkelerin toplamını gösteren grafiklere yalnızca gün boyunca neredeyse kesintisiz veri veren ülkeler girer
  (başlıktaki ülke sayısı bunu gösterir); bu ülkelerden biri bir adımda değer vermiyorsa o adım boş bırakılır.
  Böylece eksik veri, toplamı yapay olarak düşmüş göstermez.
- Ülke sınırları: [Natural Earth](https://www.naturalearthdata.com/) (kamu malı), `world-atlas` paketi üzerinden.
  Kaynağın fiilî duruma göre Rusya'da gösterdiği Kırım, uluslararası tanınan sınırla Ukrayna'ya eklenmiştir.
- Bayraklar: [flag-icons](https://github.com/lipis/flag-icons) 7.8.0 (MIT; lisans metni `public/flags/LICENSE.txt`),
  yalnızca gereken 40 ülkenin 4:3 SVG dosyası `public/flags/` altına kopyalanmıştır; site bunları kendi
  adresinden yükler. Windows bayrak emojisi göstermediği için emoji kullanılmaz.
- Uydu zemini: NASA Blue Marble ("BlueMarble_ShadedRelief_Bathymetry"), NASA'nın Global Imagery Browse Services
  (GIBS / ESDIS) servisinden; ücret ve erişim kısıtı yoktur. Görsel `scripts/build-basemap.mjs` ile haritanın
  izdüşümüne yeniden örneklenip sayfaya gömülmüştür; site çalışırken NASA'ya bağlanmaz.
- Renkler, koyu zeminde komşu bantlar için renk körlüğü denetiminden geçirilmiştir. Yedi rengin tümü
  her çift için ayırt edilebilir olamayacağından, bant sırası sabittir ve her değer ayrıca ipucunda,
  panelde ve tabloda yazılıdır.
- Gece/gündüz çizgisi güneş merkezinin ufukta olduğu yerleri gösterir; atmosferdeki kırılma hesaba
  katılmadığı için yayımlanan gün doğumu/batımı saatlerinden birkaç dakika sapabilir.
