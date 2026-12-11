"use client";

import {
  animate, motion, useDragControls, useMotionTemplate, useMotionValue,
  useReducedMotion, useTransform, type MotionValue,
} from "motion/react";
import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { getPlatformActionLink, type CatalogItem, type ProviderId, type SwipeDecision } from "@/types/bizcebu";
import { EditorialPoster, MediaDetails } from "./EditorialPoster";

export interface SwipeCardHandle {
  choose: (decision: SwipeDecision) => void;
}

interface SwipeCardProps extends CardContentProps {
  ref?: Ref<SwipeCardHandle>;
  slot: 0 | 1 | 2;
  dragX: MotionValue<number>;
  promotionX: number;
  busy: boolean;
  instructionsId: string;
  onDecision: (item: CatalogItem, decision: SwipeDecision, velocityX: number | undefined, flipAngle: number) => void;
}

interface CardContentProps {
  item: CatalogItem & { trailerYtKey?: string | null };
  preferredProviders: ProviderId[];
}

interface MediaExtra {
  overviewTr: string | null;
  director: string | null;
  cast: string[];
  trailerYtKey: string | null;
  voteAverage: number | null;
  seasonCount?: number | null;
}

const mediaCache = new Map<string, MediaExtra>();
const cardChrome = "absolute inset-0 flex h-full min-w-0 flex-col overflow-hidden rounded-[5px] border border-[var(--card-line,#a87f8c)] shadow-[0_15px_37px_#1708118a]";
export const frontFaceClass = `${cardChrome} bg-[#43222f]`;
export const frontFaceStyle = {
  backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden", transform: "rotateY(0deg) translateZ(1px)",
} as const;
export const flipperStyle = { transformStyle: "preserve-3d", WebkitTransformStyle: "preserve-3d" } as const;
const cardTitle = "line-clamp-2 shrink-0 wrap-anywhere font-normal text-[clamp(21px,5.6vw,25px)] sm:text-[clamp(25px,6vw,30px)] leading-[1.04] tracking-[-.045em] [font-family:var(--display,var(--font-playfair,Didot)),serif]";
const returnControl = "inline-flex min-h-9 shrink-0 items-center rounded-[3px] px-1 text-xs text-[#e2bfc4] hover:text-[#faeee9]";
const noFlip = "button, a, [data-no-flip]";
const snapBack = { type: "spring", stiffness: 460, damping: 32, mass: 0.9 } as const;
const promotion = { type: "spring", stiffness: 380, damping: 32, mass: 0.95 } as const;
const restAngle = -1.4;

export function getSwipeRotation(x: number) {
  const travel = Math.max(-1, Math.min(1, x / 190));
  return restAngle + travel * (travel < 0 ? 15.6 : 16.9);
}

export function SwipeCardContent({
  item, preferredProviders, slot, titleId,
}: CardContentProps & { slot: SwipeCardProps["slot"]; titleId?: string }) {
  return (
    <>
      <div className="pointer-events-none min-h-0 flex-1 overflow-hidden bg-[#321621]">
        <EditorialPoster item={item} fit="contain" priority={slot === 0 ? "high" : "low"} />
      </div>
      <div className="flex h-[138px] shrink-0 flex-col overflow-hidden bg-[#43222f] px-4 py-2 sm:h-[158px] sm:px-[18px] [&>p]:mt-1 [&>p:first-of-type]:truncate [&>p:first-of-type]:leading-[15px] [&>p:nth-of-type(2)]:leading-4">
        {slot !== 2 && (
          <>
            <h2 id={titleId} className={cardTitle}>
              {item.titleTr}
            </h2>
            <MediaDetails item={item} platformLabel={getPlatformActionLink(item, preferredProviders).providerLabel} />
          </>
        )}
        {slot === 0 && <span className="mt-auto flex items-center justify-end gap-1 text-[11px] leading-[14px] text-[#e2bfc4cc]">Özet için dokun</span>}
      </div>
    </>
  );
}

export function SwipeCardBack({
  item, preferredProviders, flipped, titleId, onReturn,
}: CardContentProps & { flipped: boolean; titleId?: string; onReturn?: () => void }) {
  const mediaKey = `${item.mediaType}:${item.tmdbId}`;
  const canLoad = flipped && !!onReturn;
  const reduceMotion = useReducedMotion();
  const [failedKey, setFailedKey] = useState<string>();
  const [loaded, setLoaded] = useState<{ key: string; details: MediaExtra }>();
  const details = loaded?.key === mediaKey ? loaded.details : mediaCache.get(mediaKey);

  useEffect(() => {
    if (!canLoad) return;
    const cached = mediaCache.get(mediaKey);
    if (cached) {
      mediaCache.delete(mediaKey);
      mediaCache.set(mediaKey, cached);
      return;
    }
    const controller = new AbortController();
    let disposed = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10_000);
    setFailedKey(undefined);

    async function loadDetails() {
      try {
        const response = await fetch(`/api/media/${item.mediaType}/${item.tmdbId}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`Media details: ${response.status}`);
        const payload: { details: MediaExtra; available?: boolean } = await response.json();
        if (!disposed && !controller.signal.aborted) {
          if (payload.available !== false) {
            mediaCache.delete(mediaKey);
            while (mediaCache.size >= 48) {
              const oldestKey = mediaCache.keys().next().value;
              if (oldestKey === undefined) break;
              mediaCache.delete(oldestKey);
            }
            mediaCache.set(mediaKey, payload.details);
          }
          setLoaded({ key: mediaKey, details: payload.details });
        }
      } catch {
        if (!disposed && (timedOut || !controller.signal.aborted)) setFailedKey(mediaKey);
      } finally {
        clearTimeout(timer);
      }
    }

    void loadDetails();
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [canLoad, item.mediaType, item.tmdbId, mediaKey]);

  const platformLabel = getPlatformActionLink(item, preferredProviders).providerLabel;
  const score = details?.voteAverage ?? item.voteAverage;
  const overview = details?.overviewTr?.trim() || item.overviewTr;
  const trailer = details?.trailerYtKey ?? item.trailerYtKey;
  const credits = details?.cast.slice(0, 4).join(", ");
  const returnButton = (
    <button type="button" data-no-flip onClick={onReturn} className={returnControl}>Karta dön</button>
  );

  return (
    <div
      inert={!flipped || !onReturn}
      className={`${cardChrome} bg-[#381a26] p-4 sm:p-[18px] ${flipped ? "" : "pointer-events-none"}`}
      style={{ ...frontFaceStyle, transform: "rotateY(180deg) translateZ(1px)" }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#e2bfc444] pb-1">
        <p className="text-[11px] uppercase tracking-[.14em] text-[#e2bfc4]">Program notu</p>
        {score > 0 && <span className="ml-auto shrink-0 rounded-full border border-[#e2bfc455] px-2 py-0.5 text-[11px] tabular-nums text-[#faeee9]">TMDB {score.toFixed(1)}</span>}
        {returnButton}
      </div>

      <div tabIndex={canLoad ? 0 : undefined} className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain pt-3 pr-1 focus-visible:-outline-offset-2">
        <h2 id={titleId} className={cardTitle}>{item.titleTr}</h2>
        {item.originalTitle && item.originalTitle.trim() !== item.titleTr.trim() && (
          <p className="mt-1 text-sm wrap-anywhere text-[#cfb9b8]">{item.originalTitle}</p>
        )}
        <p className="mt-1.5 text-xs text-[#e2bfc4]">
          {item.releaseYear > 0 && `${item.releaseYear} · `}
          {item.runtimeMinutes > 0 && `${item.runtimeMinutes} dk${item.mediaType === "tv" ? " · 1. bölüm" : ""} · `}
          {platformLabel}
        </p>
        {item.normalizedGenres.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {item.normalizedGenres.map((genre) => (
              <li key={genre} className="rounded-full border border-[#e2bfc444] px-2 py-0.5 text-[11px] text-[#e2bfc4]">{genre}</li>
            ))}
          </ul>
        )}
        {overview && <p className="my-3 text-sm leading-relaxed wrap-anywhere">{overview}</p>}
        {canLoad && !details && failedKey !== mediaKey && (
          <p role="status" className="mb-2 text-xs text-[#e2bfc4cc]">Detaylar yükleniyor…</p>
        )}
        {(details?.director || credits) && (
          <motion.dl
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.15 }}
            className="mb-2 grid gap-1.5 text-xs leading-relaxed text-[#e2bfc4]"
          >
            {details?.director && (
              <div>
                <dt className="inline font-semibold text-[#faeee9]">{item.mediaType === "tv" ? "Yaratıcı" : "Yönetmen"}</dt>{" · "}
                <dd className="inline">{details.director}</dd>
              </div>
            )}
            {credits && (
              <div>
                <dt className="inline font-semibold text-[#faeee9]">Oyuncular</dt>{" · "}
                <dd className="inline">{credits}</dd>
              </div>
            )}
          </motion.dl>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#e2bfc444] pt-1">
        {trailer && (
          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(trailer)}`}
            target="_blank"
            rel="noopener noreferrer"
            data-no-flip
            className={`${returnControl} underline underline-offset-4`}
          >
            Fragmanı izle
          </a>
        )}
        <div className="ml-auto">{returnButton}</div>
      </div>
    </div>
  );
}

export function SwipeFeedback({ dragX }: { dragX: MotionValue<number> }) {
  const likeOpacity = useTransform(dragX, [12, 95], [0, 1]);
  const passOpacity = useTransform(dragX, [-95, -12], [1, 0]);
  const likeScale = useTransform(likeOpacity, [0, 1], [0.92, 1]);
  const passScale = useTransform(passOpacity, [0, 1], [0.92, 1]);
  const stamp = "absolute top-14 z-20 rounded-[2px] border border-current bg-[#321621eb] px-2.5 py-1 text-[clamp(16px,5vw,23px)] leading-tight font-extrabold tracking-[.08em] will-change-[transform,opacity]";

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <motion.div style={{ opacity: likeOpacity }} className="swipe-rim-like absolute inset-0" />
      <motion.div style={{ opacity: passOpacity }} className="swipe-rim-pass absolute inset-0" />
      <motion.span style={{ opacity: likeOpacity, scale: likeScale, rotate: -10 }} className={`${stamp} left-4 text-[#f7e1d7]`}>
        İZLEYELİM
      </motion.span>
      <motion.span style={{ opacity: passOpacity, scale: passScale, rotate: 10 }} className={`${stamp} right-4 text-[#fac3cb]`}>
        GEÇ
      </motion.span>
    </div>
  );
}

export function SwipeCard({
  ref, item, preferredProviders, slot, dragX, promotionX, busy, instructionsId, onDecision,
}: SwipeCardProps) {
  const titleId = useId();
  const backTitleId = useId();
  const active = slot === 0;
  const [flipped, setFlipped] = useState(false);
  const article = useRef<HTMLElement>(null);
  const pointerStart = useRef<{ id: number; x: number; y: number }>(null);
  const dragged = useRef(false);
  const dragging = useRef(false);
  const reduceMotion = useReducedMotion();
  const dragControls = useDragControls();
  const flipAngle = useMotionValue(0);
  const lastSlot = useRef(slot);
  const depth = useMotionValue<number>(slot);
  const progress = useTransform(dragX, [-160, 0, 160], [1, 0, 1]);
  const releaseProgress = Math.min(1, Math.abs(promotionX) / 160);

  // Drag advances the background immediately. The depth spring bridges slot changes.
  const visibleDepth = useTransform(() => {
    const dragProgress = progress.get();
    const currentDepth = depth.get();
    if (lastSlot.current !== slot) {
      return reduceMotion || lastSlot.current < slot ? slot : Math.max(0, currentDepth - releaseProgress);
    }
    return Math.max(0, currentDepth - (active || reduceMotion ? 0 : dragProgress));
  });
  const pose = useTransform(visibleDepth, [0, 1, 2], {
    x: [0, 11, 17],
    y: [0, 9, 14],
    rotate: [restAngle, 4.1, 6.2],
    scale: [1, 0.955, 0.91],
    opacity: [1, 0.78, 0.45],
  });
  const translate = useMotionTemplate`${pose.x}px`;
  const dragRotate = useTransform(dragX, [-190, 0, 190], [-17, restAngle, 15.5]);
  const rotate = useTransform(() => {
    const angle = pose.rotate.get();
    const dragAngle = dragRotate.get();
    return active && !reduceMotion ? angle + dragAngle - restAngle : angle;
  });

  useLayoutEffect(() => {
    const previous = lastSlot.current;
    lastSlot.current = slot;
    if (previous === slot) return;
    if (reduceMotion || previous < slot) {
      depth.jump(slot);
      return;
    }

    depth.jump(Math.max(0, depth.get() - releaseProgress));
    animate(depth, slot, promotion);
  }, [depth, reduceMotion, releaseProgress, slot]);

  useLayoutEffect(() => () => depth.stop(), [depth]);

  useLayoutEffect(() => {
    setFlipped(false);
    flipAngle.jump(0);
    pointerStart.current = null;
  }, [flipAngle, item.id, slot]);

  useLayoutEffect(() => {
    if (active && busy && dragging.current) {
      dragControls.cancel();
      dragging.current = false;
      dragX.jump(0);
    }
  }, [active, busy, dragControls, dragX]);

  function choose(decision: SwipeDecision, velocityX?: number) {
    if (active && !busy && !dragging.current) onDecision(item, decision, velocityX, flipAngle.get());
  }

  useImperativeHandle(ref, () => ({ choose }));

  function showFront() {
    article.current?.focus({ preventScroll: true });
    setFlipped(false);
  }

  return (
    <motion.article
      ref={article}
      style={{
        perspective: 1200,
        x: active ? dragX : undefined,
        translate, y: pose.y, rotate, scale: pose.scale, opacity: pose.opacity,
      }}
      drag={active && !busy && !flipped ? "x" : false}
      dragControls={dragControls}
      dragListener={false}
      dragMomentum={false}
      onPointerDown={active ? (event) => {
        if (busy || !event.isPrimary || event.button !== 0 || (event.target as Element).closest(noFlip)) return;
        pointerStart.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        dragged.current = false;
        if (!flipped) dragControls.start(event);
      } : undefined}
      onPointerMove={(event) => {
        const start = pointerStart.current;
        if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 6) {
          dragged.current = true;
        }
      }}
      onPointerUp={(event) => {
        const start = pointerStart.current;
        if (start?.id !== event.pointerId) return;
        pointerStart.current = null;
        if (active && !busy && !dragged.current && !(event.target as Element).closest(noFlip)
          && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) {
          setFlipped((current) => !current);
        }
      }}
      onPointerCancel={(event) => {
        if (pointerStart.current?.id === event.pointerId) pointerStart.current = null;
      }}
      onPointerLeave={(event) => {
        if (pointerStart.current?.id === event.pointerId) pointerStart.current = null;
      }}
      onDragStart={() => {
        dragged.current = true;
        dragging.current = true;
      }}
      onDragEnd={(event, { offset, velocity }) => {
        dragging.current = false;
        const flick = Math.abs(offset.x) > 22 && Math.abs(velocity.x) > 480
          && Math.sign(offset.x) === Math.sign(velocity.x);
        if (!busy && event.type !== "pointercancel" && (Math.abs(offset.x) > 90 || flick)) {
          choose(offset.x > 0 ? "like" : "pass", velocity.x);
        } else if (reduceMotion) {
          dragX.jump(0);
        } else {
          animate(dragX, 0, snapBack);
        }
      }}
      onKeyDown={active ? (event) => {
        if (event.defaultPrevented || event.repeat || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key === "escape" && flipped) {
          event.preventDefault();
          showFront();
        } else if (!busy && !dragging.current && (key === "i" || (key === "enter" && !(event.target as Element).closest(noFlip)))) {
          event.preventDefault();
          if (flipped) showFront();
          else {
            article.current?.focus({ preventScroll: true });
            setFlipped(true);
          }
        }
      } : undefined}
      tabIndex={active ? 0 : undefined}
      aria-hidden={active ? undefined : true}
      aria-labelledby={active ? (flipped ? backTitleId : titleId) : undefined}
      aria-describedby={active ? instructionsId : undefined}
      aria-keyshortcuts={active ? "Enter I Escape" : undefined}
      className={`absolute inset-0 h-full select-none will-change-transform ${active
        ? `z-20 rounded-[5px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f0cbd2] ${flipped ? "" : "touch-none cursor-grab active:cursor-grabbing"}`
        : "pointer-events-none"}`}
    >
      <motion.div
        className="relative size-full"
        style={{ ...flipperStyle, rotateY: flipAngle }}
        animate={{ rotateY: flipped ? 180 : 0 }}
        transition={reduceMotion ? { duration: 0.01 } : { type: "spring", stiffness: 290, damping: 28, mass: 0.9 }}
      >
        <div className={`${frontFaceClass} ${flipped ? "pointer-events-none" : ""}`} style={frontFaceStyle} inert={flipped}>
          <SwipeCardContent item={item} preferredProviders={preferredProviders} slot={slot} titleId={titleId} />
          {active && <SwipeFeedback dragX={dragX} />}
        </div>
        {active && <SwipeCardBack item={item} preferredProviders={preferredProviders} flipped={flipped} titleId={backTitleId} onReturn={showFront} />}
      </motion.div>
    </motion.article>
  );
}
