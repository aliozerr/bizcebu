"use client";

import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef } from "react";
import { AvatarBadge } from "@/components/gece-seansi/AvatarBadge";
import type { AnyAvatarId, MatchRecord } from "@/types/bizcebu";
import { EditorialPoster } from "./EditorialPoster";

export interface MatchRevealMember {
  avatarId?: AnyAvatarId | null;
  initial: string;
}

export interface MatchRevealProps {
  match: MatchRecord;
  members?: MatchRevealMember[];
  memberAvatars?: [AnyAvatarId | null, AnyAvatarId | null];
  memberInitials: [string, string];
  onComplete: () => void;
}

const convergence = 0.32;
const curtain = 0.78;
const settle = 0.28;
const meetEase = [0.42, 0, 0.2, 1] as const;
const bloomEase = [0.16, 1, 0.3, 1] as const;
const orbColors = [
  { face: "bg-[#f5dfd6] text-[#3a1c28]", halo: "rgba(245,223,214,.42)" },
  { face: "bg-[#d99aa8] text-[#faeee9]", halo: "rgba(217,154,168,.42)" },
  { face: "bg-[#e2b681]", halo: "rgba(226,182,129,.38)" },
  { face: "bg-[#b4d2ca]", halo: "rgba(180,210,202,.36)" },
  { face: "bg-[#abafd4]", halo: "rgba(171,175,212,.38)" },
  { face: "bg-[#e5a39c]", halo: "rgba(229,163,156,.38)" },
] as const;

function Monogram({ avatarId, initial, index, count }: MatchRevealMember & { index: number; count: number }) {
  const angle = (2 * Math.PI * index) / count - Math.PI / 2;
  const x0 = count === 2 ? (index === 0 ? -108 : 108) : Math.cos(angle) * 104;
  const y0 = count === 2 ? -54 : Math.sin(angle) * 104;
  const size = count <= 2 ? "lg" : count <= 4 ? "md" : "sm";
  const haloSize = count <= 2 ? "size-[82px]" : count <= 4 ? "size-[68px]" : "size-[58px]";
  const { face, halo } = orbColors[index];

  return (
    <motion.div
      initial={{ x: x0, y: y0, scale: 0.84, opacity: 1 }}
      animate={{ x: [x0, x0 * 0.5, 0], y: [y0, count === 2 ? -67 : y0 * 0.5 - 10, 0], scale: [0.84, 1.06, 1.5], opacity: 0 }}
      transition={{
        x: { duration: convergence, ease: meetEase },
        y: { duration: convergence, ease: meetEase },
        scale: { duration: convergence + 0.2, times: [0, convergence / (convergence + 0.2), 1], ease: [meetEase, bloomEase] },
        opacity: { delay: convergence, duration: 0.2, ease: "easeOut" },
      }}
      className={`relative grid ${haloSize} place-items-center [grid-area:1/1]`}
    >
      <span
        className="absolute -inset-11 mix-blend-screen"
        style={{ background: `radial-gradient(circle, ${halo} 0%, transparent 71%)` }}
      />
      <span className={`${face} relative grid size-full place-items-center rounded-full border border-[#faeee999] font-serif text-[32px] leading-none`}>
        <AvatarBadge avatarId={avatarId} fallbackInitial={initial} tone={index ? "secondary" : "primary"} size={size} />
      </span>
    </motion.div>
  );
}

function ShockwaveRing({ className, from, to, peak, delay, duration }: {
  className: string;
  from: number;
  to: number;
  peak: number;
  delay: number;
  duration: number;
}) {
  const length = delay + duration;

  return (
    <motion.div
      initial={{ scale: from, opacity: 0 }}
      animate={{ scale: to, opacity: [0, 0, peak, 0] }}
      transition={{
        scale: { delay, duration, ease: bloomEase },
        opacity: { duration: length, times: [0, delay / length, (delay + 0.001) / length, 1] },
      }}
      className={`size-[120px] rounded-full [grid-area:1/1] ${className}`}
    />
  );
}

export function MatchReveal({ match, memberInitials, memberAvatars, members, onComplete }: MatchRevealProps) {
  const orbs = (members && members.length > 0 ? members : [
    { avatarId: memberAvatars?.[0], initial: memberInitials[0] },
    { avatarId: memberAvatars?.[1], initial: memberInitials[1] },
  ]).slice(0, 6);
  const reduceMotion = useReducedMotion();
  const completed = useRef(false);
  const skip = useRef<HTMLButtonElement>(null);
  const finish = useCallback(() => {
    if (completed.current) return;
    completed.current = true;
    onComplete();
  }, [onComplete]);

  useEffect(() => {
    skip.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Tab") {
        event.preventDefault();
        skip.current?.focus({ preventScroll: true });
        return;
      }
      if (event.key !== "Escape" && event.key !== " " && event.code !== "Space") return;
      event.preventDefault();
      event.stopPropagation();
      finish();
    }
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [finish]);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Ortak seçim"
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ delay: reduceMotion ? 0 : curtain, duration: reduceMotion ? 0.14 : settle, ease: "easeInOut" }}
      onAnimationComplete={finish}
      className="fixed inset-0 z-50 mx-auto flex max-w-[460px] flex-col items-center justify-center overflow-hidden bg-[#1c0c12f2]"
    >
      {!reduceMotion && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-content-center place-items-center">
          <motion.div
            initial={{ scale: 0.18, opacity: 0 }}
            animate={{ scale: 2.7, opacity: [0, 0.95, 0] }}
            transition={{ delay: convergence, duration: 0.52, ease: bloomEase }}
            className="size-[210px] bg-[radial-gradient(circle,rgba(250,238,233,0.52)_0%,rgba(226,191,196,0.22)_42%,transparent_72%)] mix-blend-screen [grid-area:1/1]"
          />
          <ShockwaveRing className="border-[1.5px] border-[#f7e1d7]" from={0.25} to={3.4} peak={0.85} delay={convergence} duration={0.56} />
          <ShockwaveRing className="border border-[#e2bfc4]" from={0.2} to={3.9} peak={0.55} delay={convergence + 0.09} duration={0.62} />
          {orbs.map((member, index) => (
            <Monogram key={index} {...member} index={index} count={orbs.length} />
          ))}
        </div>
      )}

      <motion.div
        initial={reduceMotion ? false : { scale: 0.86, y: 20, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        transition={{
          type: "spring", stiffness: 310, damping: 28, mass: 0.9, delay: 0.37,
          opacity: { delay: 0.37, duration: 0.22, ease: "easeOut" },
        }}
        className="relative w-full px-8 text-center"
      >
        <div className="h-[clamp(150px,39svh,335px)]">
          <EditorialPoster item={match.media} fit="contain" priority="high" />
        </div>
        <p className="mt-4 text-xs font-semibold tracking-[.12em] text-[#f7e1d7]">Ortak seçim</p>
        <p className="mt-1.5 font-serif text-[clamp(26px,8vw,38px)] leading-tight text-balance">{match.media.titleTr}</p>
        {!reduceMotion && (
          <motion.div
            aria-hidden="true"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ delay: curtain, duration: settle, ease: bloomEase }}
            className="mx-auto mt-3 h-px w-32 bg-[#f7e1d7]"
          />
        )}
      </motion.div>

      <button
        ref={skip}
        type="button"
        aria-label="Eşleşme animasyonunu geç"
        onClick={finish}
        className="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f0cbd2]"
      />
    </motion.div>
  );
}
