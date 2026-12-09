import { useId } from "react";

export function ArchMark({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 26"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path d="M2 23V13a10 10 0 0 1 20 0v10M6 23V13a6 6 0 0 1 12 0v10M10 23V13a2 2 0 0 1 4 0v10" />
    </svg>
  );
}

export function HeroArches({ className }: { className?: string }) {
  const gradientId = useId();

  return (
    <svg className={className} viewBox="0 0 396 180" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#d4a1ab" />
          <stop offset="1" stopColor="#d4a1ab" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${gradientId})`} opacity=".5">
        <path d="M17 180V100a181 77 0 0 1 362 0v80" />
        <path d="M23 180V101a175 71 0 0 1 350 0v79" />
        <path d="M29 180V102a169 65 0 0 1 338 0v78" />
        <path d="M35 180V103a163 59 0 0 1 326 0v77" />
      </g>
    </svg>
  );
}
