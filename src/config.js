// Ortak ayarlar: tarayıcı ve scripts/ altındaki Node betikleri bu dosyayı kullanır.

// Üretim kaynakları. Dizi sırası, haritadaki bantların yukarıdan aşağıya sırasıdır.
// İlk altı renk, koyu zemin (#191919) üzerinde komşu çiftler için renk körlüğü
// denetiminden geçirilmiş sıradadır; sıra değişirse denetim yeniden yapılmalıdır.
// "other" kimlik taşımayan artık sınıftır, bu yüzden nötr gridir.
export const SOURCES = [
  { id: "hydro", color: "#338ced", ink: "#ffffff", tr: "Hidro", en: "Hydro" },
  { id: "gas", color: "#e76624", ink: "#ffffff", tr: "Doğal gaz", en: "Gas" },
  { id: "wind", color: "#00a888", ink: "#ffffff", tr: "Rüzgâr", en: "Wind" },
  { id: "solar", color: "#d28e05", ink: "#ffffff", tr: "Güneş", en: "Solar" },
  { id: "coal", color: "#e24d8b", ink: "#ffffff", tr: "Kömür", en: "Coal" },
  { id: "nuclear", color: "#9887ef", ink: "#ffffff", tr: "Nükleer", en: "Nuclear" },
  { id: "other", color: "#7a7a7a", ink: "#ffffff", tr: "Diğer", en: "Other" },
];

// Haritada veri gösterilen ülkeler: ISO 3166-1 sayısal kodu -> iki harfli kod.
export const ZONES = {
  250: "FR", 276: "DE", 724: "ES", 620: "PT", 380: "IT", 528: "NL", 56: "BE",
  616: "PL", 752: "SE", 578: "NO", 246: "FI", 208: "DK", 40: "AT", 756: "CH",
  203: "CZ", 826: "GB", 372: "IE", 300: "GR", 642: "RO", 100: "BG", 348: "HU",
  703: "SK", 705: "SI", 191: "HR", 233: "EE", 428: "LV", 440: "LT", 792: "TR",
};

export const TEXT = {
  tr: {
    title: "Elektrik Haritası",
    sample: "Örnek veri — gerçek değil",
    map: "Harita",
    table: "Tablo",
    mix: "Üretim karışımı",
    total: "Toplam",
    allZones: (n) => `${n} ülke`,
    country: "Ülke",
    hint: "Bir ülkenin üzerine gelin ya da seçin.",
    legend: "Üretim kaynakları",
    mapLabel: "Ülkelere göre elektrik üretim karışımı haritası",
    boundaries: "Sınırlar: Natural Earth (kamu malı)",
    sampleNote: "Gösterilen değerler örnek olarak üretilmiştir, gerçek ölçüm değildir.",
    dataFrom: "Veri",
    changes: "kaynak türleri yedi sınıfa toplanmıştır",
    collected: "Veri alınma zamanı",
    noData: "Veri yok",
    play: "Oynat",
    pause: "Duraklat",
    timeLabel: "Saat",
    timeZone: "Türkiye saati (UTC+3)",
    night: "Gece tarafı",
    terminator: "Gün doğumu / batımı çizgisi",
    langButton: "EN",
    langLabel: "Switch to English",
  },
  en: {
    title: "Electricity Map",
    sample: "Sample data — not real",
    map: "Map",
    table: "Table",
    mix: "Generation mix",
    total: "Total",
    allZones: (n) => `${n} countries`,
    country: "Country",
    hint: "Hover over or select a country.",
    legend: "Generation sources",
    mapLabel: "Map of electricity generation mix by country",
    boundaries: "Boundaries: Natural Earth (public domain)",
    sampleNote: "Values shown are generated samples, not real measurements.",
    dataFrom: "Data",
    changes: "production types aggregated into seven classes",
    collected: "Data retrieved",
    noData: "No data",
    play: "Play",
    pause: "Pause",
    timeLabel: "Time",
    timeZone: "Türkiye time (UTC+3)",
    night: "Night side",
    terminator: "Sunrise / sunset line",
    langButton: "TR",
    langLabel: "Türkçe'ye geç",
  },
};
