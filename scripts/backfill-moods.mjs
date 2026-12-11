// Run with node --env-file=.env.local scripts/backfill-moods.mjs
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";

import { moodsFromGenres } from "../src/lib/catalog-data.ts";
export { moodsFromGenres, IMDB_TOP_100_MOVIE_IDS, IMDB_TOP_TV_IDS } from "../src/lib/catalog-data.ts";

async function backfill() {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const counts = Object.fromEntries(["imdb_top","aksiyon","hafif","bilimkurgu","gerilim","polisiye","romantik","dram","korku","animasyon","ailece"].map(mood => [mood, 0]));
  const perPlatform = Object.fromEntries(["netflix","prime","disney","max","mubi","gain","tod","tabii"].map(id => [id, 0]));
  const groups = new Map();
  let from = 0;
  while (true) {
    const { data } = await db.from("tr_media_catalog").select("id,tmdb_id,media_type,normalized_genres,vote_average,vote_count,mood_tags,tr_flatrate_providers")
      .order("id").range(from, from + 999).throwOnError();
    if (!data.length) break;
    for (const row of data) {
      const tags = moodsFromGenres(row.normalized_genres ?? [], row.media_type, row.tmdb_id, row.vote_average, row.vote_count);
      if (tags.includes("imdb_top")) {
        for (const platform of row.tr_flatrate_providers ?? []) if (platform in perPlatform) perPlatform[platform]++;
      }
      for (const mood of tags) counts[mood]++;
      const key = JSON.stringify(tags);
      if (key === JSON.stringify(row.mood_tags)) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row.id);
    }
    from += data.length;
  }
  const batch = [];
  for (const [key, ids] of groups) {
    for (let i = 0; i < ids.length; i += 200) {
      batch.push(db.from("tr_media_catalog").update({ mood_tags: JSON.parse(key) })
        .in("id", ids.slice(i, i + 200)).throwOnError());
      if (batch.length === 8) await Promise.all(batch.splice(0));
    }
  }
  await Promise.all(batch);
  console.log(`Processed ${from} catalog rows`);
  console.table(counts);
  console.log("imdb_top by platform");
  console.table(perPlatform);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await backfill();
