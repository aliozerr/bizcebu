// TMDB_API_KEY=... node scripts/audit-tmdb-tr.mjs > audit.json
// Flatrate availability data via TMDB / JustWatch. Playback needs a TR subscription check.
import { setTimeout as delay } from "node:timers/promises";

const platforms = {
  netflix: { names: ["Netflix"], seeds: [["movie", 508965], ["movie", 387426], ["movie", 426426], ["movie", 492188]] },
  prime: { names: ["Amazon Prime Video"], seeds: [["tv", 67070], ["tv", 108978], ["tv", 106379], ["movie", 416477]] },
  disney: { names: ["Disney Plus", "Disney+"], seeds: [["movie", 2062], ["movie", 150540], ["movie", 10681], ["movie", 354912]] },
  max: { names: ["HBO Max", "Max", "BluTV"], seeds: [["tv", 87108], ["tv", 76331], ["tv", 84958], ["tv", 100088]] },
  mubi: { names: ["MUBI"], seeds: [["movie", 965150], ["movie", 806128], ["movie", 933260], ["movie", 976893]] },
  gain: { names: ["Gain", "GAİN"], networks: ["gain"], seeds: [["tv", 125412], ["tv", 115597], ["tv", 136718], ["tv", 122632]] },
  tod: { names: ["TOD TV", "TOD", "beIN CONNECT"], networks: ["tod", "bein"], seeds: [["tv", 156000], ["tv", 195368], ["tv", 205593], ["tv", 157858]] },
  tabii: { names: ["tabii"], networks: ["tabii", "trt"], seeds: [["tv", 226090], ["tv", 236079], ["tv", 225970], ["tv", 280030]] }
};
const key = process.env.TMDB_API_KEY;
const normalize = name => name.trim().toLocaleLowerCase("tr-TR").replaceAll("ı", "i");

async function request(path, params = {}) {
  const url = new URL("https://api.themoviedb.org/3/" + path);
  url.search = new URLSearchParams({ api_key: key, language: "tr-TR", ...params });
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (res.ok) return res.json();
    if ((res.status !== 429 && res.status < 500) || attempt === 3) throw new Error(path + " HTTP " + res.status);
    await delay(Math.max(1, Number(res.headers.get("retry-after")) || 2 ** attempt) * 1000);
  }
}

async function audit(platform, definition, lists) {
  const names = new Set(definition.names.map(normalize));
  const ids = Object.fromEntries(Object.entries(lists).map(([type, list]) => [type, list
    .filter(p => names.has(normalize(p.provider_name))).map(p => p.provider_id)]));
  const samples = new Map(), networks = new Set();
  function add(type, id, source) {
    if (samples.size < 20 && !samples.has(type + id)) samples.set(type + id, { type, id, source });
  }
  for (const [type, id] of definition.seeds) add(type, id, "editorial_candidate");
  for (const [type, id] of definition.seeds) {
    if (!definition.networks || type !== "tv") continue;
    const detail = await request("tv/" + id);
    for (const n of detail.networks ?? []) {
      if (definition.networks.some(name => normalize(n.name).includes(name))) networks.add(n.id);
    }
  }
  // Interleave films and series, then fill missing provider coverage from original networks.
  for (let page = 1; page <= 3 && samples.size < 20; page++) {
    const found = {};
    for (const type of ["movie", "tv"]) {
      found[type] = ids[type].length ? (await request("discover/" + type, {
        watch_region: "TR", with_watch_monetization_types: "flatrate", with_watch_providers: ids[type].join("|"), page: String(page)
      })).results : [];
    }
    for (let i = 0; i < Math.max(found.movie.length, found.tv.length); i++)
      for (const type of ["movie", "tv"]) if (found[type][i]) add(type, found[type][i].id, "tr_discover");
    if (!found.movie.length && !found.tv.length) break;
  }
  for (let page = 1; networks.size && page <= 5 && samples.size < 20; page++) {
    const rows = (await request("discover/tv", { with_networks: [...networks].join("|"), page: String(page) })).results;
    if (!rows.length) break;
    for (const row of rows) add("tv", row.id, "candidate_network");
  }
  for (const row of samples.values()) {
    const detail = await request(row.type + "/" + row.id, { append_to_response: "watch/providers" });
    const tr = detail["watch/providers"]?.results?.TR;
    row.title = detail.title ?? detail.name;
    row.trFlatrate = (tr?.flatrate ?? []).some(p => ids[row.type].includes(p.provider_id));
    row.trListing = tr?.link ?? null;
    row.playbackVerified = null;
  }
  return {
    platform, requested: 20, sampled: samples.size, providerIds: ids, trFlatrate: [...samples.values()].filter(s => s.trFlatrate).length,
    checkedAt: new Date().toISOString(), samples: [...samples.values()]
  };
}

async function main() {
  if (!key) throw new Error("TMDB_API_KEY gerekli.");
  const lists = {};
  for (const type of ["movie", "tv"]) lists[type] = (await request("watch/providers/" + type, { watch_region: "TR" })).results;
  const results = [];
  for (const [platform, definition] of Object.entries(platforms)) results.push(await audit(platform, definition, lists));
  console.log(JSON.stringify({ region: "TR", attribution: "TMDB / JustWatch", results }, null, 2));
  if (results.some(r => r.sampled < 20)) {
    console.error("Bazı platformlarda 20 farklı aday bulunamadı. Eksik kapsam raporda belirtilmiştir.");
    process.exitCode = 2;
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
