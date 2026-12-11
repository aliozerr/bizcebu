"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface Props { children: ReactNode; label: string; selectedKey?: string | null; className?: string }

function behavior(): ScrollBehavior {
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

export function ScrollRail({ children, label, selectedKey, className = "" }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(selectedKey);
  const drag = useRef<{ x: number; left: number } | null>(null);
  const dragged = useRef(false);
  const [edges, setEdges] = useState({ left: false, right: false });
  const childCount = Children.count(children);
  useEffect(() => {
    const rail = ref.current;
    if (!rail) return;
    const update = () => {
      const left = rail.scrollLeft > 1;
      const right = rail.scrollWidth - rail.clientWidth - rail.scrollLeft > 1;
      setEdges(prev => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    const observer = new ResizeObserver(update);
    observer.observe(rail);
    for (const child of rail.children) observer.observe(child);
    rail.addEventListener("scroll", update, { passive: true });
    update();
    return () => { observer.disconnect(); rail.removeEventListener("scroll", update); };
  }, [childCount]);
  useEffect(() => {
    if (previous.current === selectedKey) return;
    previous.current = selectedKey;
    const rail = ref.current;
    const item = rail?.querySelector<HTMLElement>('[data-selected="true"]');
    if (!rail || !item) return;
    const bounds = rail.getBoundingClientRect();
    // A saved profile can arrive while the picker is below the fold.
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
      const center = item.getBoundingClientRect().left + item.offsetWidth / 2;
      rail.scrollBy({ left: center - bounds.left - rail.clientWidth / 2, behavior: behavior() });
    } else {
      item.scrollIntoView({ inline: "center", block: "nearest", behavior: behavior() });
    }
  }, [selectedKey]);
  return <div className="gs-rail-wrap">
    <div ref={ref} role="group" aria-label={label} className={`gs-rail overflow-x-auto snap-x snap-proximity overscroll-x-contain ${className}`}
      onPointerDown={e => {
        dragged.current = false;
        if (e.pointerType === "mouse" && e.button === 0) drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft };
      }}
      onPointerMove={e => {
        if (!drag.current || e.buttons !== 1 || e.pointerType !== "mouse") return;
        const delta = e.clientX - drag.current.x;
        if (!dragged.current && Math.abs(delta) < 5) return;
        dragged.current = true;
        e.currentTarget.style.scrollSnapType = "none";
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.scrollLeft = drag.current.left - delta;
      }}
      onPointerUp={e => { drag.current = null; e.currentTarget.style.scrollSnapType = ""; }}
      onPointerCancel={e => { drag.current = null; e.currentTarget.style.scrollSnapType = ""; }}
      onPointerLeave={e => { if (drag.current && !e.currentTarget.hasPointerCapture?.(e.pointerId)) drag.current = null; }}
      onClickCapture={e => {
        if (dragged.current && e.detail !== 0) { e.preventDefault(); e.stopPropagation(); }
        dragged.current = false;
      }}>{children}</div>
    {(["left", "right"] as const).map(side => edges[side] && <div key={side} className={`gs-rail-fade ${side}`}>
      <button type="button" aria-label={side === "left" ? "Sola kaydır" : "Sağa kaydır"}
        className="gs-rail-btn hidden [@media(pointer:fine)]:sm:grid"
        onClick={() => ref.current?.scrollBy({ left: ref.current.clientWidth * (side === "left" ? -.7 : .7), behavior: behavior() })}>
        {side === "left" ? <ChevronLeft size={14}/> : <ChevronRight size={14}/>}
      </button></div>)}
  </div>;
}
