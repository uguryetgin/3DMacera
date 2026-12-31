# Üretim verisinin okunması

Sıfır, kaynağın sayısal değeri olabilir. Yayımlanmayan üretim türleri JSON içinde `null`, haritada çizgiyle gösterilir. Bileşenlerden birinin eksik olduğu adımda tür toplamı hesaplanmaz. Değeri olan diğer türler görünür kalır. Termik üretim Energinet tablosunda toplu yayımlandığı için Danimarka’da yalnız Diğer grubunda yer alır.

`generationPolicy: 2` işareti, eski dönüştürücünün sıfırlarının tekrar ayıklanmasını önler. `capacityZeros` içindeki ülke ve yakıt indisleri, ülkede o türden santral bulunmadığı için yazılan sıfırlardır. Kural 24 Kasım 2026–31 Aralık 2027 için geçerlidir ve ancak kaynağın öteki türleri yayımladığı adımlara uygulanır. Akkuyu devreye alındığı için Türkiye’nin nükleer sıfırı 23 Aralık 2026’da biter. İncelemede [Eurostat kurulu güç](https://ec.europa.eu/eurostat/databrowser/view/nrg_inf_epc/default/table), [aylık üretim](https://ec.europa.eu/eurostat/databrowser/view/nrg_cb_pem/default/table) ve reaktör listeleri kullanıldı. Arnavutluk’un gazı ve rüzgârı için ENTSO-E’nin 2026 kurulu güç tablosuna (14.1.A) da bakıldı: rüzgâr 0, gaz türü yok (97 MW’lık termik santral petrol yakıyor). Belçika’nın kömürü boş bırakılır: çelik sanayisinin gazını yakan santraller ENTSO-E’de “diğer” içindedir, Eurostat’ta kömür kökenli sayılır. Doğrudan ölçüm gelirse hesaplanan sıfırın yerini alır.

4–23 Aralık eski yayını için `generation-review.json` dosyası, Türkiye saatine göre 0–95 arasındaki kapalı indis aralıklarını ve İrlanda’nın 15 dakikalık güneş üretimini taşır. Bu düzeltme yalnız eski dosyadaki sıfırlar için geçerlidir. Üretim türü ayrımı ENTSO-E üretim serileriyle karşılaştırıldı. Önceden kaydedilen pozitif değerler korunur. Eski ve yeni ölçüm arasındaki her fark otomatik hata sayılmaz.

İrlanda güneş üretimi için [EirGrid Group](https://www.smartgriddashboard.com/roi/solar/) verisinin ROI SOLAR_ACTUAL alanı kullanıldı. Supported by EirGrid Group Data. 24 Aralık’tan sonra güneş her gün bu kaynaktan istenir; ENTSO-E’nin altı saatten uzun süre boş bıraktığı rüzgâr ve tüketim adımları da aynı kaynakla dolar. Gün doğumu ve batımındaki küçük eksi ölçümler sıfır sayılır. EirGrid hidroelektrik, gaz ve kömürü ayrı yayımlamadığı için bu türlerdeki boşluklar kalır. [Açık veri lisansı](https://www.smartgriddashboard.com/roi/open-data-license/).

Kontrol için `node --test scripts/*.test.mjs` ve `npm run build` çalıştırılır.

## Danimarka

[GenerationProdTypeExchange](https://www.energidataservice.dk/tso-electricity/GenerationProdTypeExchange) ve
[ProductionConsumptionSettlement](https://www.energidataservice.dk/tso-electricity/ProductionConsumptionSettlement)
verileri Energinet (www.energidataservice.dk) tarafından [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ile sunuluyor.
`dk-hours.json`, 4–23 Aralık 2026 için 25 Aralık’ta alınan kesittir; yalnız üretimi kapsar. Sonraki günlerin saatleri gün bitince istenir ve gün dosyasında `meta.dkHours` olarak durur. İki bölgenin (DK1 ve DK2) aynı saatte ve aynı sürümdeki değerlerini topladık.

Her TSİ gününde 24 satır vardır. Alanlar sırasıyla yayın aşaması, taş kömürü, doğal gaz, diğer üretim
(biyokütle, biyogaz, petrol, atık), hidroelektrik ve hidroelektriğin yayın aşamasıdır. Saatlik ortalama MW dört zaman
diliminde aynı gösterilir. İlk yayındaki hidroelektrik sıfırları, yaklaşık on gün sonra çıkan uzlaştırma verisi gelene kadar boştur.
İlk ve ön yayınlar değişebilir. Günün tamamlanmış olması yakıt kırılımının kesinleştiği anlamına gelmez.

`meta.dkSaat` uygulanan saatleri, `meta.dkOnce` ise önceki termik toplamı saklar. Böylece kömür ve gaz yeniden
toplama girmez. İlk yayında (Initial) Diğer, tablodan değil, beş dakikalık termik toplamdan kömür ve gaz çıkarılarak bulunur:
9–20 Aralık 2026'da ilk yayının yakıt toplamı uzlaştırma kaydından günlük %3–31 yüksek, beş dakikalık termik toplam ise %1–9
düşüktü. Ön yayının (Preliminary) toplamı kayıtla binde üç içinde tuttuğu için o aşamada tablonun Diğer'i kullanılır. Talep, rüzgâr, güneş ve sınır akışları ilk kaynaktaki çözünürlükte kalır. Saatlik yakıt tahminleri
ile beş dakikalık ölçümler farklı yayınlardan geldiği için üretim toplamı ve net ithalatın toplamı talepten farklı olabilir.
