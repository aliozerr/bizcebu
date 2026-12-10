// Run with node --env-file=.env.local scripts/backfill-moods.mjs
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";

const genresByMood = {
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

export function moodsFromGenres(genres) {
  const moods = Object.keys(genresByMood).filter(mood =>
    genresByMood[mood].some(genre => genres.includes(genre)));
  return moods.length ? moods : ["dram"];
}

async function backfill() {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const counts = Object.fromEntries(Object.keys(genresByMood).map(mood => [mood, 0]));
  const groups = new Map();
  let from = 0;
  while (true) {
    const { data } = await db.from("tr_media_catalog").select("id,normalized_genres,mood_tags")
      .order("id").range(from, from + 999).throwOnError();
    if (!data.length) break;
    for (const row of data) {
      const tags = moodsFromGenres(row.normalized_genres ?? []);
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
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await backfill();
