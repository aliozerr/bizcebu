import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { catalog } from "./catalog-data";
import { DEFAULT_DECK_SIZE } from "../types/bizcebu";
import type { AnyAvatarId, DeckSize, CatalogItem, GuestProfile, MatchRecord, MediaFormat, MoodId, ProviderId, RoomSnapshot, SwipeDecision } from "../types/bizcebu";

const providers = z.array(z.enum(["netflix", "prime", "disney", "max", "mubi", "gain", "tod", "tabii"])).min(1).max(8)
  .transform(ids => [...new Set(ids)]);
const format = z.enum(["both", "movie", "tv"]);
const mood = z.enum(["imdb_top", "hafif", "aksiyon", "bilimkurgu", "gerilim", "polisiye", "romantik", "dram", "korku", "animasyon", "ailece"]).nullable();
const nickname = z.string().trim().max(32).refine(s => !/[\u0000-\u001F\u007F]/.test(s), "Geçersiz karakter içeriyor.");
const avatarIds = ["kedi", "kopek", "tilki", "panda", "baykus", "robot", "uzayli", "hayalet", "aslan", "ejderha", "ayi", "koala", "tavsan", "ahtapot", "kopekbaligi", "tekboynuz", "dinozor", "kurukafa", "hilal", "yildiz", "plak", "fincan", "gozluk", "cicek"] as const;
const identityPattern = new RegExp(`^@(${avatarIds.join("|")})\\|(.*)$`, "s");
const avatarEnum = z.enum(avatarIds).nullable().optional();
const deckSizeSchema = z.union([z.literal(32), z.literal(64), z.literal(128), z.literal(256)]).optional();
const preferences = z.object({ deckSize: deckSizeSchema, mediaFormat: format, selectedProviders: providers, selectedMood: mood.optional(), preferShortRuntime: z.boolean() });
const singleSwipe = z.object({
  mediaId: z.number().int().positive().safe(),
  roundNumber: z.number().int().min(1).max(32767),
  decision: z.enum(["like", "pass", "watched"]),
  undo: z.boolean().optional()
}).strict();
export const schemas = {
  profile: z.object({}), read: z.object({}),
  patch: z.object({ deckSize: deckSizeSchema, avatarId: avatarEnum, nickname: nickname.optional(), selectedProviders: providers.optional(), preferredFormat: format.optional(), preferShortRuntime: z.boolean().optional() }).strict(),
  create: preferences.extend({ maxMembers: z.number().int().min(2).max(6).optional(), avatarId: avatarEnum, nickname: nickname.optional(), pairSpaceId: z.string().uuid().nullable().optional() }).strict(),
  join: z.object({ avatarId: avatarEnum, nickname: nickname.optional(), selectedProviders: providers.optional() }).strict(),
  finalize: z.object({}).strict(),
  round: preferences.partial().extend({
    expectedRound: z.number().int().min(1).max(32767).optional(),
    force: z.boolean().optional()
  }).strict(),
  swipe: z.union([singleSwipe, z.object({ ops: z.array(singleSwipe).min(1).max(30) }).strict()]),
  shortlist: z.object({ matchId: z.string().uuid(), shortlisted: z.boolean().optional(), watchedTogether: z.boolean().optional() }).strict()
};
export type Action = keyof typeof schemas;
type Body = Partial<z.infer<typeof schemas.create> & z.infer<typeof schemas.patch> & z.infer<typeof schemas.round> & z.infer<typeof schemas.shortlist>>;
type Swipe = z.infer<typeof singleSwipe>;
type Profile = { guest_id: string; nickname: string | null; selected_providers: string[]; preferred_format: MediaFormat; prefer_short_runtime: boolean };
type Space = { id: string; cohort_key: string; member_guest_ids: string[]; display_label: string; last_room_code: string | null; total_sessions: number; last_active_at: string };
type Room = {
  id: string; code: string; host_guest_id: string; pair_space_id: string | null; invited_space_id: string | null; media_format: MediaFormat;
  selected_providers: string[]; selected_mood: MoodId | null; prefer_short_runtime: boolean; current_round: number; max_members?: number; match_threshold: number;
  last_activity_at: string; expires_at: string; ordered_deck_ids: number[]
};
type Member = { room_id: string; guest_id: string; display_name: string; role: "host" | "guest"; joined_at: string };
type Vote = { room_id: string; guest_id: string; round_number: number; media_id: number; decision: SwipeDecision; swiped_at?: string };
type History = { guest_id: string; media_id: number; source_room_id: string; source_round: number; status?: "watched" | "dismissed_forever" };
type Match = {
  id: string; room_id: string | null; pair_space_id: string | null; round_number: number; media_id: number; voter_count: number; total_members: number;
  matched_at: string; is_shortlisted: boolean; is_watched_together: boolean
};
type State = { profiles: Profile[]; spaces: Space[]; rooms: Room[]; members: Member[]; swipes: Vote[]; history: History[]; matches: Match[] };
const day = 86_400_000;
const staleAfter = 6 * 3600000;
const pairLabelSep = "\u001F";
function parseIdentity(raw?: string | null) {
  const value = raw ?? "";
  if (value.startsWith("@|")) return { avatarId: null, displayName: value.slice(2) };
  const match = identityPattern.exec(value);
  return { avatarId: match ? match[1] as AnyAvatarId : null, displayName: match ? match[2] : value };
}

function parsePairLabel(label: string) {
  const parts = (label.includes(pairLabelSep) ? label.split(pairLabelSep) : label.split(" & ")).map(parseIdentity);
  return {
    displayLabel: parts.map((part, i) => part.displayName || (i === 0 ? "Kurucu" : "Konuk")).join(parts.length > 2 ? ", " : " & "),
    memberAvatars: parts.map(part => part.avatarId)
  };
}

function decodeProviders(raw: string[]) {
  const marker = raw.find(id => /^__deck:(32|64|128|256)$/.test(id));
  return {
    selectedProviders: raw.filter(id => !id.startsWith("__deck:")) as ProviderId[],
    deckSize: marker ? Number(marker.slice(7)) as DeckSize : DEFAULT_DECK_SIZE
  };
}

function encodeProviders(providers: ProviderId[], deckSize?: DeckSize) {
  const clean = providers.filter(id => !id.startsWith("__deck:"));
  return deckSize ? [...clean, `__deck:${deckSize}`] : clean;
}

function wireSettings(body: Body, previous: string[], previousNickname?: string | null) {
  const { avatarId, nickname, deckSize, selectedProviders, ...rest } = body;
  const stored = decodeProviders(previous);
  let wiredNickname: string | undefined;
  if (avatarId !== undefined || nickname !== undefined) {
    const prev = parseIdentity(previousNickname);
    const nextAvatar = avatarId === undefined ? prev.avatarId : avatarId;
    const nextName = nickname === undefined ? prev.displayName : nickname;
    const prefix = nextAvatar ? `@${nextAvatar}|` : (identityPattern.test(nextName) || nextName.startsWith("@|") ? "@|" : "");
    wiredNickname = prefix + nextName.slice(0, Math.max(0, 32 - prefix.length)).replace(/[\uD800-\uDBFF]$/, "");
  }
  return {
    ...rest,
    nickname: wiredNickname,
    selectedProviders: selectedProviders || deckSize
      ? encodeProviders(selectedProviders ?? stored.selectedProviders, deckSize ?? stored.deckSize) : undefined
  };
}
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("");
const messages: Record<string, [number, string]> = {
  room_missing: [404, "Salon bulunamadı veya süresi doldu."], match_missing: [404, "Ortak seçim bulunamadı."],
  members_only: [403, "Bu işlem salon üyelerine açık."],
  room_full: [409, "Salon dolu."], invalid_group_size: [409, "Kişi sayısı bu grubun üye sayısını aşamaz."], old_round: [409, "Yeni bir tur başladı."],
  round_in_progress: [409, "Diğer üyeler hâlâ seçim yapıyor."],
  need_two_members: [409, "Başlamak için en az 2 kişi katılmalı."],
  empty_deck: [400, "Bu filtrelerle uygun yapım bulunamadı. Modu kaldırıp veya platform ekleyip tekrar dene."],
  finalize_unavailable: [503, "Bu işlem veritabanı güncellemesinden sonra kullanılabilir."],
  unavailable_card: [409, "Bu kart destede bulunmuyor."], vote_conflict: [409, "Önce mevcut oyu geri alın."]
};
export class StoreError extends Error {
  status: number;
  constructor(key: string) {
    const [status, message] = messages[key];
    super(message);
    this.status = status;
  }
}
const fail = (key: string): never => { throw new StoreError(key); };

type DevState = State & { cookieKey: string };
async function localTransaction<T>(fn: (s: DevState) => T): Promise<T> {
  const file = resolve(process.env.BIZCEBU_DEV_STORE_PATH || ".bizcebu-dev-store.json");
  // SQLite supplies a process-scoped OS file lock that releases even after SIGKILL.
  // JSON remains the data store. All reads and mutations under the lock are synchronous.
  const { DatabaseSync } = await import("node:sqlite");
  const lockId = createHash("sha256").update(file).digest("hex");
  const db = new DatabaseSync(join(tmpdir(), "bizcebu-" + lockId + ".lock.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const state: DevState = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {
      cookieKey: randomBytes(32).toString("hex"), profiles: [], spaces: [], rooms: [], members: [], swipes: [], history: [], matches: []
    };
    const result = fn(state);
    const temp = file + "." + randomUUID();
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
    renameSync(temp, file);
    return result;
  } finally { db.close(); }
}
const cookieKeyCache = new Map<string, string>();
export async function localCookieKey() {
  const file = resolve(process.env.BIZCEBU_DEV_STORE_PATH || ".bizcebu-dev-store.json");
  const cached = cookieKeyCache.get(file);
  if (cached) return cached;
  const key = await localTransaction(s => s.cookieKey);
  if (cookieKeyCache.size >= 64) cookieKeyCache.clear();
  cookieKeyCache.set(file, key);
  return key;
}

function deckHash(r: Room, id: number) {
  return createHash("sha256").update(`${r.id}:${r.current_round}:${id}`).digest("hex");
}

function roundDeckIds(r: Room) {
  const { deckSize } = decodeProviders(r.selected_providers);
  // Older databases stored unsorted candidate lists. Rank just those lists with a fixed seed.
  if (r.ordered_deck_ids.length <= deckSize) return r.ordered_deck_ids;
  return r.ordered_deck_ids.map(id => ({ id, hash: deckHash(r, id) }))
    .sort((a, b) => a.hash.localeCompare(b.hash) || a.id - b.id)
    .slice(0, deckSize).map(({ id }) => id);
}

function buildDeck(s: State, r: Room, previousFirst?: number) {
  const spaceId = r.invited_space_id ?? r.pair_space_id;
  const members = new Set(s.members.filter(m => m.room_id === r.id).map(m => m.guest_id));
  const excluded = new Set(s.history.filter(h => members.has(h.guest_id)).map(h => h.media_id));
  const matched = new Set<number>();
  for (const match of s.matches) {
    if (spaceId && match.pair_space_id === spaceId && match.is_watched_together) excluded.add(match.media_id);
    if ((match.room_id === r.id && match.round_number < r.current_round) ||
        (spaceId && match.pair_space_id === spaceId)) matched.add(match.media_id);
  }

  const ranked = catalog.filter(c => (r.media_format === "both" || c.mediaType === r.media_format) &&
    c.providers.some(id => r.selected_providers.includes(id)) && (!r.selected_mood || c.moodTags.includes(r.selected_mood)) &&
    (!r.prefer_short_runtime || c.runtimeMinutes < 100) && !excluded.has(c.id)).map(c => {
    const hash = deckHash(r, c.id);
    const weight = c.voteAverage >= 7.4 ? 55 : c.voteAverage >= 6.6 ? 80 : 115;
    return { id: c.id, matched: matched.has(c.id), hash, score: (Number.parseInt(hash.slice(0, 8), 16) + 1) * weight };
  }).sort((a, b) => Number(a.matched) - Number(b.matched) || a.score - b.score || a.hash.localeCompare(b.hash) || a.id - b.id);
  if (ranked[0]?.id === previousFirst && ranked[1] && !ranked[1].matched) {
    [ranked[0], ranked[1]] = [ranked[1], ranked[0]];
  }
  return ranked.slice(0, decodeProviders(r.selected_providers).deckSize).map(({ id }) => id);
}

function createMatch(s: State, r: Room, mediaId: number, count: number, memberCount: number, now: string) {
  const match: Match = {
    id: randomUUID(), room_id: r.id, pair_space_id: r.pair_space_id, round_number: r.current_round,
    media_id: mediaId, voter_count: count, total_members: memberCount,
    matched_at: now, is_shortlisted: false, is_watched_together: false
  };
  s.matches.unshift(match);
  return match.id;
}

function linkSpace(s: State, r: Room, members: Member[], now: string) {
  const ids = members.map(member => member.guest_id).sort();
  const key = ids.length > 2 ? "g:" + createHash("md5").update(ids.join(":")).digest("hex") : ids.join(":");
  const label = members.map(member => member.display_name).join(pairLabelSep);
  let pair = s.spaces.find(p => p.cohort_key === key);
  if (!pair) {
    pair = { id: randomUUID(), cohort_key: key, member_guest_ids: ids, display_label: label, last_room_code: r.code, total_sessions: 0, last_active_at: now };
    s.spaces.push(pair);
  }
  pair.total_sessions++;
  pair.display_label = label;
  r.pair_space_id = pair.id;
}

function inRound(r: Room, entry: Vote | Match) {
  return entry.room_id === r.id && entry.round_number === r.current_round;
}

function vote(s: State, r: Room, g: string, b: Swipe, now: string) {
  if (b.roundNumber !== r.current_round) fail("old_round");
  const media = b.mediaId;
  const sameCard = (v: Match | Vote) => inRound(r, v) && v.media_id === media;
  const prior = s.swipes.find(v => sameCard(v) && v.guest_id === g);
  if (prior && prior.decision !== b.decision) fail("vote_conflict");
  if (b.undo) {
    if (prior) {
      s.swipes = s.swipes.filter(v => v !== prior);
      s.history = s.history.filter(h => !(h.guest_id === g && h.media_id === media && h.source_room_id === r.id && h.source_round === r.current_round));
      s.matches = s.matches.filter(m => !sameCard(m));
    }
    return null;
  }
  if (!prior) {
    if (!roundDeckIds(r).includes(media)) fail("unavailable_card");
    s.swipes.push({ room_id: r.id, guest_id: g, round_number: r.current_round, media_id: media, decision: b.decision, swiped_at: now });
    if (b.decision === "watched" && !s.history.some(h => h.guest_id === g && h.media_id === media)) {
      s.history.push({ guest_id: g, media_id: media, source_room_id: r.id, source_round: r.current_round });
    }
    if (b.decision === "like" && !s.matches.some(m => inRound(r, m))) {
      const count = s.swipes.filter(v => sameCard(v) && v.decision === "like").length;
      if (count >= r.match_threshold) return createMatch(s, r, media, count, s.members.filter(m => m.room_id === r.id).length, now);
    }
  }
  return s.matches.find(sameCard)?.id ?? null;
}

function prune(s: State, now: string) {
  const expired = new Set(s.rooms.filter(r => r.expires_at <= now).map(r => r.id));
  if (!expired.size) return;
  const codes = new Set(s.rooms.filter(r => expired.has(r.id)).map(r => r.code));
  for (const space of s.spaces) if (space.last_room_code && codes.has(space.last_room_code)) space.last_room_code = null;
  s.rooms = s.rooms.filter(r => !expired.has(r.id));
  s.members = s.members.filter(m => !expired.has(m.room_id));
  s.swipes = s.swipes.filter(v => !expired.has(v.room_id));
  for (const m of s.matches) if (m.room_id && expired.has(m.room_id)) m.room_id = null;
}

function localCommand(s: State, g: string, a: Action, code: string, settings: Body, ops: Swipe[]) {
  const now = new Date().toISOString(), expiry = new Date(Date.now() + 90 * day).toISOString();
  prune(s, now);
  let profile = s.profiles.find(p => p.guest_id === g);
  if (!profile) {
    profile = { guest_id: g, nickname: null, selected_providers: ["netflix", "prime"], preferred_format: "both", prefer_short_runtime: false };
    s.profiles.push(profile);
  }
  const previous = a === "round" ? s.rooms.find(r => r.code === code)?.selected_providers : profile.selected_providers;
  const b = wireSettings(settings, previous ?? [], profile.nickname);
  if (["patch", "create", "join"].includes(a)) {
    profile.nickname = b.nickname ?? profile.nickname;
    profile.selected_providers = b.selectedProviders ?? profile.selected_providers;
    profile.preferred_format = b.preferredFormat ?? b.mediaFormat ?? profile.preferred_format;
    profile.prefer_short_runtime = b.preferShortRuntime ?? profile.prefer_short_runtime;
  }
  if (a === "profile" || a === "patch") return { profile: projectProfile(s, profile) };
  let r = s.rooms.find(r => r.code === code);
  let matchedId: string | null = null;
  if (a === "create") {
    while (s.rooms.some(r => r.code === code)) code = newCode();
    let maxMembers = b.maxMembers ?? 2;
    if (b.pairSpaceId) {
      const invited = s.spaces.find(p => p.id === b.pairSpaceId && p.member_guest_ids.includes(g)) ?? fail("members_only");
      const cohortSize = Math.min(6, Math.max(2, invited.member_guest_ids.length));
      if (b.maxMembers !== undefined && b.maxMembers > cohortSize) fail("invalid_group_size");
      maxMembers = cohortSize;
    }
    r = {
      id: randomUUID(), code, host_guest_id: g, pair_space_id: null, invited_space_id: b.pairSpaceId ?? null, media_format: b.mediaFormat!,
      selected_providers: b.selectedProviders!, selected_mood: b.selectedMood ?? null, prefer_short_runtime: b.preferShortRuntime!,
      current_round: 1, max_members: maxMembers, match_threshold: maxMembers, last_activity_at: now, expires_at: expiry, ordered_deck_ids: []
    };
    s.rooms.push(r);
    s.members.push({ room_id: r.id, guest_id: g, display_name: profile.nickname || "Kurucu", role: "host", joined_at: now });
    r.ordered_deck_ids = buildDeck(s, r);
    if (!r.ordered_deck_ids.length) fail("empty_deck");
  }
  const room = r ?? fail("room_missing");
  const members = s.members.filter(m => m.room_id === room.id);
  const self = members.find(m => m.guest_id === g);
  if (a === "join" && !self) {
    const maxMembers = room.max_members ?? 2;
    if (members.length >= maxMembers) fail("room_full");
    if (room.invited_space_id && !s.spaces.some(p => p.id === room.invited_space_id && p.member_guest_ids.includes(g))) fail("members_only");
    const name = profile.nickname || "Konuk";
    const joined: Member = { room_id: room.id, guest_id: g, role: "guest", display_name: name, joined_at: now };
    s.members.push(joined);
    if (members.length + 1 === maxMembers) linkSpace(s, room, [...members, joined], now);
  } else if (!self && a !== "read") fail("members_only");
  const snapshot = () => projectResponse(s, profile, room, catalog, "local-dev", a, matchedId);

  if (a === "finalize") {
    if (self?.role !== "host") fail("members_only");
    if (members.length < 2) fail("need_two_members");
    if (members.length >= (room.max_members ?? 2)) return snapshot();
    room.max_members = room.match_threshold = members.length;
    linkSpace(s, room, members, now);
    room.invited_space_id = room.pair_space_id;
    if (!s.matches.some(m => inRound(room, m))) {
      const likes = s.swipes.filter(v => inRound(room, v) && v.decision === "like" &&
        members.some(m => m.guest_id === v.guest_id));
      const unanimous = roundDeckIds(room).flatMap(id => {
        const votes = likes.filter(v => v.media_id === id);
        if (votes.length < members.length) return [];
        const completedAt = votes.reduce((latest, v) => latest > (v.swiped_at ?? "") ? latest : v.swiped_at ?? "", "");
        return [{ id, completedAt }];
      }).sort((a, b) => a.completedAt.localeCompare(b.completedAt));
      if (unanimous[0]) matchedId = createMatch(s, room, unanimous[0].id, members.length, members.length, now);
    }
  }
  if (a === "round") {
    if (b.expectedRound !== undefined && b.expectedRound > room.current_round) fail("old_round");
    if (b.expectedRound !== undefined && b.expectedRound < room.current_round) return snapshot();

    const votes = s.swipes.filter(v => inRound(room, v));
    const deck = roundDeckIds(room).filter(id => catalog.some(c => c.id === id));
    const deckSet = new Set(deck);
    const handledCount = (guestId: string) => new Set([
      ...votes.filter(v => v.guest_id === guestId && deckSet.has(v.media_id)).map(v => v.media_id),
      ...s.history.filter(h => h.guest_id === guestId && h.status !== "dismissed_forever" && deckSet.has(h.media_id)).map(h => h.media_id),
    ]).size;
    const allFinished = members.length >= (room.max_members ?? 2) &&
      members.every(m => handledCount(m.guest_id) >= deck.length);
    if (!s.matches.some(m => inRound(room, m)) && Date.now() - Date.parse(room.last_activity_at) <= staleAfter &&
        !allFinished && !(self?.role === "host" && b.force === true)) fail("round_in_progress");
    if (room.current_round >= 32767) fail("old_round");

    const nextRoom: Room = {
      ...room,
      current_round: room.current_round + 1,
      selected_providers: b.selectedProviders ?? room.selected_providers,
      selected_mood: b.selectedMood === undefined ? room.selected_mood : b.selectedMood,
      media_format: b.mediaFormat ?? room.media_format,
      prefer_short_runtime: b.preferShortRuntime ?? room.prefer_short_runtime,
    };
    const nextDeck = buildDeck(s, nextRoom, deck[0]);
    if (nextDeck.length === 0) fail("empty_deck");
    room.current_round = nextRoom.current_round;
    room.selected_providers = nextRoom.selected_providers;
    room.selected_mood = nextRoom.selected_mood;
    room.media_format = nextRoom.media_format;
    room.prefer_short_runtime = nextRoom.prefer_short_runtime;
    room.ordered_deck_ids = nextDeck;
  }
  if (a === "swipe") {
    const matchedIds = new Set<string>();
    for (const op of ops) {
      const hit = vote(s, room, g, op, now);
      if (hit !== null) matchedIds.add(hit);
    }
    matchedId = s.matches.find(m => matchedIds.has(m.id))?.id ?? null;
  }
  if (a === "shortlist") {
    const m = s.matches.find(m => m.id === b.matchId && (m.room_id === room.id || (m.pair_space_id && m.pair_space_id === room.pair_space_id))) ?? fail("match_missing");
    m.is_shortlisted = b.shortlisted ?? (b.watchedTogether === undefined || m.is_shortlisted);
    m.is_watched_together = b.watchedTogether ?? m.is_watched_together;
  }
  if ((self || a === "join") && (a !== "read" || Date.parse(room.expires_at) < Date.now() + 89 * day)) room.expires_at = expiry;
  if (a !== "read") {
    room.last_activity_at = now;
    const pair = s.spaces.find(p => p.id === room.pair_space_id);
    if (pair) { pair.last_active_at = now; pair.last_room_code = code; }
  }
  return snapshot();
}

function projectProfile(s: State, p: Profile): GuestProfile {
  const recent = s.spaces.filter(pair => pair.member_guest_ids.includes(p.guest_id)).sort((a, b) => b.last_active_at.localeCompare(a.last_active_at))[0];
  const identity = parseIdentity(p.nickname);
  const { selectedProviders, deckSize } = decodeProviders(p.selected_providers);
  return {
    guestId: p.guest_id, nickname: identity.displayName || null, avatarId: identity.avatarId, preferredDeckSize: deckSize, selectedProviders, preferredFormat: p.preferred_format,
    preferShortRuntime: p.prefer_short_runtime, watchedCount: s.history.filter(h => h.guest_id === p.guest_id).length,
    recentSpace: recent ? {
      id: recent.id, ...parsePairLabel(recent.display_label), lastRoomCode: recent.last_room_code, totalSessions: recent.total_sessions,
      matchCount: s.matches.filter(m => m.pair_space_id === recent.id).length, lastActiveAt: recent.last_active_at
    } : null
  };
}

function projectResponse(s: State, p: Profile, r: Room, items: CatalogItem[], storageMode: RoomSnapshot["storageMode"], a: Action, matchedId: string | null) {
  const members = s.members.filter(m => m.room_id === r.id);
  const self = members.find(m => m.guest_id === p.guest_id);
  const pair = self && s.spaces.find(pair => pair.id === r.pair_space_id);
  const votes = self ? s.swipes.filter(v => v.room_id === r.id && v.round_number === r.current_round) : [];
  const mine = votes.filter(v => v.guest_id === p.guest_id);
  const byId = new Map(items.map(c => [c.id, c]));
  const matches: MatchRecord[] = self ? s.matches
    .filter(m => (m.room_id === r.id || (pair && m.pair_space_id === pair.id)) && byId.has(m.media_id))
    .map(m => ({
      id: m.id, roomId: m.room_id, pairSpaceId: m.pair_space_id, roundNumber: m.round_number, media: byId.get(m.media_id)!,
      matchedAt: m.matched_at, voterCount: m.voter_count, totalMembers: m.total_members, isShortlisted: m.is_shortlisted, isWatchedTogether: m.is_watched_together
    })) : [];
  const watched = new Set(s.history.filter(h => h.guest_id === p.guest_id && h.status !== "dismissed_forever").map(h => h.media_id));
  const { selectedProviders, deckSize } = decodeProviders(r.selected_providers);
  const identity = parseIdentity(p.nickname);
  const fullRoundIds = roundDeckIds(r);
  const deckCount = fullRoundIds.filter(id => byId.has(id)).length;
  const roundIds = self ? fullRoundIds : [];
  const deckItems = roundIds.flatMap(id => byId.get(id) ?? []);
  const deckSet = new Set(deckItems.map(c => c.id));
  const activeMatch = matches.filter(m => m.roomId === r.id && m.roundNumber === r.current_round)
    .sort((a, b) => Date.parse(a.matchedAt) - Date.parse(b.matchedAt) ||
      (a.matchedAt < b.matchedAt ? -1 : a.matchedAt > b.matchedAt ? 1 : a.id.localeCompare(b.id)))[0] ?? null;
  const room: RoomSnapshot = {
    id: self ? r.id : r.code, code: r.code, pairSpaceId: pair?.id ?? null, pairLabel: pair ? parsePairLabel(pair.display_label).displayLabel : null,
    pairHistoryLinkedCount: matches.filter(m => m.roomId !== r.id).length, mediaFormat: r.media_format, selectedProviders, deckSize, deckCount,
    selectedMood: r.selected_mood, preferShortRuntime: r.prefer_short_runtime, maxMembers: r.max_members ?? r.match_threshold ?? 2, matchThreshold: r.match_threshold, currentRound: r.current_round,
    isStaleForNewRound: Date.now() - Date.parse(r.last_activity_at) > staleAfter, selfRole: self?.role ?? "visitor", selfGuestId: p.guest_id,
    selfNickname: identity.displayName || null, selfAvatarId: identity.avatarId, members: members.map((m, i) => {
      const handledCount = (m as Member & { handled_count?: number }).handled_count;
      const computedCount = self ? new Set([
        ...votes.filter(v => v.guest_id === m.guest_id && deckSet.has(v.media_id)).map(v => v.media_id),
        ...s.history.filter(h => h.guest_id === m.guest_id && h.status !== "dismissed_forever" && deckSet.has(h.media_id)).map(h => h.media_id),
      ]).size : 0;
      return {
        guestId: self ? m.guest_id : `${m.role}-${i}`, role: m.role, joinedAt: m.joined_at, avatarId: parseIdentity(m.display_name).avatarId,
        displayName: parseIdentity(m.display_name).displayName || (m.role === "host" ? "Kurucu" : "Konuk"),
        isSelf: m === self, swipedCount: typeof handledCount === "number" ? handledCount : computedCount
      };
    }),
    deck: deckItems,
    mySwipedIds: mine.map(v => v.media_id), myLikedIds: mine.filter(v => v.decision === "like").map(v => v.media_id), watchedMediaIds: [...watched],
    activeMatch,
    shortlist: matches.filter(m => m.isShortlisted), previousMatches: matches.filter(m => m.id !== activeMatch?.id),
    lastActivityAt: r.last_activity_at, storageMode
  };
  return a === "swipe" || a === "finalize" ? { room, matched: activeMatch?.id === matchedId ? activeMatch : null } : { room };
}

type CatalogRow = {
  id: number; tmdb_id: number; media_type: CatalogItem["mediaType"]; title_tr: string; original_title?: string; overview_tr: string;
  release_year: number | null; runtime_minutes: number | null; vote_average: number; normalized_genres: string[]; mood_tags: MoodId[]; tr_flatrate_providers: ProviderId[];
  provider_meta: CatalogItem["providerMeta"]; poster_theme: CatalogItem["posterTheme"]; poster_path: string | null;
  trailer_yt_key?: string | null;
};
function fromRow(c: CatalogRow): CatalogItem {
  return {
    id: c.id, tmdbId: c.tmdb_id, mediaType: c.media_type, titleTr: c.title_tr, originalTitle: c.original_title, overviewTr: c.overview_tr,
    releaseYear: c.release_year ?? 0, runtimeMinutes: c.runtime_minutes ?? 0, voteAverage: c.vote_average, normalizedGenres: c.normalized_genres,
    moodTags: c.mood_tags, providers: c.tr_flatrate_providers, providerMeta: c.provider_meta, posterTheme: c.poster_theme,
    posterUrl: c.poster_path ? "https://image.tmdb.org/t/p/w500" + c.poster_path : null, trailerYtKey: c.trailer_yt_key ?? null
  };
}

type RpcState = State & { matchId: string | null; catalogRows: CatalogRow[] };

async function submitLegacyBatch(ops: Swipe[], request: (op: Swipe) => Promise<RpcState>) {
  const matchedIds = new Set<string>();
  let state = await request(ops[0]);
  if (state.matchId) matchedIds.add(state.matchId);
  for (const op of ops.slice(1)) {
    state = await request(op);
    if (state.matchId) matchedIds.add(state.matchId);
  }
  const matchId = state.matches.filter(m => matchedIds.has(m.id))
    .reduce<Match | null>((first, m) => !first || m.matched_at < first.matched_at ? m : first, null)?.id ?? null;
  return { ...state, matchId };
}

const guestWriteLocks = new Map<string, Promise<unknown>>();
async function withGuestWriteLock<T>(guest: string, fn: () => Promise<T>): Promise<T> {
  const prev = guestWriteLocks.get(guest) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>(r => { release = r; });
  const chained = prev.then(() => next);
  guestWriteLocks.set(guest, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (guestWriteLocks.get(guest) === chained) guestWriteLocks.delete(guest);
  }
}

export async function dispatch(
  action: Action, guest: string, code = "", input: unknown = {},
  options?: { waitUntil?: (promise: Promise<unknown>) => void }
) {
  const body = action === "swipe" ? schemas.swipe.parse(input) : null;
  const ops = body ? ("ops" in body ? body.ops : [body]) : [];
  const settings: Body = action === "swipe" ? {} : schemas[action].parse(input);
  if (action === "join") delete settings.selectedProviders;
  code = action === "create" ? newCode() : code.toUpperCase();
  if (!["create", "profile", "patch"].includes(action) && !/^[A-HJ-NP-Z2-9]{6}$/.test(code)) fail("room_missing");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return localTransaction(s => localCommand(s, guest, action, code, settings, ops));
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { timeout: 1500, disconnectOnEmptyChannelsAfterMs: 0 },
  });

  async function requestState(payload: ReturnType<typeof wireSettings> | Swipe | { ops: Swipe[] } | Record<string, never>, command: Action = action): Promise<RpcState> {
    for (let attempt = 0; ; attempt++) {
      const { data, error } = await db.rpc("bizcebu_request", { p_guest: guest, p_action: command, p_code: command === "profile" ? null : code || null, p_body: payload });
      if (!error) return data as RpcState;
      if (command === "create" && error.code === "23505" && attempt < 4) { code = newCode(); continue; }
      if ("ops" in payload && command === "swipe" && (
        (error.code === "P0001" && error.message === "old_round" && error.details !== "bizcebu_batch") ||
        (error.code === "23502" && error.message.includes("media_id"))
      )) return submitLegacyBatch(payload.ops, op => requestState(op));
      if (command === "finalize" && error.message === "unknown_action") {
        const state = await requestState({}, "read");
        if (state.members.find(m => m.guest_id === guest)?.role !== "host") fail("members_only");
        if (state.members.length < 2) fail("need_two_members");
        if (state.members.length >= (state.rooms[0].max_members ?? 2)) return state;
        fail("finalize_unavailable");
      }
      if (Object.hasOwn(messages, error.message)) fail(error.message);
      throw new Error("Supabase işlem hatası: " + error.code);
    }
  }

  const needsProviders = Boolean((settings.selectedProviders || settings.deckSize) && (!settings.selectedProviders || !settings.deckSize));
  const needsIdentity = (settings.avatarId !== undefined) !== (settings.nickname !== undefined);
  const execute = async () => {
    let previous: string[] = [];
    let previousNickname: string | null | undefined;
    if (needsProviders || needsIdentity) {
      const existing = await requestState({}, action === "round" ? "read" : "profile");
      previous = action === "round" ? existing.rooms[0].selected_providers : existing.profiles[0].selected_providers;
      previousNickname = existing.profiles[0]?.nickname;
    }
    return ops.length > 1
      ? requestState({ ops })
      : requestState(ops[0] ?? wireSettings(settings, previous, previousNickname));
  };
  const state = (needsProviders || needsIdentity || action === "patch") ? await withGuestWriteLock(guest, execute) : await execute();
  if (action === "profile" || action === "patch") return { profile: projectProfile(state, state.profiles[0]) };
  const r = state.rooms[0];
  const response = projectResponse(state, state.profiles[0], r, state.catalogRows.map(fromRow), "supabase", action, state.matchId);
  if (action !== "read") {
    const event = "matched" in response && response.matched ? "match:found" : action === "swipe" ? "swipe:progress" : "deck:reordered";
    const broadcast = async () => {
      const channel = db.channel("bizcebu:" + r.id, { config: { private: false } });
      try {
        await channel.httpSend(event, { roundNumber: r.current_round });
      } finally {
        await db.removeChannel(channel);
      }
    };
    const startBroadcast = () => broadcast().catch(() => {
      console.warn("Salon bildirimi iletilemedi. Güncel durum GET ile alınabilir.");
    });
    if (options?.waitUntil) options.waitUntil(startBroadcast());
    else setImmediate(() => { void startBroadcast(); }).unref();
  }
  return response;
}
