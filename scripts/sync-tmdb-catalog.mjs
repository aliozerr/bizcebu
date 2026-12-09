// TMDB TR katalog senkronizasyonu (32 kuratörlü tohum + 7 TR platformundan doğrulanmış yapımlar)
// Çalıştırma: node --env-file=.env.local scripts/sync-tmdb-catalog.mjs
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";

const TMDB_KEY = process.env.TMDB_API_KEY;
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!TMDB_KEY || !SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Eksik ortam değişkeni: TMDB_API_KEY, NEXT_PUBLIC_SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY gerekli.");
  process.exit(1);
}

const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TODAY = new Date().toISOString().slice(0, 10);

// Gün 1-2 denetimiyle doğrulanan TMDB TR flatrate provider ID'leri
const TR_PROVIDERS = {
  netflix: { id: 8, accessType: "verified_tmdb", perType: 12 },
  prime: { id: 119, accessType: "verified_tmdb", perType: 12 },
  disney: { id: 337, accessType: "verified_tmdb", perType: 12 },
  max: { id: 1899, accessType: "verified_tmdb", perType: 12 },
  mubi: { id: 11, accessType: "verified_tmdb", perType: 10 },
  tod: { id: 1826, accessType: "verified_tmdb", perType: 8 },
  tabii: { id: 2235, accessType: "limited_curated", perType: 6 },
};

const GENRE_TR = {
  28: "Aksiyon", 12: "Macera", 16: "Animasyon", 35: "Komedi", 80: "Polisiye",
  99: "Belgesel", 18: "Dram", 10751: "Aile", 14: "Fantastik", 36: "Tarih",
  27: "Korku", 10402: "Müzik", 9648: "Gizem", 10749: "Romantik", 878: "Bilimkurgu",
  53: "Gerilim", 10752: "Savaş", 37: "Western", 10759: "Aksiyon", 10762: "Çocuk",
  10765: "Bilimkurgu", 10768: "Politik",
};

const THEMES = [
  { bg: "#43222f", accent: "#e2bfc4", ink: "#faeee9", motif: "window" },
  { bg: "#283538", accent: "#b4d2ca", ink: "#fbefdf", motif: "coast" },
  { bg: "#3b3026", accent: "#e2b681", ink: "#fcf3db", motif: "city" },
  { bg: "#242740", accent: "#abafd4", ink: "#efeefa", motif: "observatory" },
  { bg: "#3d3b2b", accent: "#d8ce95", ink: "#faf2d5", motif: "horizon" },
  { bg: "#543134", accent: "#e5a39c", ink: "#fff4e8", motif: "staircase" },
  { bg: "#273949", accent: "#9dc8de", ink: "#eef5fa", motif: "manor" },
  { bg: "#4e3528", accent: "#e4b38b", ink: "#fff2dd", motif: "desert" },
];

function deriveMoods(genreIds) {
  const s = new Set(genreIds);
  const moods = new Set();
  if (s.has(35)) moods.add("hafif");
  if (s.has(53) || s.has(27) || s.has(80) || s.has(9648) || s.has(28) || s.has(10759)) moods.add("gerilim");
  if (s.has(10749)) moods.add("romantik");
  if (s.has(18) || s.has(36) || s.has(10752) || s.has(99)) moods.add("dram");
  if (s.has(16) || s.has(10751) || s.has(10762) || s.has(12) || s.has(14)) moods.add("ailece");
  if (moods.size === 0) moods.add("dram");
  return [...moods];
}

function firstSentence(text) {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const m = cleaned.match(/^.{25,210}?[.!?](?=\s|$)/);
  return m ? m[0] : cleaned.slice(0, 210);
}

async function tmdb(path, params = {}) {
  const url = new URL("https://api.themoviedb.org/3/" + path);
  url.search = new URLSearchParams({ api_key: TMDB_KEY, language: "tr-TR", ...params });
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (res.ok) return res.json();
    if ((res.status !== 429 && res.status < 500) || attempt === 3) {
      throw new Error(`TMDB ${path} HTTP ${res.status}`);
    }
    await delay(Math.max(1, Number(res.headers.get("retry-after")) || 2 ** attempt) * 1000);
  }
}

function extractYoutubeKey(videos) {
  const list = videos?.results ?? [];
  const yt = list.find((v) => v.site === "YouTube" && v.type === "Trailer" && v.official)
    ?? list.find((v) => v.site === "YouTube" && v.type === "Trailer")
    ?? list.find((v) => v.site === "YouTube");
  return yt?.key ? String(yt.key).slice(0, 24) : null;
}

function extractRuntime(mediaType, detail) {
  if (mediaType === "movie") return Number(detail.runtime) || 105;
  const arr = Array.isArray(detail.episode_run_time) ? detail.episode_run_time.filter((n) => n > 0) : [];
  if (arr.length) return Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  return Number(detail.last_episode_to_air?.runtime) || Number(detail.next_episode_to_air?.runtime) || 45;
}

// 1. Mevcut Supabase satırlarını gerçek TMDB afiş ve puanlarıyla zenginleştir
const { data: existingRows, error: existingErr } = await db
  .from("tr_media_catalog")
  .select("id, tmdb_id, media_type, title_tr, overview_tr, tr_flatrate_providers, provider_meta, poster_theme");
if (existingErr) throw existingErr;

console.log(`Mevcut ${existingRows.length} kayıt TMDB ile zenginleştiriliyor...`);
const existingByKey = new Map(existingRows.map((r) => [`${r.media_type}:${r.tmdb_id}`, r]));

let enrichedCount = 0;
for (const row of existingRows) {
  try {
    const detail = await tmdb(`${row.media_type}/${row.tmdb_id}`, {
      append_to_response: "videos,watch/providers",
    });
    const patch = {
      poster_path: detail.poster_path || null,
      backdrop_path: detail.backdrop_path || null,
      original_title: detail.original_title || detail.original_name || null,
      original_language: detail.original_language ? String(detail.original_language).slice(0, 8) : null,
      vote_average: Number(detail.vote_average || 0).toFixed(1),
      vote_count: Number(detail.vote_count || 0),
      trailer_yt_key: extractYoutubeKey(detail.videos),
      updated_at: new Date().toISOString(),
    };
    const { error } = await db.from("tr_media_catalog").update(patch).eq("id", row.id);
    if (error) throw error;
    enrichedCount++;
  } catch (err) {
    console.warn(`Zenginleştirme atlandı (${row.media_type}/${row.tmdb_id}):`, err.message);
  }
}
console.log(`Mevcut tohum kayıtlarından ${enrichedCount}/${existingRows.length} tanesi gerçek TMDB verisiyle güncellendi.`);

// 2. 7 TMDB-destekli TR platformundan popüler + Türkçe özetli + afişli yapımları çek
const discovered = new Map();

for (const [platform, cfg] of Object.entries(TR_PROVIDERS)) {
  for (const mediaType of ["movie", "tv"]) {
    try {
      const minVotes = platform === "tabii" || platform === "tod" ? 15 : platform === "mubi" ? 40 : 120;
      const res = await tmdb(`discover/${mediaType}`, {
        watch_region: "TR",
        with_watch_monetization_types: "flatrate",
        with_watch_providers: String(cfg.id),
        sort_by: "popularity.desc",
        "vote_count.gte": String(minVotes),
        include_adult: "false",
        page: "1",
      });
      const items = (res.results ?? []).filter(
        (it) => it.poster_path && typeof it.overview === "string" && it.overview.trim().length >= 25,
      );
      let added = 0;
      for (const it of items) {
        if (added >= cfg.perType) break;
        const key = `${mediaType}:${it.id}`;
        if (!discovered.has(key)) {
          discovered.set(key, {
            mediaType,
            tmdbId: it.id,
            titleTr: (it.title || it.name || "").trim(),
            originalTitle: (it.original_title || it.original_name || "").trim(),
            overviewTr: firstSentence(it.overview),
            posterPath: it.poster_path,
            backdropPath: it.backdrop_path || null,
            releaseYear: Number((it.release_date || it.first_air_date || "").slice(0, 4)) || 2020,
            voteAverage: Number(it.vote_average || 0),
            voteCount: Number(it.vote_count || 0),
            originalLanguage: (it.original_language || "").slice(0, 8),
            genreIds: Array.isArray(it.genre_ids) ? it.genre_ids : [],
            providers: new Set(),
            providerMeta: {},
          });
        }
        const entry = discovered.get(key);
        entry.providers.add(platform);
        entry.providerMeta[platform] = {
          source: "tmdb_flatrate",
          accessType: cfg.accessType,
          verifiedAt: TODAY,
        };
        added++;
      }
      console.log(`Keşif [${platform}/${mediaType}]: ${added} yapım`);
    } catch (err) {
      console.warn(`Keşif hatası [${platform}/${mediaType}]:`, err.message);
    }
  }
}

// 3. Yeni bulunan yapımların süre + fragman detayını çek ve Supabase'e upsert et
const rowsToUpsert = [];
let idx = 0;

for (const [key, entry] of discovered.entries()) {
  const existing = existingByKey.get(key);
  if (existing) {
    // Mevcut kuratörlü tohumun yeni TR platformlarını ekle ama el yapımı Türkçe özeti koru
    const mergedProviders = [...new Set([...(existing.tr_flatrate_providers || []), ...entry.providers])];
    const mergedMeta = { ...(existing.provider_meta || {}) };
    for (const [p, meta] of Object.entries(entry.providerMeta)) {
      if (!mergedMeta[p]) mergedMeta[p] = meta;
    }
    await db
      .from("tr_media_catalog")
      .update({ tr_flatrate_providers: mergedProviders, provider_meta: mergedMeta, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    continue;
  }

  try {
    const detail = await tmdb(`${entry.mediaType}/${entry.tmdbId}`, { append_to_response: "videos" });
    const runtimeMinutes = extractRuntime(entry.mediaType, detail);
    const genres = entry.genreIds.map((g) => GENRE_TR[g]).filter(Boolean);
    const id = entry.tmdbId * 2 + Number(entry.mediaType === "tv");
    rowsToUpsert.push({
      id,
      tmdb_id: entry.tmdbId,
      media_type: entry.mediaType,
      title_tr: entry.titleTr || detail.title || detail.name || "Adsız",
      original_title: entry.originalTitle || null,
      overview_tr: entry.overviewTr,
      poster_path: entry.posterPath,
      backdrop_path: entry.backdropPath,
      release_year: entry.releaseYear,
      runtime_minutes: Math.max(5, Math.min(360, runtimeMinutes)),
      vote_average: Number(entry.voteAverage.toFixed(1)),
      vote_count: entry.voteCount,
      original_language: entry.originalLanguage || null,
      normalized_genres: genres.length ? genres.slice(0, 3) : ["Dram"],
      mood_tags: deriveMoods(entry.genreIds),
      tr_flatrate_providers: [...entry.providers],
      provider_meta: entry.providerMeta,
      poster_theme: THEMES[idx++ % THEMES.length],
      trailer_yt_key: extractYoutubeKey(detail.videos),
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.warn(`Detay atlandı (${key}):`, err.message);
  }
}

if (rowsToUpsert.length) {
  const { error: upsertErr } = await db
    .from("tr_media_catalog")
    .upsert(rowsToUpsert, { onConflict: "tmdb_id,media_type" });
  if (upsertErr) throw upsertErr;
}

const { count: totalCount } = await db
  .from("tr_media_catalog")
  .select("id", { count: "exact", head: true });

const { count: withPosterCount } = await db
  .from("tr_media_catalog")
  .select("id", { count: "exact", head: true })
  .not("poster_path", "is", null);

console.log(
  "SENKRON TAMAMLANDI:",
  JSON.stringify({
    enrichedSeeds: enrichedCount,
    newlyUpserted: rowsToUpsert.length,
    totalCatalogRows: totalCount,
    rowsWithRealPoster: withPosterCount,
  }),
);
