import type { CatalogItem, MoodId, PosterTheme, ProviderId } from "../types/bizcebu";

export const IMDB_TOP_100_MOVIE_IDS = new Set([
  278, 238, 155, 240, 389, 424, 122, 680, 120, 429, 13, 121, 550, 27205, 1891, 603,
  769, 157336, 510, 807, 346, 1585, 274, 857, 598, 637, 497, 11, 280, 105, 129, 423,
  101, 496243, 98, 8587, 73, 244786, 1124, 12477, 1422, 77338, 335, 11216, 348, 567,
  797, 28, 77, 68718, 10681, 582, 599, 975, 299536, 694, 103, 324857, 670, 629, 19404,
  4935, 128, 185, 539, 14, 207, 106646, 11324, 372058, 354912, 508965, 2062, 311, 1892,
  641, 745, 489, 16869, 500, 62, 687163, 49026, 150540, 862, 808, 9806, 634649, 693134,
  872585, 475557, 299534, 37165, 197, 120467, 426426, 24, 14160, 12, 194,
]);
export const IMDB_TOP_100_TV_IDS = new Set([
  1396, 87108, 1398, 1438, 1399, 60059, 76331, 67070, 100088, 94605, 19885, 2316, 1668,
  66732, 1408, 4613, 246, 60625, 46648, 60574, 70523, 42009, 62560, 63351, 1429,
]);
export { IMDB_TOP_100_TV_IDS as IMDB_TOP_TV_IDS };

const genresByMood: Record<Exclude<MoodId, "imdb_top">, string[]> = {
  hafif: ["Komedi", "Kara komedi", "Romantik komedi"],
  aksiyon: ["Aksiyon", "Macera"],
  bilimkurgu: ["Bilimkurgu", "Fantastik"],
  gerilim: ["Gerilim", "Gizem"],
  polisiye: ["Polisiye"],
  romantik: ["Romantik", "Romantik komedi"],
  dram: ["Dram", "Tarih", "Savaş", "Belgesel", "Politik", "Müzik"],
  korku: ["Korku"],
  animasyon: ["Animasyon"],
  ailece: ["Aile", "Çocuk", "Animasyon"],
};

export function moodsFromGenres(genres: string[], mediaType?: string, tmdbId?: number, _average = 0, _votes = 0): MoodId[] {
  const moods: MoodId[] = (Object.keys(genresByMood) as (keyof typeof genresByMood)[]).filter(mood =>
    genresByMood[mood].some(genre => genres.includes(genre)));
  const curated = mediaType && tmdbId !== undefined ? curatedSeedMoods.get(`${mediaType}:${tmdbId}`) : undefined;
  if (curated && !moods.includes(curated)) moods.push(curated);
  if (!moods.length) moods.push("dram");
  const top = tmdbId !== undefined && (mediaType === "tv" ? IMDB_TOP_100_TV_IDS.has(tmdbId)
    : mediaType === "movie" && IMDB_TOP_100_MOVIE_IDS.has(tmdbId));
  return top ? ["imdb_top", ...moods] : moods;
}

type Entry = [
  provider: ProviderId, type: "movie" | "tv", tmdb: number, title: string,
  year: number, minutes: number, genre: string, mood: MoodId, overview: string, titleUrl?: string
];

// Film süreleri ve diziler için temsilî bölüm süreleri (bölümler değişebilir).
const entries: Entry[] = [
  ["netflix", "movie", 508965, "Klaus: Sihirli Plan", 2019, 96, "Animasyon", "ailece", "Kuzeyde birbirine küsmüş iki ailenin çocukları, bir postacıyla oyuncak ustasının mektupla başlattığı oyuna katılır.", "https://www.netflix.com/tr/title/80183187"],
  ["prime", "tv", 67070, "Fleabag", 2016, 25, "Komedi", "dram", "Londra’da bir kafe işleten genç kadın, en yakın arkadaşının yokluğunda ailesiyle aynı sofraya oturmaya çalışır.", "https://www.primevideo.com/-/tr/detail/0KLDQ95VOTVJK5RDLY84KX3SI0"],
  ["disney", "movie", 2062, "Ratatuy", 2007, 111, "Animasyon", "ailece", "Paris’te aşçı olmak isteyen fare Remy, yemek yapmayı bilmeyen bir mutfak çalışanını şapkasının altından yönetir.", "https://www.disneyplus.com/tr-tr/browse/entity-ab7c4e29-04f1-46dd-931a-d43be1ce0f8c"],
  ["max", "tv", 87108, "Çernobil", 2019, 65, "Tarih", "dram", "Bir nükleer fizikçi ve bir hükümet görevlisi, reaktör patlamasının ardından yayılan radyasyonu durdurmaya çalışır.", "https://www.hbomax.com/tr/tr/show/396999a6-3fff-4af3-802b-10c46d10deff"],
  ["mubi", "movie", 965150, "Güneş Sonrası", 2022, 102, "Dram", "dram", "Sophie, çocukken babasıyla Türkiye’de geçirdiği yaz tatilinin kamera kayıtlarına yıllar sonra yeniden bakar.", "https://mubi.com/tr/tr/films/aftersun"],
  ["gain", "tv", 125412, "Ayak İşleri", 2021, 30, "Komedi", "hafif", "Patronlarının ufak işlerini üstlenen Vedat ile Evren, her görevde mesleki tecrübe ile kitap bilgisini karşı karşıya getirir."],
  ["tod", "tv", 205593, "Var Bunlar", 2022, 21, "Komedi", "hafif", "Her bölümde başka karakterler, evlilikten arkadaşlığa gündelik ilişkilerdeki küçük anlaşmazlıkları içinden çıkılmaz hâle getirir."],
  ["tabii", "tv", 280030, "Gassal", 2024, 36, "Kara komedi", "dram", "Ölüleri yıkayan Baki, kendi cenazesini kimin yıkayacağını düşününce hayatına birini almak için harekete geçer.", "https://www.tabii.com/tr/detail/438813/gassal"],
  ["netflix", "movie", 426426, "Roma", 2018, 135, "Dram", "dram", "1970’lerin Meksiko’sunda ev işçisi Cleo, çalıştığı ailenin dağılmaya başladığı günlerde hamile olduğunu öğrenir."],
  ["prime", "movie", 416477, "Aşk Denen Hastalık", 2017, 120, "Romantik komedi", "romantik", "Emily komaya girince komedyen Kumail hastanede onun anne babasıyla tanışır ve ilişkilerini ailesinden niçin sakladığını sorgular."],
  ["disney", "movie", 354912, "Coco", 2017, 105, "Animasyon", "ailece", "Ailesindeki müzik yasağını kırmak isteyen Miguel, Ölüler Diyarı’nda hayranı olduğu şarkıcının izini sürer.", "https://www.disneyplus.com/tr-tr/browse/entity-ce1ccdca-f468-4960-b67c-026b01ba42ab"],
  ["max", "tv", 76331, "Succession", 2018, 64, "Dram", "dram", "Medya patronu Logan Roy’un sağlığı bozulunca dört çocuğu şirketin yönetimini ele geçirmek için ittifak kurar.", "https://www.hbomax.com/tr/tr/show/a8484031-f244-4661-9fb7-0932bd1ba872"],
  ["mubi", "movie", 933260, "Cevher", 2024, 141, "Korku", "gerilim", "Televizyon programından kovulan Elisabeth, kendisinin genç bir bedenini üreten deneysel bir maddeyi kullanır.", "https://mubi.com/tr/tr/films/the-substance"],
  ["gain", "tv", 122632, "Metot", 2021, 30, "Gerilim", "gerilim", "Aynı işe başvuran dört aday, kapalı bir odada birbirlerini elemelerini isteyen bir mülakatla karşılaşır."],
  ["tod", "tv", 157858, "Hayaller ve Hayatlar", 2022, 45, "Dram", "dram", "İstanbul’un aynı mahallesinde büyüyen dört kadın, arkadaşlarının şüpheli ölümünün ardından sakladıkları sırlarla yüzleşir."],
  ["tabii", "tv", 226090, "Hür", 2023, 48, "Aksiyon", "gerilim", "Türk Hava Kuvvetlerinin özel filosuna seçilen pilotlar, Ege üzerinde zorlu bir göreve birlikte hazırlanır.", "https://www.tabii.com/tr/detail/154520/hur"],
  ["netflix", "movie", 492188, "Evlilik Hikâyesi", 2019, 137, "Dram", "dram", "Bir tiyatro yönetmeniyle oyuncu eşi, boşanırken oğullarının New York’ta mı Los Angeles’ta mı yaşayacağına karar vermeye çalışır."],
  ["prime", "tv", 108978, "Reacher", 2022, 48, "Polisiye", "gerilim", "Georgia’da bir kasabadan geçerken cinayetle suçlanan eski asker Jack Reacher, kurbanın kimliğini öğrenince soruşturmaya katılır."],
  ["disney", "movie", 10681, "VOL·İ", 2008, 98, "Animasyon", "ailece", "Çöplerle kaplı Dünya’da tek başına çalışan bir robot, bulduğu son bitkiyi inceleyen EVE’in peşinden uzaya çıkar."],
  ["max", "tv", 100088, "The Last of Us", 2023, 57, "Macera", "gerilim", "Joel, salgının ardından karantinaya alınan Boston’dan Ellie’yi çıkarıp ülkenin öbür ucuna götürmeyi kabul eder.", "https://www.hbomax.com/tr/tr/show/93ba22b1-833e-47ba-ae94-8ee7b9eefa9a"],
  ["mubi", "movie", 806128, "Ayrılma Kararı", 2022, 138, "Polisiye", "romantik", "Bir dağcının ölümünü araştıran dedektif, baş şüpheli olan dul eşini izlerken ona yakınlaşır.", "https://mubi.com/tr/tr/films/decision-to-leave"],
  ["gain", "tv", 115597, "10 Bin Adım", 2020, 11, "Komedi", "hafif", "Eski sevgililer Ezgi ile Memet, günde on bin adım atmak için buluşup yürürken geçmişlerinin hesabını tutar."],
  ["tod", "tv", 156000, "Erkek Severse", 2022, 45, "Romantik komedi", "romantik", "İki çocuğunu büyüten Zeynep’in iş arayışı, onu girişimci Kenan’la aynı şirkette buluşturur."],
  ["tabii", "tv", 225970, "Mevlânâ Celâleddîn-i Rûmî", 2023, 65, "Tarih", "dram", "Moğol tehdidi altındaki Konya’da ders veren Mevlânâ’nın hayatı, Şems’le karşılaşmasıyla değişir.", "https://www.tabii.com/tr/detail/154554/mevlana-celaleddin-i-rumi"],
  ["netflix", "movie", 387426, "Okja", 2017, 122, "Macera", "dram", "Dağ köyünde büyüttüğü dev hayvanı bir şirket tarafından götürülen Mija, onu kurtarmak için Seul’e gider.", "https://www.netflix.com/tr/title/80091936"],
  ["prime", "tv", 106379, "Fallout", 2024, 57, "Bilimkurgu", "gerilim", "Yeraltı sığınağından ilk kez dışarı çıkan Lucy, kaçırılan babasını nükleer savaşın harabeye çevirdiği Kaliforniya’da arar."],
  ["disney", "movie", 150540, "Ters Yüz", 2015, 95, "Animasyon", "ailece", "Riley yeni bir şehre taşındığında zihnindeki Neşe ile Üzüntü, kaybolan çekirdek anıları kumanda merkezine taşımaya çalışır."],
  ["max", "tv", 84958, "Mare of Easttown", 2021, 60, "Polisiye", "gerilim", "Pensilvanya’da bir dedektif, oğlunun yasını tutarken küçük kasabasında genç bir annenin öldürülmesini araştırır.", "https://www.hbomax.com/tr/tr/show/c1517b80-50ab-4733-8208-ae2c2765c0e7"],
  ["mubi", "movie", 976893, "Mükemmel Günler", 2023, 124, "Dram", "dram", "Tokyo’da umumi tuvaletleri temizleyen Hirayama’nın kasetler ve fotoğraflarla örülü düzeni, yeğeninin gelişiyle değişir."],
  ["gain", "tv", 136718, "Hamlet", 2021, 41, "Dram", "dram", "Büyükada’da faytoncuların başı öldürülünce kızı Hazar, amcasının babasının ölümündeki payını araştırır."],
  ["tod", "tv", 195368, "Nasıl Fenomen Oldum", 2022, 25, "Komedi", "hafif", "Babasının işleri bozulunca lüks yaşamını kaybeden Ala, sosyal medya üzerinden yeniden para kazanmak için takipçi toplamaya başlar."],
  ["tabii", "tv", 236079, "Kuzgun: Dipsiz Karanlık", 2023, 55, "Polisiye", "gerilim", "İnzivaya çekilen eski cinayet amiri Mehmet, birbirine aynı sembolle bağlanan cinayetleri çözmek üzere göreve çağrılır.", "https://www.tabii.com/tr/detail/191180/kuzgun-dipsiz-karanlik"],
];

const curatedSeedMoods = new Map<string, MoodId>(
  entries.map(([, mediaType, tmdbId, , , , , mood]) => [`${mediaType}:${tmdbId}`, mood])
);

const themes: PosterTheme[] = [
  { bg: "#43222f", accent: "#e2bfc4", ink: "#faeee9", motif: "window" },
  { bg: "#283538", accent: "#b4d2ca", ink: "#fbefdf", motif: "coast" },
  { bg: "#3b3026", accent: "#e2b681", ink: "#fcf3db", motif: "city" },
  { bg: "#242740", accent: "#abafd4", ink: "#efeefa", motif: "observatory" },
  { bg: "#3d3b2b", accent: "#d8ce95", ink: "#faf2d5", motif: "horizon" },
  { bg: "#543134", accent: "#e5a39c", ink: "#fff4e8", motif: "staircase" },
  { bg: "#273949", accent: "#9dc8de", ink: "#eef5fa", motif: "manor" },
  { bg: "#4e3528", accent: "#e4b38b", ink: "#fff2dd", motif: "desert" },
];

export const catalog: CatalogItem[] = entries.map(([provider, mediaType, tmdbId, titleTr, releaseYear, runtimeMinutes, genre, mood, overviewTr, titleUrl], i) => {
  // TOD entries cross-checked on JustWatch TR. Network-only candidates carry no verification timestamp.
  const verified = Boolean(titleUrl) || provider === "tod" || [426426, 492188, 416477, 108978, 106379, 10681, 150540, 976893].includes(tmdbId);
  return {
    id: tmdbId * 2 + Number(mediaType === "tv"), tmdbId, mediaType, titleTr, releaseYear, runtimeMinutes,
    overviewTr, normalizedGenres: [genre], moodTags: [...new Set([mood, ...moodsFromGenres([genre], mediaType, tmdbId)])], voteAverage: 0,
    providers: [provider], posterTheme: themes[(i + Math.floor(i / 8)) % themes.length],
    providerMeta: {
      [provider]: {
        source: verified ? "manual_verified" : "candidate_network",
        accessType: "limited_curated", verifiedAt: verified ? "2026-12-09" : "", titleUrl
      }
    }
  };
});
