"use client";

import { ArrowLeft, Link2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { MatchReveal, type MatchRevealMember } from "@/components/play/MatchReveal";
import { MatchView } from "@/components/play/MatchView";
import { RoundReveal } from "@/components/play/RoundReveal";
import { SwipeDeck } from "@/components/play/SwipeDeck";
import { usePosterPreload } from "@/lib/use-poster-preload";
import { useRoomRealtime } from "@/lib/use-room-realtime";
import { AvatarBadge } from "@/components/gece-seansi/AvatarBadge";
import type { CatalogItem, RoomSnapshot, SwipeDecision } from "@/types/bizcebu";

const iconButton = "grid size-10 shrink-0 place-items-center rounded-[3px] border border-[var(--line,#b4a09c55)] hover:border-[#e2bfc4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0cbd2]";
const serif = "font-normal leading-none tracking-[-.045em] [font-family:var(--display,var(--font-playfair,Didot)),serif]";
const smallButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-[3px] border border-[var(--line,#b4a09c55)] px-3 text-sm hover:border-[#e2bfc4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0cbd2]";

type Vote = { mediaId: number; decision: SwipeDecision; roundNumber: number };
type SwipePayload = Vote & { undo?: boolean };
type PendingOp = SwipePayload & { opId: string };
type RecordedVote = PendingOp & { item: CatalogItem };
type Mutation =
  | { endpoint: "round"; body: { expectedRound?: number; force?: true } }
  | { endpoint: "finalize"; body: Record<string, never> }
  | { endpoint: "shortlist"; body: { matchId: string; shortlisted: boolean } };
type RoomRequestBody = Mutation["body"] | SwipePayload | { ops: SwipePayload[] };

function fingerprint(room: RoomSnapshot): string {
  return [
    room.lastActivityAt,
    room.currentRound,
    room.activeMatch?.id,
    [...room.mySwipedIds].sort((a, b) => a - b).join(","),
    [...room.myLikedIds].sort((a, b) => a - b).join(","),
    [...room.watchedMediaIds].sort((a, b) => a - b).join(","),
    room.shortlist.map((match) => match.id).sort().join(","),
    room.maxMembers,
    room.members.map((member) => member.swipedCount).join(","),
    room.pairHistoryLinkedCount,
    room.isStaleForNewRound,
  ].join("|");
}

function foldSwipes(room: RoomSnapshot | undefined, pendingOps: PendingOp[]) {
  const swiped = new Set(room?.mySwipedIds);
  const liked = new Set(room?.myLikedIds);
  const watched = new Set(room?.watchedMediaIds);
  for (const { roundNumber, mediaId, decision, undo } of pendingOps) {
    if (roundNumber !== room?.currentRound) continue;
    if (undo) {
      swiped.delete(mediaId);
      liked.delete(mediaId);
      if (decision === "watched") watched.delete(mediaId);
    } else {
      swiped.add(mediaId);
      if (decision === "like") liked.add(mediaId);
      if (decision === "watched") watched.add(mediaId);
    }
  }
  return { swiped, liked, watched };
}

function getLastVote(room: RoomSnapshot, { swiped, liked, watched }: ReturnType<typeof foldSwipes>, votes: RecordedVote[]): Vote | undefined {
  // The RPCs can commit in a different order from the player's gestures.
  const recorded = votes.findLast((vote) => vote.roundNumber === room.currentRound && swiped.has(vote.mediaId));
  if (recorded) return recorded;
  const mediaId = Array.from(swiped).at(-1);
  if (mediaId === undefined) return;
  return watched.has(mediaId) ? undefined : {
    mediaId,
    decision: liked.has(mediaId) ? "like" : "pass",
    roundNumber: room.currentRound,
  };
}

function revealWasStored(key: string): boolean {
  try {
    return sessionStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function swipePayload({ mediaId, decision, roundNumber, undo }: PendingOp): SwipePayload {
  return { mediaId, decision, roundNumber, undo };
}

async function requestRoom(url: string, signal: AbortSignal, body?: RoomRequestBody, etag?: string) {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(signal.reason);
  if (signal.aborted) abortFromParent();
  else signal.addEventListener("abort", abortFromParent, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("Salonla bağlantı zaman aşımına uğradı.")), 12_000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      ...(body === undefined ? { headers: etag ? { "If-None-Match": etag } : undefined } : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    if (body === undefined && response.status === 304) return null;
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.room) {
      throw new Error(typeof data?.error === "string" ? data.error : "Salonla iletişim kurulamadı.");
    }
    return { room: data.room as RoomSnapshot, etag: response.headers.get("ETag") ?? undefined };
  } catch (error) {
    if (!signal.aborted && controller.signal.aborted) {
      throw new Error("Salonla bağlantı zaman aşımına uğradı.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abortFromParent);
  }
}

function PlayRoom({ code }: { code: string }) {
  const router = useRouter();
  const lobbyPath = `/r/${encodeURIComponent(code)}`;
  const backPath = `${lobbyPath}?view=lobby`;
  const endpoint = `/api/rooms/${encodeURIComponent(code)}`;
  const [serverRoom, setServerRoom] = useState<RoomSnapshot>();
  const [pendingOps, setPendingOps] = useState<PendingOp[]>([]);
  const [readError, setReadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [restoredVote, setRestoredVote] = useState<PendingOp>();
  const [revealedMatchId, setRevealedMatchId] = useState<string>();
  const [pendingRoundReveal, setPendingRoundReveal] = useState<number | null>(null);
  const [confirmFinalizeRound, setConfirmFinalizeRound] = useState<number>();
  const lastSeenRound = useRef<number | undefined>(undefined);
  const latestRoom = useRef<RoomSnapshot>(undefined);
  // Handlers and the drain share the queue before React commits the next render.
  const queue = useRef<PendingOp[]>([]);
  const votes = useRef<RecordedVote[]>([]);
  const nextOpId = useRef(0);
  const activeDrain = useRef<Promise<void>>(null);
  const inFlightOpIds = useRef(new Set<string>());
  const inFlightRead = useRef<AbortController>(null);
  const lastEtagRef = useRef<string>(undefined);
  const lastKeepaliveBatch = useRef<string>(undefined);
  const readAgain = useRef(false);
  const mutationVersion = useRef(0);
  const lifetime = useRef<AbortController>(null);
  const writing = useRef(false);
  const nudgeClaimed = useRef(false);

  const claimNudge = useCallback(() => {
    if (nudgeClaimed.current) return false;
    nudgeClaimed.current = true;
    return true;
  }, []);

  const replaceQueue = useCallback((ops: PendingOp[]) => {
    queue.current = ops;
    setPendingOps(ops);
  }, []);

  const acceptRoom = useCallback((snapshot: RoomSnapshot, fromPost = false) => {
    const current = latestRoom.current;
    setReadError("");
    if (fromPost) {
      mutationVersion.current++;
      lastEtagRef.current = undefined;
    }
    if (current && (snapshot.currentRound < current.currentRound
      || (snapshot.currentRound === current.currentRound && snapshot.lastActivityAt < current.lastActivityAt
        && (!fromPost || !snapshot.activeMatch || current.activeMatch)))) return false;
    if (!fromPost && current && fingerprint(current) === fingerprint(snapshot)) return true;

    if (lastSeenRound.current !== undefined && snapshot.currentRound > lastSeenRound.current) {
      const key = `bizcebu:round:${snapshot.id}:${snapshot.currentRound}`;
      if (!revealWasStored(key)) {
        setPendingRoundReveal(snapshot.currentRound);
        toast(`${snapshot.currentRound}. Tur başlıyor`, { id: key, description: "Yeni deste açıldı." });
      } else {
        setPendingRoundReveal(null);
      }
    }
    lastSeenRound.current = snapshot.currentRound;
    latestRoom.current = snapshot;
    setServerRoom(snapshot);
    if (snapshot.currentRound !== current?.currentRound) {
      votes.current = [];
      setRestoredVote(undefined);
    }
    const hasPendingUndo = queue.current.some(op => op.roundNumber === snapshot.currentRound && Boolean(op.undo));
    const remaining = queue.current.filter(({ roundNumber }) =>
      roundNumber > snapshot.currentRound || (roundNumber === snapshot.currentRound && (!snapshot.activeMatch || hasPendingUndo)),
    );
    if (remaining.length !== queue.current.length) replaceQueue(remaining);
    return true;
  }, [replaceQueue]);

  const refresh = useCallback(async (recheck = false) => {
    if (document.visibilityState === "hidden" || !lifetime.current) return;
    if (inFlightRead.current) {
      if (recheck) readAgain.current = true;
      return;
    }

    const controller = new AbortController();
    // A read already in flight may predate a POST that finishes before it.
    const startedAtVersion = mutationVersion.current;
    inFlightRead.current = controller;
    try {
      const result = await requestRoom(endpoint, controller.signal, undefined, lastEtagRef.current);
      if (controller.signal.aborted) return;
      if (startedAtVersion !== mutationVersion.current) {
        readAgain.current = true;
      } else if (result && acceptRoom(result.room)) {
        lastEtagRef.current = result.etag;
      }
    } catch (error) {
      if (!controller.signal.aborted && startedAtVersion === mutationVersion.current) {
        lastEtagRef.current = undefined;
        setReadError(error instanceof Error ? error.message : "Salon yüklenemedi.");
      }
    } finally {
      if (inFlightRead.current === controller) {
        inFlightRead.current = null;
        if (readAgain.current) {
          readAgain.current = false;
          void refresh();
        }
      }
    }
  }, [acceptRoom, endpoint]);

  const refreshFromBroadcast = useCallback(() => { void refresh(true); }, [refresh]);
  const room = serverRoom;
  const match = room?.activeMatch;
  const { connected } = useRoomRealtime({
    roomId: room?.id,
    enabled: room?.storageMode === "supabase" && room.selfRole !== "visitor",
    onMatchFound: refreshFromBroadcast,
    onRoomUpdated: refreshFromBroadcast,
  });

  const flushOnExit = useCallback(() => {
    if (queue.current.length === 0) return;
    const batch = queue.current.slice(0, 25);
    const batchKey = batch.map(({ opId }) => opId).join(",");
    if (lastKeepaliveBatch.current === batchKey) return;
    lastKeepaliveBatch.current = batchKey;
    void fetch(`${endpoint}/swipe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ops: batch.map(swipePayload) }),
      keepalive: true,
    }).then(response => {
      if (!response.ok) throw new Error("Seçimler kaydedilemedi.");
    }).catch(() => {
      if (lastKeepaliveBatch.current === batchKey) lastKeepaliveBatch.current = undefined;
    });
  }, [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const read = () => { void refresh(); };
    read();
    document.addEventListener("visibilitychange", read);
    window.addEventListener("pagehide", flushOnExit);
    window.addEventListener("beforeunload", flushOnExit);
    return () => {
      flushOnExit();
      lifetime.current = null;
      controller.abort();
      inFlightRead.current?.abort();
      inFlightRead.current = null;
      readAgain.current = false;
      document.removeEventListener("visibilitychange", read);
      window.removeEventListener("pagehide", flushOnExit);
      window.removeEventListener("beforeunload", flushOnExit);
    };
  }, [flushOnExit, refresh]);

  useEffect(() => {
    if (connected) void refresh();
    const timer = window.setInterval(() => { void refresh(); }, connected ? 6000 : 1000);
    return () => window.clearInterval(timer);
  }, [connected, refresh]);

  useEffect(() => {
    setInviteUrl(new URL(lobbyPath, window.location.origin).href);
  }, [lobbyPath]);

  async function sendPendingOps(): Promise<void> {
    const signal = lifetime.current?.signal;
    if (!signal) return;

    while (!signal.aborted && queue.current.length > 0) {
      const { roundNumber } = queue.current[0];
      const batch: PendingOp[] = [];
      for (const op of queue.current) {
        if (op.roundNumber !== roundNumber || batch.length === 25) break;
        batch.push(op);
      }
      const batchIds = new Set(batch.map(({ opId }) => opId));
      const ops = batch.map(swipePayload);
      for (const opId of batchIds) inFlightOpIds.current.add(opId);
      try {
        const result = await requestRoom(`${endpoint}/swipe`, signal, ops.length === 1 ? ops[0] : { ops });
        if (result && !signal.aborted) {
          const snapshot = result.room;
          acceptRoom(snapshot, true);
          if (ops.length > 1 && !snapshot.activeMatch) {
            const lastOpByMediaId = new Map(ops.map(op => [op.mediaId, op]));
            const swiped = new Set(snapshot.mySwipedIds);
            if ([...lastOpByMediaId.values()].some(op => swiped.has(op.mediaId) === Boolean(op.undo))) {
              void refresh(true);
            }
          }
        }
      } catch (error) {
        if (!signal.aborted) {
          votes.current = votes.current.filter((vote) => !batchIds.has(vote.opId));
          setRestoredVote((vote) => vote && batchIds.has(vote.opId) ? undefined : vote);
          toast.error(error instanceof Error ? error.message : "Seçim kaydedilemedi.");
          void refresh(true);
        }
      } finally {
        for (const opId of batchIds) inFlightOpIds.current.delete(opId);
        if (!signal.aborted && queue.current.some((op) => batchIds.has(op.opId))) {
          replaceQueue(queue.current.filter((op) => !batchIds.has(op.opId)));
        }
      }
    }
  }

  function drainQueue(): Promise<void> {
    activeDrain.current ??= sendPendingOps().finally(() => {
      activeDrain.current = null;
      if (lifetime.current && queue.current.length > 0) return drainQueue();
    });
    return activeDrain.current;
  }

  function vote(mediaId: number, decision: SwipeDecision): void {
    const current = latestRoom.current;
    if (!current || current.activeMatch || writing.current || current.currentRound !== room?.currentRound) return;
    const { swiped, watched } = foldSwipes(current, queue.current);
    if (swiped.has(mediaId) || watched.has(mediaId)) return;
    const item = current.deck.find((item) => item.id === mediaId)
      ?? votes.current.findLast((entry) => entry.mediaId === mediaId)?.item;
    if (!item) return;

    const entry = { opId: String(++nextOpId.current), mediaId, decision, roundNumber: current.currentRound };
    votes.current.push({ ...entry, item });
    replaceQueue([...queue.current, entry]);
    setRestoredVote(undefined);
    void drainQueue();
  }

  function undo(): void {
    const current = latestRoom.current;
    if (!current || current.activeMatch || writing.current || current.currentRound !== room?.currentRound) return;
    const lastVote = getLastVote(current, foldSwipes(current, queue.current), votes.current);
    if (!lastVote) return;

    const entry = {
      mediaId: lastVote.mediaId,
      decision: lastVote.decision,
      roundNumber: lastVote.roundNumber,
      opId: String(++nextOpId.current),
      undo: true,
    };
    const unsentVote = queue.current.findLast((op) =>
      !op.undo && op.roundNumber === entry.roundNumber && op.mediaId === entry.mediaId && !inFlightOpIds.current.has(op.opId),
    );
    setRestoredVote(entry);
    if (unsentVote) {
      votes.current = votes.current.filter((vote) => vote.opId !== unsentVote.opId);
      replaceQueue(queue.current.filter((op) => op.opId !== unsentVote.opId));
    } else {
      replaceQueue([...queue.current, entry]);
      void drainQueue();
    }
  }

  async function write(mutation: Mutation) {
    const signal = lifetime.current?.signal;
    const startingRoom = latestRoom.current;
    if (!signal || !startingRoom || writing.current) return;
    writing.current = true;
    setBusy(true);
    try {
      if (activeDrain.current) await activeDrain.current;
      if (signal.aborted) return;
      const current = latestRoom.current;
      if (mutation.endpoint !== "shortlist" && (current?.currentRound !== startingRoom.currentRound
        || current.activeMatch?.id !== startingRoom.activeMatch?.id)) return;
      const result = await requestRoom(`${endpoint}/${mutation.endpoint}`, signal, mutation.body);
      if (result && !signal.aborted) acceptRoom(result.room, true);
    } catch (error) {
      if (!signal.aborted) toast.error(error instanceof Error ? error.message : "İşlem kaydedilemedi.");
    } finally {
      writing.current = false;
      if (!signal.aborted) {
        setBusy(false);
        void refresh(true);
      }
    }
  }

  function newRound(force = false) {
    void write({ endpoint: "round", body: { expectedRound: latestRoom.current?.currentRound, ...(force ? { force: true } : {}) } });
  }

  function finalizeRoom() {
    setConfirmFinalizeRound(undefined);
    void write({ endpoint: "finalize", body: {} });
  }

  function setShortlisted(matchId: string, shortlisted: boolean) {
    void write({ endpoint: "shortlist", body: { matchId, shortlisted } });
  }

  function markRevealed() {
    if (!match) return;
    setRevealedMatchId(match.id);
    try {
      sessionStorage.setItem(`bizcebu:reveal:${match.id}`, "1");
    } catch {
      // The current view can still finish when session storage is unavailable.
    }
  }

  function markRoundRevealed() {
    if (!room || pendingRoundReveal === null) return;
    setPendingRoundReveal(null);
    try {
      sessionStorage.setItem(`bizcebu:round:${room.id}:${pendingRoundReveal}`, "1");
    } catch {
      // The current view can still finish when session storage is unavailable.
    }
  }

  async function copyInvite() {
    const url = inviteUrl || new URL(lobbyPath, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Davet linki kopyalandı");
    } catch {
      toast.error("Davet linki kopyalanamadı", { description: url });
    }
  }

  const partners = room?.members.filter((member) => member.guestId !== room.selfGuestId) ?? [];
  const partner = partners[0];
  const effective = useMemo(() => foldSwipes(room, pendingOps), [room, pendingOps]);
  const effectiveMySwipedIds = useMemo(() => Array.from(effective.swiped), [effective]);
  const effectiveMyLikedIds = effective.liked;
  const effectiveWatchedMediaIds = useMemo(() => Array.from(effective.watched), [effective]);
  const restoring = restoredVote && room?.currentRound === restoredVote.roundNumber ? restoredVote : undefined;
  const deck = useMemo(() => {
    if (!room) return [];
    // A watched card is absent from the server deck until its undo is acknowledged.
    const items = new Map(room.deck.map((item) => [item.id, item]));
    for (const op of [...pendingOps, restoring]) {
      if (!op?.undo || op.decision !== "watched" || op.roundNumber !== room.currentRound || items.has(op.mediaId)) continue;
      const item = votes.current.findLast((vote) => vote.mediaId === op.mediaId)?.item;
      if (item) items.set(item.id, item);
    }
    return Array.from(items.values());
  }, [room, pendingOps, restoring]);
  const preloadItems = useMemo(() => {
    const remaining = deck.filter(({ id }) => !effective.swiped.has(id) && !effective.watched.has(id));
    const restored = remaining.find(({ id }) => id === restoring?.mediaId);
    return [
      ...(match ? [match.media] : []),
      ...(restored && restored.id !== match?.media.id ? [restored] : []),
      ...remaining.filter(({ id }) => id !== match?.media.id && id !== restored?.id),
    ];
  }, [deck, effective, match, restoring]);
  usePosterPreload(preloadItems, match?.media.posterUrl ? 6 : 5);

  const lastVote = room && getLastVote(room, effective, votes.current);
  const wasRevealed = !!match && revealedMatchId === match.id;
  const showReveal = !!match && !wasRevealed && !revealWasStored(`bizcebu:reveal:${match.id}`);
  const maxMembers = room?.maxMembers ?? 2;
  const members = room?.members ?? [];
  const count = members.length;
  const revealMembers: MatchRevealMember[] = members.map(({ avatarId, displayName }) => ({
    avatarId,
    initial: Array.from(displayName.trim())[0]?.toLocaleUpperCase("tr-TR") || "B",
  }));
  const memberInitials: [string, string] = [revealMembers[0]?.initial ?? "B", revealMembers[1]?.initial ?? "B"];
  const roomName = count < 2 ? "Bizce Bu" : count === 2
    ? room?.pairLabel || `${members[0].displayName} & ${members[1].displayName}`
    : `${members[0].displayName}, ${members[1].displayName} +${count - 2}`;
  const partnersSwiping = partners.some(member => room && member.swipedCount < room.deck.length);
  const finishedCount = room?.members.filter(member => member.swipedCount >= room.deck.length).length ?? 0;
  const allMembersFinished = count >= maxMembers && finishedCount === count;
  const canFinalize = room?.selfRole === "host" && count >= 2 && count < maxMembers && !match;
  let liveLabel = "Gece Seansı";
  if (room?.selfRole === "visitor") liveLabel = "Davetli girişi";
  else if (room && count < maxMembers) liveLabel = maxMembers === 2 ? "Partnerin bekleniyor" : `${count} / ${maxMembers} kişi katıldı`;
  else if (room && maxMembers > 2) liveLabel = partnersSwiping ? `${maxMembers} kişi birlikte seçiyor` : "Diğerleri kartlarını bitirdi";
  else if (partner) liveLabel = partnersSwiping ? `${partner.displayName} de seçiyor` : `${partner.displayName} kartlarını bitirdi`;

  const stackLimit = match ? 3 : 4;
  const avatarStack = (
    <div aria-hidden="true" className="flex shrink-0 items-center -space-x-2">
      {members.slice(0, stackLimit).map((member, index) => (
        <AvatarBadge key={member.guestId} avatarId={member.avatarId} fallbackInitial={revealMembers[index].initial}
          tone={index ? "secondary" : "primary"} size={match ? "sm" : "xs"} />
      ))}
      {count > stackLimit && (
        <span className="relative rounded-full border border-[#b4a09c] bg-[#492431] px-1 text-[10px] font-semibold tabular-nums">+{count - stackLimit}</span>
      )}
    </div>
  );

  return (
    <div className="min-h-svh overscroll-none bg-[#1c0c12] text-[var(--ink,#faeee9)] [font-family:var(--body,var(--font-jakarta)),sans-serif]">
      <div className="relative mx-auto w-full max-w-[460px] md:py-6">
        <main className={`${room && room.selfRole !== "visitor" && !match ? "max-sm:h-svh" : ""} ${canFinalize ? "[--play-deck-min-height:300px]" : ""} relative isolate flex min-h-svh w-full flex-col overflow-x-clip bg-[var(--bg,#321621)] bg-[image:var(--surface)] px-5 pt-[env(safe-area-inset-top)] pb-[max(16px,env(safe-area-inset-bottom))] sm:px-8 md:min-h-[calc(100svh-48px)] md:border md:border-[#b4a09c55]`}>
          <header className="grid min-h-[clamp(56px,8svh,76px)] grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-[var(--line,#b4a09c55)]">
            <Link
              href={backPath}
              className={iconButton}
              aria-label="Salona dön"
              onNavigate={(event) => {
                if (queue.current.length === 0) return;
                event.preventDefault();
                void drainQueue().finally(() => {
                  if (lifetime.current) router.push(backPath);
                });
              }}
            >
              <ArrowLeft size={20} strokeWidth={1.5} aria-hidden="true" />
            </Link>
            <div className="min-w-0 text-center">
              <div className="flex min-w-0 items-center justify-center gap-1.5">
                {!match && room && room.selfRole !== "visitor" && avatarStack}
                <p className="flex min-w-0 items-baseline gap-1 text-sm font-semibold" title={roomName}>
                  <span className="truncate">{count > 2 ? `${members[0].displayName}, ${members[1].displayName}` : roomName}</span>
                  {count > 2 && <span className="shrink-0">+{count - 2}</span>}
                </p>
              </div>
              <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-[var(--muted,#cfb9b8)]" role="status">
                {room && !match && room.selfRole !== "visitor" && (
                  <span className={`size-1.5 shrink-0 rounded-full bg-[#e2bfc4] ${partner ? "" : "opacity-50"}`} aria-hidden="true" />
                )}
                <span className="truncate">{match ? "Ortak seçim" : liveLabel}</span>
              </p>
            </div>
            {match && room.members.length >= 2 ? (
              avatarStack
            ) : (
              <button type="button" className={iconButton} aria-label="Davet linkini kopyala" onClick={() => void copyInvite()}>
                <Link2 size={20} strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          </header>

          {!!room?.pairHistoryLinkedCount && room.selfRole !== "visitor" && (
            <p className="mt-1.5 border-l border-[#d6b7bd] bg-[#5d324555] px-2.5 py-1 text-[11.5px] text-[var(--mark,#e2bfc4)]">
              Önceki salonunuzdan {room.pairHistoryLinkedCount} eşleşme getirildi.
            </p>
          )}

          {canFinalize && (
            <div className="mt-1.5 flex shrink-0 items-center justify-between gap-2 rounded-[3px] bg-[#5d324555] px-2.5 text-xs text-[var(--muted,#cfb9b8)]">
              {confirmFinalizeRound === room.currentRound ? (
                <>
                  <p>Yeni katılım kapanacak.</p>
                  <div className="flex shrink-0 items-center gap-3">
                    <button type="button" disabled={busy} className="min-h-8 font-semibold text-[var(--ink,#faeee9)] disabled:opacity-45" onClick={finalizeRoom}>Onayla</button>
                    <button type="button" className="min-h-8" onClick={() => setConfirmFinalizeRound(undefined)}>Vazgeç</button>
                  </div>
                </>
              ) : (
                <button type="button" disabled={busy} className="min-h-8 font-semibold hover:text-[var(--ink,#faeee9)] disabled:opacity-45" onClick={() => setConfirmFinalizeRound(room.currentRound)}>
                  Bu {count} kişiyle devam et
                </button>
              )}
            </div>
          )}

          {!room ? (
            <section className="grid grow content-center justify-items-start gap-4 py-14" role="status">
              <h1 className={`${serif} text-[clamp(32px,9vw,43px)]`}>{readError ? "Salon yüklenemedi" : "Salon açılıyor…"}</h1>
              {readError && (
                <>
                  <p className="text-sm text-[var(--muted,#cfb9b8)]">{readError}</p>
                  <button type="button" className={smallButton} onClick={() => void refresh()}>Tekrar dene</button>
                </>
              )}
            </section>
          ) : room.selfRole === "visitor" ? (
            <section className="grid grow content-center justify-items-start gap-4 py-14">
              <h1 className={`${serif} text-[clamp(32px,9vw,43px)]`}>Salona katıl</h1>
              <Link href={lobbyPath} className={smallButton}>Davet ekranına git</Link>
            </section>
          ) : match ? (
            showReveal ? (
              <MatchReveal key={match.id} match={match} memberInitials={memberInitials} members={revealMembers} onComplete={markRevealed} />
            ) : (
              <MatchView
                key={`view:${match.id}`}
                match={match}
                shortlist={room.shortlist}
                likedItems={deck.filter(({ id }) => effectiveMyLikedIds.has(id))}
                preferredProviders={room.selectedProviders}
                busy={busy}
                justRevealed={wasRevealed}
                onNewRound={() => newRound()}
                onShortlist={setShortlisted}
              />
            )
          ) : (
            <SwipeDeck
              key={room.currentRound}
              deck={deck}
              mySwipedIds={effectiveMySwipedIds}
              watchedMediaIds={effectiveWatchedMediaIds}
              preferredProviders={room.selectedProviders}
              restoredMediaId={restoring?.mediaId}
              canUndo={Boolean(lastVote)}
              busy={busy || pendingRoundReveal !== null}
              isHost={room.selfRole === "host"}
              allMembersFinished={allMembersFinished}
              finishedCount={finishedCount}
              totalMembers={maxMembers}
              stale={room.isStaleForNewRound}
              claimNudge={claimNudge}
              onDecision={vote}
              onUndo={undo}
              onNewRound={newRound}
            />
          )}

          {room && pendingRoundReveal !== null && !match && (
            <RoundReveal key={`round:${room.id}:${pendingRoundReveal}`} roundNumber={pendingRoundReveal} onComplete={markRoundRevealed} />
          )}
          {room && readError && <p role="status" className="pt-2 text-center text-xs text-[var(--muted,#cfb9b8)]">Yeniden bağlanılıyor…</p>}
        </main>

        <aside className="absolute top-24 left-full ml-3 hidden w-[min(210px,calc((100vw-460px)/2-28px))] space-y-5 rounded-[5px] border border-[#b4a09c55] bg-[#321621] p-2.5 text-xs text-[var(--muted,#cfb9b8)] md:block lg:ml-6 lg:p-4" aria-label="Klavye ve davet">
          <section>
            <h2 className="font-semibold text-[var(--ink,#faeee9)]">Klavye kısayolları</h2>
            <dl className="mt-2.5 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5">
              <dt><kbd aria-label="Sol ok">←</kbd></dt><dd>Geç</dd>
              <dt><kbd aria-label="Sağ ok">→</kbd></dt><dd>İzleyelim</dd>
              <dt><kbd>Z</kbd></dt><dd>Geri al</dd>
            </dl>
          </section>
          <section className="border-t border-[var(--line,#b4a09c55)] pt-4">
            <h2 className="font-semibold text-[var(--ink,#faeee9)]">Arkadaşını davet et</h2>
            {inviteUrl && (
              <QRCodeSVG aria-label="Salon davet linkinin QR kodu" value={inviteUrl} size={104} marginSize={4} bgColor="#ded0c9" fgColor="#301721" className="mt-2 block h-auto max-w-full rounded-[3px]" />
            )}
            <button type="button" className={`${smallButton} mt-2 min-h-9 w-full px-2 text-xs`} onClick={() => void copyInvite()}>
              <Link2 size={15} strokeWidth={1.5} aria-hidden="true" /> Davet linkini kopyala
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}

export default function PlayPage() {
  const { code } = useParams<{ code: string }>();
  return <PlayRoom key={code} code={code} />;
}
