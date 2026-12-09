"use client";

import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useId, useRef, type JSX } from "react";

export interface RoundRevealProps {
  roundNumber: number;
  onComplete: () => void;
}

const sweep = [0.16, 1, 0.3, 1] as const;
const fan = [
  { x: -32, y: 6, rotate: -11, zIndex: 0 },
  { x: 0, y: -6, rotate: 0, zIndex: 1 },
  { x: 32, y: 6, rotate: 11, zIndex: 0 },
] as const;

export function RoundReveal({ roundNumber, onComplete }: RoundRevealProps): JSX.Element {
  const reduceMotion = useReducedMotion();
  const titleId = useId();
  const completed = useRef(false);
  const skip = useRef<HTMLButtonElement>(null);
  const finish = useCallback(() => {
    if (completed.current) return;
    completed.current = true;
    onComplete();
  }, [onComplete]);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const skipButton = skip.current;
    skipButton?.focus({ preventScroll: true });
    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected
        && (document.activeElement === skipButton || document.activeElement === document.body)) {
        previousFocus.focus({ preventScroll: true });
      }
    };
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

  const rule = !reduceMotion && (
    <motion.div
      aria-hidden="true"
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 0.28, ease: sweep }}
      className="h-px w-44 bg-[#e2bfc4]"
    />
  );

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ delay: reduceMotion ? 0 : 0.62, duration: reduceMotion ? 0.14 : 0.2, ease: "easeInOut" }}
      onAnimationComplete={finish}
      className="fixed inset-0 z-50 mx-auto flex max-w-[460px] flex-col items-center justify-center overflow-hidden bg-[#1c0c12f5]"
    >
      {rule}
      {!reduceMotion && (
        <div aria-hidden="true" className="mt-7 grid h-[132px] place-items-center">
          {fan.map(({ x, y, rotate, zIndex }) => (
            <motion.div
              key={x}
              initial={{ x: 0, y: 0, rotate: 0 }}
              animate={{ x, y, rotate }}
              style={{ zIndex }}
              transition={{ type: "spring", delay: 0.1, stiffness: 360, damping: 28, mass: 0.85 }}
              className="relative h-[116px] w-[78px] rounded-[4px] border border-[#a87f8c] bg-[#43222f] shadow-[0_12px_28px_#17081199] [grid-area:1/1]"
            >
              <div className="absolute inset-2 rounded-[2px] border border-[#e2bfc466] [border-inline-style:dashed]" />
            </motion.div>
          ))}
        </div>
      )}

      <motion.div
        initial={reduceMotion ? false : { y: 10, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.16, duration: 0.46, ease: sweep }}
        className="px-6 py-5 text-center"
      >
        <p className="text-[11px] tracking-[.14em] text-[#e2bfc4]">YENİ DESTE AÇILDI</p>
        <h2 id={titleId} className="mt-1.5 font-serif text-[clamp(30px,9vw,44px)] leading-tight tracking-[-.045em]">
          {roundNumber}. Tur başlıyor
        </h2>
      </motion.div>
      {rule}

      <button
        ref={skip}
        type="button"
        aria-label="Yeni tur animasyonunu geç"
        onClick={finish}
        className="absolute inset-0 z-10 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f0cbd2]"
      />
    </motion.div>
  );
}
