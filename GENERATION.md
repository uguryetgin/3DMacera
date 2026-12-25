# Üretim verisinin okunması

Sıfır, kaynağın sayısal değeri olabilir. Yayımlanmayan üretim türleri JSON içinde `null`, haritada çizgiyle gösterilir. Bileşenlerden birinin eksik olduğu adımda tür toplamı hesaplanmaz. Değeri olan diğer türler görünür kalır. Termik üretim Energinet tablosunda toplu yayımlandığı için Danimarka’da yalnız Diğer grubunda yer alır.

`generationPolicy: 2` işareti, eski dönüştürücünün sıfırlarının tekrar ayıklanmasını önler. `capacityZeros` içindeki ülke ve yakıt indisleri yalnız 24 Kasım–23 Aralık 2026 için kurulu güç incelemesinden gelen sıfırlardır. İncelemede [Eurostat kurulu güç](https://ec.europa.eu/eurostat/databrowser/view/nrg_inf_epc/default/table), [aylık üretim](https://ec.europa.eu/eurostat/databrowser/view/nrg_cb_pem/default/table) ve reaktör listeleri kullanıldı. Doğrudan ölçüm gelirse hesaplanan sıfırın yerini alır.

4–23 Aralık eski yayını için `generation-review.json` dosyası, Türkiye saatine göre 0–95 arasındaki kapalı indis aralıklarını ve İrlanda’nın 15 dakikalık güneş üretimini taşır. Bu düzeltme yalnız eski dosyadaki sıfırlar için geçerlidir. Üretim türü ayrımı [Energy-Charts](https://www.energy-charts.info/charts/power/chart.htm?l=en&c=BE) ve ENTSO-E üretim serileriyle karşılaştırıldı. Önceden kaydedilen pozitif değerler korunur. Eski ve yeni ölçüm arasındaki her fark otomatik hata sayılmaz.

İrlanda güneş üretimi için [EirGrid Group](https://www.smartgriddashboard.com/roi/solar/) verisinin ROI SOLAR_ACTUAL alanı kullanıldı. Supported by EirGrid Group Data. Eksi bildirilen değerler yeni üretim olarak eklenmedi. [Açık veri lisansı](https://www.smartgriddashboard.com/open-data-license/).

Kontrol için `node --test scripts/*.test.mjs` ve `npm run build` çalıştırılır.
