export type ProviderId =
  | "netflix"
  | "prime"
  | "disney"
  | "max"
  | "mubi"
  | "gain"
  | "tod"
  | "tabii";

export type MediaFormat = "movie" | "tv" | "both";

export type MoodId =
  | "imdb_top"
  | "hafif"
  | "aksiyon"
  | "bilimkurgu"
  | "gerilim"
  | "polisiye"
  | "romantik"
  | "dram"
  | "korku"
  | "animasyon"
  | "ailece";

export type AvatarId =
  | "kedi"
  | "kopek"
  | "tilki"
  | "panda"
  | "baykus"
  | "robot"
  | "uzayli"
  | "hayalet"
  | "aslan"
  | "ejderha"
  | "ayi"
  | "koala"
  | "tavsan"
  | "ahtapot"
  | "kopekbaligi"
  | "tekboynuz"
  | "dinozor"
  | "kurukafa";

export type LegacyAvatarId =
  | "hilal"
  | "yildiz"
  | "plak"
  | "fincan"
  | "gozluk"
  | "cicek";

export type AnyAvatarId = AvatarId | LegacyAvatarId;

export type DeckSize = 32 | 64 | 128 | 256;
export type GroupSize = 2 | 3 | 4 | 5 | 6;

export const DECK_SIZE_OPTIONS: readonly DeckSize[] = [32, 64, 128, 256] as const;
export const DEFAULT_DECK_SIZE: DeckSize = 64;
export const GROUP_SIZE_OPTIONS: readonly GroupSize[] = [2, 3, 4, 5, 6] as const;
export const DEFAULT_GROUP_SIZE: GroupSize = 2;

export const AVATAR_OPTIONS: readonly { id: AvatarId; label: string }[] = [
  { id: "kedi", label: "Kedi" },
  { id: "kopek", label: "Köpek" },
  { id: "tilki", label: "Tilki" },
  { id: "panda", label: "Panda" },
  { id: "baykus", label: "Baykuş" },
  { id: "robot", label: "Robot" },
  { id: "uzayli", label: "Uzaylı" },
  { id: "hayalet", label: "Hayalet" },
  { id: "aslan", label: "Aslan" },
  { id: "ejderha", label: "Ejderha" },
  { id: "ayi", label: "Ayı" },
  { id: "koala", label: "Koala" },
  { id: "tavsan", label: "Tavşan" },
  { id: "ahtapot", label: "Ahtapot" },
  { id: "kopekbaligi", label: "Köpekbalığı" },
  { id: "tekboynuz", label: "Tek Boynuz" },
  { id: "dinozor", label: "Dinozor" },
  { id: "kurukafa", label: "Kurukafa" },
] as const;

export type SwipeDecision = "like" | "pass" | "watched";

export interface ProviderDefinition {
  id: ProviderId;
  label: string;
  shortLabel: string;
  coverageNote?: string;
  buildSearchUrl: (title: string) => string;
}

export const TR_PROVIDERS: readonly ProviderDefinition[] = [
  {
    id: "netflix",
    label: "Netflix",
    shortLabel: "Netflix",
    buildSearchUrl: (title) =>
      `https://www.netflix.com/search?q=${encodeURIComponent(title)}`,
  },
  {
    id: "prime",
    label: "Prime Video",
    shortLabel: "Prime",
    buildSearchUrl: (title) =>
      `https://www.primevideo.com/search?phrase=${encodeURIComponent(title)}`,
  },
  {
    id: "disney",
    label: "Disney+",
    shortLabel: "Disney+",
    buildSearchUrl: () => "https://www.disneyplus.com/tr-tr/search",
  },
  {
    id: "max",
    label: "Max",
    shortLabel: "Max",
    buildSearchUrl: (title) =>
      `https://play.max.com/search?q=${encodeURIComponent(title)}`,
  },
  {
    id: "mubi",
    label: "MUBI",
    shortLabel: "MUBI",
    buildSearchUrl: (title) =>
      `https://mubi.com/en/search/films?query=${encodeURIComponent(title)}`,
  },
  {
    id: "gain",
    label: "GAİN",
    shortLabel: "GAİN",
    coverageNote: "Doğrulanmış sınırlı seçki",
    buildSearchUrl: (title) =>
      `https://www.gain.tv/arama?q=${encodeURIComponent(title)}`,
  },
  {
    id: "tod",
    label: "TOD",
    shortLabel: "TOD",
    coverageNote: "Doğrulanmış sınırlı seçki",
    buildSearchUrl: () => "https://www.todtv.com.tr/",
  },
  {
    id: "tabii",
    label: "Tabii",
    shortLabel: "Tabii",
    coverageNote: "Doğrulanmış sınırlı seçki",
    buildSearchUrl: () => "https://www.tabii.com/tr",
  },
] as const;

export const MOOD_OPTIONS: readonly { id: MoodId; label: string }[] = [
  { id: "imdb_top", label: "IMDb Top 100" },
  { id: "hafif", label: "Hafif" },
  { id: "aksiyon", label: "Aksiyon" },
  { id: "bilimkurgu", label: "Bilimkurgu" },
  { id: "gerilim", label: "Gerilim" },
  { id: "polisiye", label: "Polisiye" },
  { id: "romantik", label: "Romantik" },
  { id: "dram", label: "Dram" },
  { id: "korku", label: "Korku" },
  { id: "animasyon", label: "Animasyon" },
  { id: "ailece", label: "Ailece" },
] as const;

export interface ProviderMeta {
  source: "tmdb_watch_providers" | "tmdb_flatrate" | "manual_verified" | "candidate_network";
  accessType: "flatrate" | "verified_tmdb" | "limited_curated";
  verifiedAt: string;
  titleUrl?: string;
}

export interface PosterTheme {
  bg: string;
  accent: string;
  ink: string;
  director?: string;
  tagline?: string;
  motif:
    | "window"
    | "horizon"
    | "staircase"
    | "observatory"
    | "coast"
    | "city"
    | "manor"
    | "desert";
}

export interface CatalogItem {
  id: number;
  tmdbId: number;
  mediaType: "movie" | "tv";
  titleTr: string;
  originalTitle?: string;
  overviewTr: string;
  posterUrl?: string | null;
  trailerYtKey?: string | null;
  releaseYear: number;
  runtimeMinutes: number;
  voteAverage: number;
  normalizedGenres: string[];
  moodTags: MoodId[];
  providers: ProviderId[];
  providerMeta: Partial<Record<ProviderId, ProviderMeta>>;
  posterTheme: PosterTheme;
}

export interface MediaDetailsExtra {
  overviewTr: string | null;
  director: string | null;
  cast: string[];
  trailerYtKey: string | null;
  voteAverage: number | null;
  seasonCount?: number | null;
}

export interface MediaDetailsResponse {
  details: MediaDetailsExtra;
  available: boolean;
}

export interface RecentPairSpace {
  id: string;
  displayLabel: string;
  memberAvatars?: (AnyAvatarId | null)[];
  lastRoomCode: string | null;
  totalSessions: number;
  matchCount: number;
  lastActiveAt: string;
}

export interface GuestProfile {
  guestId: string;
  nickname: string | null;
  avatarId?: AnyAvatarId | null;
  selectedProviders: ProviderId[];
  preferredFormat: MediaFormat;
  preferShortRuntime: boolean;
  preferredDeckSize?: DeckSize;
  watchedCount: number;
  recentSpace: RecentPairSpace | null;
}

export interface RoomMember {
  guestId: string;
  displayName: string;
  avatarId?: AnyAvatarId | null;
  role: "host" | "guest";
  joinedAt: string;
  isSelf?: boolean;
  swipedCount: number;
}

export interface MatchRecord {
  id: string;
  roomId: string | null;
  pairSpaceId: string | null;
  roundNumber: number;
  media: CatalogItem;
  voterCount: number;
  totalMembers: number;
  isShortlisted: boolean;
  isWatchedTogether: boolean;
  matchedAt: string;
}

export interface RoomSnapshot {
  id: string;
  code: string;
  pairSpaceId: string | null;
  pairLabel: string | null;
  pairHistoryLinkedCount: number;
  mediaFormat: MediaFormat;
  selectedProviders: ProviderId[];
  selectedMood: MoodId | null;
  preferShortRuntime: boolean;
  deckSize?: DeckSize;
  deckCount?: number;
  maxMembers?: number;
  matchThreshold: number;
  currentRound: number;
  isStaleForNewRound: boolean;
  selfRole: "host" | "guest" | "visitor";
  selfGuestId: string;
  selfNickname: string | null;
  selfAvatarId?: AnyAvatarId | null;
  members: RoomMember[];
  deck: CatalogItem[];
  mySwipedIds: number[];
  myLikedIds: number[];
  watchedMediaIds: number[];
  activeMatch: MatchRecord | null;
  shortlist: MatchRecord[];
  previousMatches: MatchRecord[];
  lastActivityAt: string;
  storageMode: "supabase" | "local-dev";
}

/**
 * API KONTRATI (Astra ve Sol ajanları bu uçlara birebir uyar):
 *
 * GET  /api/guest                       -> { profile: GuestProfile }
 * PATCH /api/guest                      -> body { nickname?, selectedProviders?, preferredFormat?, preferShortRuntime? } -> { profile: GuestProfile }
 * POST /api/rooms                       -> body { mediaFormat, selectedProviders, selectedMood?, preferShortRuntime, nickname?, pairSpaceId? } -> { room: RoomSnapshot }
 * GET  /api/rooms/[code]                -> { room: RoomSnapshot } or 304 when If-None-Match matches
 * POST /api/rooms/[code]/join           -> body { nickname?, selectedProviders? } -> { room: RoomSnapshot }
 * POST /api/rooms/[code]/finalize       -> { room: RoomSnapshot, matched: MatchRecord | null }
 * POST /api/rooms/[code]/swipe          -> body Swipe | { ops: Swipe[] } -> { room: RoomSnapshot, matched: MatchRecord | null }
 * Swipe                               -> { mediaId, decision: 'like'|'pass'|'watched', roundNumber, undo?: boolean }
 * POST /api/rooms/[code]/round          -> body { mediaFormat?, selectedProviders?, selectedMood?, preferShortRuntime?, expectedRound?, force? } -> { room: RoomSnapshot }
 * POST /api/rooms/[code]/shortlist      -> body { matchId, shortlisted?: boolean, watchedTogether?: boolean } -> { room: RoomSnapshot }
 * GET /api/media/[mediaType]/[tmdbId]   -> MediaDetailsResponse
 */
export function getProviderDefinition(id: ProviderId): ProviderDefinition {
  return TR_PROVIDERS.find((p) => p.id === id) ?? TR_PROVIDERS[0];
}

export function getPlatformActionLink(
  item: CatalogItem,
  preferredProviders: ProviderId[]
): {
  providerId: ProviderId;
  providerLabel: string;
  url: string;
  actionVerb: "aç" | "ara";
  requiresClipboardCopy: boolean;
} {
  const providerId =
    item.providers.find((p) => preferredProviders.includes(p)) ??
    item.providers[0] ??
    "netflix";
  const def = getProviderDefinition(providerId);
  const directUrl = item.providerMeta[providerId]?.titleUrl;
  if (directUrl) {
    return {
      providerId,
      providerLabel: def.label,
      url: directUrl,
      actionVerb: "aç",
      requiresClipboardCopy: false,
    };
  }
  return {
    providerId,
    providerLabel: def.label,
    url: def.buildSearchUrl(item.titleTr),
    actionVerb: "ara",
    requiresClipboardCopy: providerId === "disney",
  };
}
