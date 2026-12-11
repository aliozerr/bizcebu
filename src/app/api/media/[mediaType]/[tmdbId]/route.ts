import { NextResponse } from "next/server";
import type { MediaDetailsExtra, MediaDetailsResponse } from "@/types/bizcebu";

const maxEntries = 300;
const ttl = 24 * 60 * 60 * 1000;
const cache = new Map<string, { data: MediaDetailsExtra; expiresAt: number }>();
const headers = { "Cache-Control": "public, max-age=3600, s-maxage=86400" };
const noStoreHeaders = { "Cache-Control": "no-store" };
const emptyDetails: MediaDetailsExtra = {
  overviewTr: null,
  director: null,
  cast: [],
  trailerYtKey: null,
  voteAverage: null,
};

type TmdbDetails = {
  overview?: string;
  created_by?: { name: string }[];
  credits?: { crew?: { job: string; name: string }[]; cast?: { name: string }[] };
  videos?: { results?: { site: string; type: string; official?: boolean; key: string; iso_639_1?: string }[] };
  vote_average?: number;
  number_of_seasons?: number;
};

export async function GET(_request: Request, context: { params: Promise<{ mediaType: string; tmdbId: string }> }) {
  const { mediaType, tmdbId } = await context.params;
  const id = Number(tmdbId);
  if ((mediaType !== "movie" && mediaType !== "tv") || !/^\d+$/.test(tmdbId) || !Number.isSafeInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Geçersiz medya türü veya kimliği." }, { status: 400 });
  }

  const cacheKey = `${mediaType}:${id}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json<MediaDetailsResponse>({ details: cached.data, available: true }, { headers });
  }
  cache.delete(cacheKey);

  const key = process.env.TMDB_API_KEY;
  const fallback = mediaType === "tv" ? { ...emptyDetails, seasonCount: null } : emptyDetails;
  const unavailable = () => NextResponse.json<MediaDetailsResponse>({ details: fallback, available: false }, { headers: noStoreHeaders });
  if (!key) return unavailable();

  let details: MediaDetailsExtra;
  try {
    const query = new URLSearchParams({
      api_key: key,
      language: "tr-TR",
      append_to_response: "credits,videos",
      include_video_language: "tr,en",
    });
    const response = await fetch(`https://api.themoviedb.org/3/${mediaType}/${id}?${query}`, {
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!response.ok) return unavailable();

    const data = await response.json() as TmdbDetails;
    const youtube = data.videos?.results?.filter(video => video.site === "YouTube" && video.key) ?? [];
    const trailer = youtube.find(video => video.iso_639_1 === "tr" && video.official && video.type === "Trailer")
      ?? youtube.find(video => video.official && video.type === "Trailer")
      ?? youtube.find(video => video.type === "Trailer")
      ?? youtube[0];
    const crew = data.credits?.crew;
    const director = mediaType === "movie"
      ? crew?.find(person => person.job === "Director")?.name
      : data.created_by?.[0]?.name || crew?.find(person => person.job === "Executive Producer")?.name;
    details = {
      overviewTr: data.overview?.trim() || null,
      director: director || null,
      cast: data.credits?.cast?.map(person => person.name).filter(Boolean).slice(0, 4) ?? [],
      trailerYtKey: trailer?.key ?? null,
      voteAverage: data.vote_average && data.vote_average > 0 ? Math.round(data.vote_average * 10) / 10 : null,
      ...(mediaType === "tv" ? { seasonCount: data.number_of_seasons ?? null } : {}),
    };
  } catch {
    return unavailable();
  }

  if (cache.size >= maxEntries && !cache.has(cacheKey)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(cacheKey, { data: details, expiresAt: Date.now() + ttl });
  return NextResponse.json<MediaDetailsResponse>({ details, available: true }, { headers });
}
