// TMDB TR katalog senkronizasyonu
// Çalıştırma: node --env-file=.env.local scripts/sync-tmdb-catalog.mjs
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { createClient } from "@supabase/supabase-js";

import { moodsFromGenres } from "../src/lib/catalog-data.ts";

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
const CONCURRENCY = 8;
const BATCH_SIZE = 150;
const READ_PAGE_SIZE = 500;
const DETAIL_PARAMS = { append_to_response: "videos", include_video_language: "tr,en" };
const CATALOG_COLUMNS = "id, tmdb_id, media_type, poster_path, tr_flatrate_providers, provider_meta, normalized_genres, vote_average, vote_count, mood_tags";
const table = () => db.from("tr_media_catalog");

// Keşif ayarları: [popüler sayfa sayısı, puana göre sayfa sayısı, en az oy].
const TR_PROVIDERS = {
  netflix: { id: 8, movie: [6, 4, 150], tv: [5, 3, 100] },
  prime: { id: 119, movie: [4, 3, 100], tv: [3, 2, 60] },
  disney: { id: 337, movie: [5, 3, 120], tv: [4, 2, 60] },
  max: { id: 1899, movie: [4, 3, 100], tv: [3, 2, 60] },
  mubi: { id: 11, movie: [4, 3, 40], tv: [1, 0, 15] },
  tod: { id: 1826, movie: [3, 2, 30], tv: [2, 0, 10] },
  tabii: { id: 2235, movie: [2, 0, 1], tv: [2, 0, 1] },
};
const NETWORK_SEEDS = {
  gain: { name: /gain/i, ids: [125412, 115597, 136718, 122632] },
  tabii: { name: /tabii/i, ids: [280030, 226090, 236079, 225970] },
};
const CANDIDATE = { source: "candidate_network", accessType: "limited_curated", verifiedAt: "" };
const mediaKey = (mediaType, id) => `${mediaType}:${id}`;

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


function firstSentence(text) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  const sentence = cleaned.match(/^.{25,220}?[.!?…](?=\s|$)/u)?.[0];
  if (sentence) return sentence;
  if (cleaned.length <= 220) return cleaned;
  const prefix = cleaned.slice(0, 219);
  const wholeWords = prefix.replace(/\s+\S*$/u, "").trimEnd();
  return (wholeWords.length >= 25 ? wholeWords : prefix) + "…";
}

const hasOverview = (text) => typeof text === "string" && text.replace(/\s+/g, " ").trim().length >= 25;
const hasPoster = (path) => typeof path === "string" && /^\/[^/\s]+$/u.test(path);

let nextRequestAt = 0;
let rateLimitedUntil = 0;

async function tmdb(path, params = {}, { allowMissing = false } = {}) {
  const url = new URL("https://api.themoviedb.org/3/" + path);
  url.search = new URLSearchParams({ api_key: TMDB_KEY, language: "tr-TR", ...params });
  for (let attempt = 0; attempt < 4; attempt++) {
    let wait = Math.max(nextRequestAt, rateLimitedUntil) - Date.now();
    while (wait > 0) {
      await delay(wait);
      wait = Math.max(nextRequestAt, rateLimitedUntil) - Date.now();
    }
    nextRequestAt = Date.now() + 30;

    let res;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    } catch (err) {
      if (attempt === 3) throw new Error(`TMDB ${path}: ${err.message}`);
      await delay(1000 * 2 ** attempt);
      continue;
    }
    if (res.ok) return res.json();
    await res.body?.cancel();
    if (res.status === 404 && allowMissing) return null;
    if ((res.status !== 429 && res.status < 500) || attempt === 3) {
      throw new Error(`TMDB ${path} HTTP ${res.status}`);
    }
    const retryAfter = res.headers.get("retry-after");
    const retryMs = (Number(retryAfter) || 2 ** attempt) * 1000;
    if (res.status === 429) {
      rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + retryMs, Date.parse(retryAfter) || 0);
    } else {
      await delay(retryMs);
    }
  }
}

async function mapConcurrent(items, task) {
  const results = [];
  const queue = items.entries();
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    for (const [index, item] of queue) results[index] = await task(item);
  }));
  return results;
}

function* batches(items) {
  for (let start = 0; start < items.length; start += BATCH_SIZE) {
    yield items.slice(start, start + BATCH_SIZE);
  }
}

async function readCatalog(columns) {
  const rows = [];
  let lastId = 0;
  for (;;) {
    const { data, error } = await table().select(columns).gt("id", lastId).order("id").limit(READ_PAGE_SIZE);
    if (error) throw error;
    if (!data.length) return rows;
    rows.push(...data);
    lastId = data.at(-1).id;
  }
}

function trailerKey(videos) {
  const trailers = (videos?.results ?? []).filter(video =>
    video.site === "YouTube" && video.type === "Trailer" && video.official === true &&
    /^[\w-]{11}$/u.test(video.key ?? ""),
  );
  return (trailers.find(video => video.iso_639_1 === "tr") ??
    trailers.find(video => video.iso_639_1 === "en"))?.key ?? null;
}

function runtimeMinutes(mediaType, detail) {
  const runtimes = (detail.episode_run_time ?? []).filter(n => Number.isFinite(n) && n > 0);
  const runtime = mediaType === "movie" ? detail.runtime
    : runtimes.length ? runtimes.reduce((sum, n) => sum + n, 0) / runtimes.length
    : detail.last_episode_to_air?.runtime || detail.next_episode_to_air?.runtime;
  return Number.isFinite(runtime) && runtime > 0 ? Math.min(360, Math.round(runtime)) : null;
}

function findTurkishOverview(detail) {
  const turkish = (detail.translations?.translations ?? []).filter(translation =>
    translation.iso_639_1 === "tr" && hasOverview(translation.data?.overview),
  );
  return (turkish.find(translation => translation.iso_3166_1 === "TR") ?? turkish[0])?.data.overview;
}

function providerSnapshot(watch, previousMeta, candidates) {
  if (!watch?.results) return { providerMeta: { ...candidates, ...previousMeta }, providers: null };

  const retained = Object.entries(previousMeta).filter(([, meta]) =>
    meta.source === "manual_verified" || meta.source === CANDIDATE.source);
  const providerMeta = { ...candidates, ...Object.fromEntries(retained) };
  const flatrateIds = new Set((watch.results.TR?.flatrate ?? []).map(provider => provider.provider_id));
  const providers = Object.keys(TR_PROVIDERS).filter(platform => flatrateIds.has(TR_PROVIDERS[platform].id)).sort();
  for (const platform of providers) {
    if (providerMeta[platform]?.source === "manual_verified") continue;
    const titleUrl = previousMeta[platform]?.titleUrl;
    providerMeta[platform] = {
      source: "tmdb_watch_providers", accessType: "flatrate", verifiedAt: TODAY,
      ...(titleUrl ? { titleUrl } : {}),
    };
  }
  return { providerMeta, providers };
}

function collectDiscovery(discovered, jobs, pages) {
  for (const [index, page] of pages.entries()) {
    const { platform, mediaType, network, params } = jobs[index];
    for (const item of page.results ?? []) {
      const minRating = network || (platform === "tabii" && item.original_language === "tr") ? 0 : 5.2;
      if (!hasPoster(item.poster_path) || !hasOverview(item.overview) || !(item.vote_average >= minRating)) continue;
      if ((item.vote_count ?? 0) < (params["vote_count.gte"] ?? 0)) continue;
      const key = mediaKey(mediaType, item.id);
      let entry = discovered.get(key);
      if (!entry) {
        entry = { mediaType, item, providerMeta: {} };
        discovered.set(key, entry);
      }
      if (network) entry.providerMeta[platform] = CANDIDATE;
    }
  }
}

async function updateProviders(changes) {
  const groups = new Map();
  for (const { id, patch } of changes) {
    const key = JSON.stringify(patch);
    if (!groups.has(key)) groups.set(key, { patch, ids: [] });
    groups.get(key).ids.push(id);
  }
  // Group identical updates so we can PATCH existing rows without sending insert-only columns.
  const jobs = [...groups.values()].flatMap(({ patch, ids }) => [...batches(ids)].map(ids => ({ patch, ids })));
  await mapConcurrent(jobs, async ({ patch, ids }) => {
    const { error } = await table().update({ ...patch, updated_at: new Date().toISOString() }).in("id", ids);
    if (error) throw error;
  });
}

async function main() {
  const existing = await readCatalog(CATALOG_COLUMNS);
  const existingByKey = new Map(existing.map(row => [mediaKey(row.media_type, row.tmdb_id), row]));
  const missingPoster = existing.filter(row => !hasPoster(row.poster_path));
  const seedIds = new Set(Object.values(NETWORK_SEEDS).flatMap(({ ids }) => ids));
  const seedDetails = new Map();

  const enriched = await mapConcurrent(missingPoster, async row => {
    const detail = await tmdb(`${row.media_type}/${row.tmdb_id}`, DETAIL_PARAMS, { allowMissing: true });
    if (row.media_type === "tv" && seedIds.has(row.tmdb_id)) seedDetails.set(row.tmdb_id, detail);
    if (!hasPoster(detail?.poster_path)) return false;
    const { error } = await table().update({
      poster_path: detail.poster_path,
      backdrop_path: detail.backdrop_path || null,
      original_title: detail.original_title || detail.original_name || null,
      original_language: detail.original_language || null,
      vote_average: detail.vote_average ?? 0,
      vote_count: detail.vote_count ?? 0,
      trailer_yt_key: trailerKey(detail.videos),
      updated_at: new Date().toISOString(),
    }).eq("id", row.id);
    if (error) throw error;
    row.vote_average = detail.vote_average ?? 0;
    row.vote_count = detail.vote_count ?? 0;
    return true;
  });

  // Network IDs require a seed lookup even when its catalog row already has a poster.
  await mapConcurrent([...seedIds].filter(id => !seedDetails.has(id)), async id => {
    seedDetails.set(id, await tmdb(`tv/${id}`, {}, { allowMissing: true }));
  });

  const jobs = [];
  for (const [platform, config] of Object.entries(TR_PROVIDERS)) {
    for (const mediaType of ["movie", "tv"]) {
      const [popular, topRated, minVotes] = config[mediaType];
      for (const [sort, pages] of [["popularity.desc", popular], ["vote_average.desc", topRated]]) {
        for (let page = 1; page <= pages; page++) {
          jobs.push({
            platform, mediaType, params: {
              watch_region: "TR", with_watch_monetization_types: "flatrate",
              with_watch_providers: config.id, sort_by: sort, "vote_count.gte": minVotes,
              "vote_average.gte": platform === "tabii" ? 0 : 5.2, page,
            },
          });
        }
      }
    }
  }
  for (const [platform, { name, ids }] of Object.entries(NETWORK_SEEDS)) {
    const networkIds = new Set(ids.flatMap(id => (seedDetails.get(id)?.networks ?? [])
      .filter(network => Number.isInteger(network.id) &&
        name.test(network.name?.normalize("NFKD").replace(/\p{M}/gu, "")))
      .map(network => network.id)));
    if (!networkIds.size) console.warn(`TMDB ağ kimliği bulunamadı: ${platform}`);
    for (const id of networkIds) {
      for (let page = 1; page <= 3; page++) {
        jobs.push({ platform, mediaType: "tv", network: true, params: {
          with_networks: id, with_original_language: "tr", sort_by: "popularity.desc", page,
        } });
      }
    }
  }

  const pages = await mapConcurrent(jobs, ({ mediaType, params }) =>
    tmdb(`discover/${mediaType}`, { include_adult: "false", ...params }));
  const discovered = new Map();
  collectDiscovery(discovered, jobs, pages);

  const newEntries = [...discovered].filter(([key]) => !existingByKey.has(key)).map(([, entry]) => entry);
  const changes = (await mapConcurrent(existing, async row => {
    const entry = discovered.get(mediaKey(row.media_type, row.tmdb_id));
    let watch;
    try {
      watch = await tmdb(`${row.media_type}/${row.tmdb_id}/watch/providers`, {}, { allowMissing: true });
    } catch (err) {
      console.warn(`Platform verisi yenilenemedi (${row.media_type}/${row.tmdb_id}):`, err.message);
    }
    const { providerMeta, providers } = providerSnapshot(watch, row.provider_meta ?? {}, entry?.providerMeta ?? {});
    const nextProviders = providers ?? row.tr_flatrate_providers.filter(platform => providerMeta[platform]?.source !== CANDIDATE.source);
    const patch = {};
    if (!isDeepStrictEqual(nextProviders, row.tr_flatrate_providers)) patch.tr_flatrate_providers = nextProviders;
    if (!isDeepStrictEqual(providerMeta, row.provider_meta)) patch.provider_meta = providerMeta;
    const average = entry?.item.vote_average ?? row.vote_average;
    const votes = entry?.item.vote_count ?? row.vote_count;
    if (average !== row.vote_average || votes !== row.vote_count) {
      Object.assign(patch, { vote_average: average, vote_count: votes });
    }
    const tags = moodsFromGenres(row.normalized_genres ?? [], row.media_type, row.tmdb_id);
    if (!isDeepStrictEqual(tags, row.mood_tags)) patch.mood_tags = tags;
    return Object.keys(patch).length ? { id: row.id, patch } : null;
  })).filter(Boolean);
  await updateProviders(changes);
  console.log(`Keşif: ${jobs.length} sorgu, ${discovered.size} aday, ${newEntries.length} yeni aday.`);

  let newlyUpserted = 0;
  let rejectedDetails = 0;
  for (const batch of batches(newEntries)) {
    const details = await mapConcurrent(batch, async ({ mediaType, item, providerMeta: candidates }) => {
      let detail = null;
      try {
        detail = await tmdb(`${mediaType}/${item.id}`, {
          ...DETAIL_PARAMS,
          // A localized discovery result alone doesn't prove a Turkish translation exists.
          append_to_response: "videos,translations,watch/providers",
        }, { allowMissing: true });
      } catch (err) {
        console.warn(`Detay atlandı (${mediaType}/${item.id}):`, err.message);
        return null;
      }
      const overview = detail && findTurkishOverview(detail);
      if (!overview) return null;

      const { providerMeta, providers } = providerSnapshot(detail["watch/providers"], {}, candidates);
      if (!providers || (!providers.length && !Object.keys(providerMeta).length)) return null;

      const genreIds = item.genre_ids ?? [];
      const genres = genreIds.map(id => GENRE_TR[id]).filter(Boolean);
      return {
        id: item.id * 2 + Number(mediaType === "tv"),
        tmdb_id: item.id,
        media_type: mediaType,
        title_tr: (item.title || item.name || detail.title || detail.name || "Adsız").trim(),
        original_title: item.original_title || item.original_name || null,
        overview_tr: firstSentence(overview),
        poster_path: item.poster_path,
        backdrop_path: item.backdrop_path || null,
        release_year: Number((item.release_date || item.first_air_date || "").slice(0, 4)) || null,
        runtime_minutes: runtimeMinutes(mediaType, detail),
        vote_average: item.vote_average,
        vote_count: item.vote_count ?? 0,
        original_language: item.original_language || null,
        normalized_genres: genres.length ? genres : ["Dram"],
        mood_tags: moodsFromGenres(genres, mediaType, item.id),
        tr_flatrate_providers: providers,
        provider_meta: providerMeta,
        poster_theme: THEMES[Math.abs(item.id) % THEMES.length],
        trailer_yt_key: trailerKey(detail.videos),
        updated_at: new Date().toISOString(),
      };
    });
    const rows = details.filter(Boolean);
    rejectedDetails += details.length - rows.length;
    if (!rows.length) continue;
    const { count, error } = await table().upsert(rows, {
      onConflict: "tmdb_id,media_type", ignoreDuplicates: true, count: "exact",
    });
    if (error) throw error;
    newlyUpserted += count ?? rows.length;
  }

  const catalog = await readCatalog("id, poster_path, tr_flatrate_providers");
  const perPlatform = Object.fromEntries(["netflix", "prime", "disney", "max", "mubi", "gain", "tod", "tabii"]
    .map(platform => [platform, catalog.filter(row => row.tr_flatrate_providers?.includes(platform)).length]));
  console.log(JSON.stringify({
    enrichedSeeds: enriched.filter(Boolean).length,
    updatedCatalogRows: changes.length,
    newlyUpserted,
    rejectedDetails,
    totalCatalogRows: catalog.length,
    rowsWithRealPoster: catalog.filter(row => hasPoster(row.poster_path)).length,
    perPlatform,
  }));
}

await main();
