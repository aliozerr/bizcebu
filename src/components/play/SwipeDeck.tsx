"use client";

import { ArrowLeft, ArrowRight, RotateCcw, Undo2 } from "lucide-react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CatalogItem, ProviderId, SwipeDecision } from "@/types/bizcebu";
import {
  flipperStyle, frontFaceClass, frontFaceStyle, getSwipeRotation,
  SwipeCard, SwipeCardBack, SwipeCardContent, SwipeFeedback, type SwipeCardHandle,
} from "./SwipeCard";

export interface SwipeDeckProps {
  deck: CatalogItem[];
  mySwipedIds: number[];
  watchedMediaIds: number[];
  preferredProviders: ProviderId[];
  restoredMediaId?: number;
  canUndo: boolean;
  busy: boolean;
  isHost: boolean;
  allMembersFinished: boolean;
  finishedCount: number;
  totalMembers: number;
  stale: boolean;
  claimNudge: () => boolean;
  onDecision: (id: number, decision: SwipeDecision) => void;
  onUndo: () => void;
  onNewRound: (force: boolean) => void;
}

const control = "inline-flex items-center gap-1.5 rounded-[3px] hover:text-[#faeee9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0cbd2] disabled:opacity-45";
const serif = "font-normal leading-none tracking-[-.045em] [font-family:var(--display,var(--font-playfair,Didot)),serif]";
const slots = [0, 1, 2] as const;

function ForceNewRound({ busy, onConfirm }: { busy: boolean; onConfirm: () => void }) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button type="button" disabled={busy} className={`${control} min-h-11 border border-[var(--line,#b4a09c55)] px-3 text-sm`} onClick={() => setConfirming(true)}>
        Yine de yeni tur aç
      </button>
    );
  }

  return (
    <div className="text-sm">
      <p>Bu tur kapanacak ve yeni deste açılacak.</p>
      <div className="flex flex-wrap gap-x-4">
        <button type="button" disabled={busy} className={`${control} min-h-11 font-semibold`} onClick={() => {
          setConfirming(false);
          onConfirm();
        }}>Onayla</button>
        <button type="button" className={`${control} min-h-11 text-[var(--muted,#cfb9b8)]`} onClick={() => setConfirming(false)}>Vazgeç</button>
      </div>
    </div>
  );
}

interface ExitingCard {
  id: number;
  key: number;
  item: CatalogItem;
  decision: SwipeDecision;
  startX: number;
  flipAngle: number;
  velocityX?: number;
  distance: number;
}

function SwipeExit({ exit, preferredProviders, onComplete }: {
  exit: ExitingCard;
  preferredProviders: ProviderId[];
  onComplete: (key: number) => void;
}) {
  const reduceMotion = useReducedMotion();
  const x = useMotionValue(exit.startX);
  const rotate = useTransform(x, getSwipeRotation);
  const watched = exit.decision === "watched";
  const direction = exit.decision === "like" ? 1 : -1;
  const transition = exit.velocityX === undefined
    ? { duration: 0.24, ease: [0.32, 0.72, 0, 1] } as const
    : {
        type: "spring", stiffness: 260, damping: 28, mass: 0.75,
        velocity: Math.max(-2600, Math.min(2600, exit.velocityX)), restDelta: 8,
      } as const;

  return (
    <motion.article
      className="absolute inset-0 h-full select-none"
      style={{ perspective: 1200, x, rotate: reduceMotion ? -1.4 : rotate }}
      initial={{ x: exit.startX, y: 0, scale: 1, opacity: 1 }}
      animate={reduceMotion ? { opacity: 0 } : watched
        ? { y: -26, scale: 0.96, opacity: 0 }
        : { x: direction * exit.distance }}
      transition={watched || reduceMotion ? { duration: reduceMotion ? 0.1 : 0.2 } : transition}
      onAnimationComplete={() => onComplete(exit.key)}
    >
      <motion.div className="relative size-full" style={{ ...flipperStyle, rotateY: exit.flipAngle }}>
        <div className={frontFaceClass} style={frontFaceStyle}>
          <SwipeCardContent item={exit.item} preferredProviders={preferredProviders} slot={0} />
          {!watched && !reduceMotion && <SwipeFeedback dragX={x} />}
        </div>
        {exit.flipAngle !== 0 && <SwipeCardBack item={exit.item} preferredProviders={preferredProviders} flipped />}
      </motion.div>
    </motion.article>
  );
}

export function SwipeDeck({
  deck, mySwipedIds, watchedMediaIds, preferredProviders, restoredMediaId, canUndo, busy,
  isHost, allMembersFinished, finishedCount, totalMembers, stale, claimNudge, onDecision, onUndo, onNewRound,
}: SwipeDeckProps) {
  const card = useRef<SwipeCardHandle>(null);
  const visibleIds = useRef<number[]>([]);
  const lastCommit = useRef<{ id: number; key: number }>(null);
  const exitKey = useRef(0);
  const [exiting, setExiting] = useState<ExitingCard[]>([]);
  const sharedDragX = useMotionValue(0);
  const reduceMotion = useReducedMotion();
  const instructionsId = useId();
  const swiped = new Set(mySwipedIds);
  const watched = new Set(watchedMediaIds);
  const remaining = new Map(deck
    .filter(({ id }) => !swiped.has(id) && !watched.has(id))
    .map((item) => [item.id, item]));
  const total = new Set([...remaining.keys(), ...mySwipedIds]).size;
  const position = Math.min(total, total - remaining.size + 1);

  // Keep every visible face in place when a background sync reorders the deck.
  const candidates = new Set([
    ...(restoredMediaId === undefined ? [] : [restoredMediaId]),
    ...visibleIds.current,
    ...remaining.keys(),
  ]);
  const visible = Array.from(candidates)
    .flatMap((id) => remaining.get(id) ?? [])
    .slice(0, 3);
  const activeId = visible[0]?.id;
  const hasActiveCard = activeId !== undefined && !stale;
  const staleWithCardsLeft = stale && activeId !== undefined;
  const promotionX = exiting.at(-1)?.startX ?? 0;

  useLayoutEffect(() => {
    visibleIds.current = visible.map(({ id }) => id);
  }, [visible]);

  useLayoutEffect(() => {
    lastCommit.current = null;
    sharedDragX.jump(0);
  }, [activeId, sharedDragX, stale]);

  useEffect(() => {
    if (activeId === undefined || busy || stale || reduceMotion || !claimNudge()) return;
    animate(sharedDragX, [0, 11, -6, 0], { duration: 0.6, times: [0, 0.32, 0.66, 1] });
  }, [activeId, busy, claimNudge, reduceMotion, sharedDragX, stale]);

  function commit(item: CatalogItem, decision: SwipeDecision, velocityX: number | undefined, flipAngle: number) {
    if (busy || stale || item.id !== activeId || lastCommit.current?.id === item.id) return;

    const exit = {
      id: item.id,
      key: ++exitKey.current,
      item,
      decision,
      startX: sharedDragX.get(),
      flipAngle,
      velocityX,
      distance: window.innerWidth + 80,
    };
    lastCommit.current = exit;
    setExiting((current) => [...current, exit]);
    sharedDragX.stop();
    sharedDragX.set(0);
    onDecision(item.id, decision);
  }

  function removeExit(key: number) {
    if (lastCommit.current?.key === key) lastCommit.current = null;
    setExiting((current) => current.filter((exit) => exit.key !== key));
  }

  const vote = useCallback((decision: SwipeDecision) => {
    if (!busy && !stale) card.current?.choose(decision);
  }, [busy, stale]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      const target = event.target;
      if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey
        || (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, dialog, [role="dialog"]')))) return;

      const key = event.key.toLowerCase();
      if (busy || stale) return;
      if (canUndo && (key === "z" || key === "backspace")) {
        event.preventDefault();
        onUndo();
      } else if (activeId !== undefined && (key === "arrowleft" || key === "arrowright")) {
        event.preventDefault();
        vote(key === "arrowleft" ? "pass" : "like");
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [activeId, busy, canUndo, onUndo, stale, vote]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="mt-2.5 mb-2.5 sm:mt-4 sm:mb-4 flex items-end justify-between gap-3">
        <h1 className={`${serif} text-[clamp(35px,10vw,47px)]`}>Bu gece seç</h1>
        <span aria-label="Kart sırası" className="shrink-0 pb-1 text-xs tabular-nums text-[var(--muted,#cfb9b8)]">
          {String(position).padStart(2, "0")} / {total}
        </span>
      </header>

      <div className="relative mr-[13px] ml-[9px] min-h-[360px] max-h-[640px] flex-1 max-sm:min-h-[var(--play-deck-min-height,360px)] sm:flex-none sm:h-[clamp(480px,calc(100svh-252px),640px)]">
        {hasActiveCard && visible.map((item, index) => ({ item, slot: slots[index] })).reverse().map(({ item, slot }) => (
          <SwipeCard
            key={item.id}
            ref={slot === 0 ? card : undefined}
            slot={slot}
            dragX={sharedDragX}
            promotionX={promotionX}
            item={item}
            preferredProviders={preferredProviders}
            busy={busy}
            instructionsId={instructionsId}
            onDecision={commit}
          />
        ))}
        {!hasActiveCard && (
          <section className="absolute inset-0 grid h-full content-center justify-items-start gap-4 rounded-[3px] border border-[var(--line,#b4a09c55)] bg-[var(--soft,#542a3b)] px-6 py-9 sm:px-[30px]">
            <h2 className={`${serif} max-w-[16ch] text-[clamp(32px,9vw,41px)]`}>
              {staleWithCardsLeft ? "Yeni bir tura hazır mısınız?" : allMembersFinished ? "Bu turda ortak seçim çıkmadı." : "Kartlarını bitirdin"}
            </h2>
            {allMembersFinished || staleWithCardsLeft ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onNewRound(false)}
                className={`${control} mt-1 min-h-11 bg-[#ded0c9] px-3.5 text-sm font-semibold text-[#301721] hover:bg-[#f3e1db] hover:text-[#301721]`}
              >
                <RotateCcw aria-hidden="true" size={16} strokeWidth={1.5} /> Yeni tur başlat
              </button>
            ) : (
              <>
                <p role="status" className="max-w-[29ch] text-sm text-[var(--muted,#cfb9b8)]">
                  Diğer üyeler hâlâ seçiyor ({finishedCount}/{totalMembers} bitirdi). Ortak seçim burada açılacak.
                </p>
                {isHost && <ForceNewRound busy={busy} onConfirm={() => onNewRound(true)} />}
              </>
            )}
          </section>
        )}
        <div inert className="pointer-events-none absolute inset-0 z-30">
          {exiting.filter((exit) => exit.id !== restoredMediaId).map((exit) => (
            <SwipeExit key={exit.key} exit={exit} preferredProviders={preferredProviders} onComplete={removeExit} />
          ))}
        </div>
      </div>

      {hasActiveCard && (
        <div className="mt-2.5 sm:mt-3.5 flex items-center gap-2 px-1 text-[13px] text-[var(--muted,#cfb9b8)] sm:px-2">
          <button type="button" className={`${control} min-h-11`} disabled={busy} onClick={() => vote("pass")}>
            <ArrowLeft aria-hidden="true" size={16} strokeWidth={1.5} /> Geç
          </button>
          <span aria-hidden="true" className="h-px flex-1 bg-[var(--line,#b4a09c55)]" />
          <span id={instructionsId} className="whitespace-nowrap">Kartı kaydır</span>
          <span aria-hidden="true" className="h-px flex-1 bg-[var(--line,#b4a09c55)]" />
          <button type="button" className={`${control} min-h-11`} disabled={busy} onClick={() => vote("like")}>
            İzleyelim <ArrowRight aria-hidden="true" size={16} strokeWidth={1.5} />
          </button>
        </div>
      )}

      {!stale && (
        <div className="mt-1 flex justify-center pt-1 pb-0.5 text-[13px] text-[var(--muted,#cfb9b8)] sm:mt-auto">
          <button type="button" className={`${control} min-h-10`} disabled={!canUndo || busy} onClick={onUndo}>
            <Undo2 aria-hidden="true" size={16} strokeWidth={1.5} /> Geri al
          </button>
        </div>
      )}
    </div>
  );
}
