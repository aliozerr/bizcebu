"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CatalogItem, PosterTheme } from "@/types/bizcebu";

function Motif({ motif, accent, ink, bg }: PosterTheme) {
  switch (motif) {
    case "window":
      return (
        <>
          <path d="M60 335V174a100 100 0 0 1 200 0v161Z" fill={ink} opacity=".22" />
          <circle cx="202" cy="153" r="38" fill={accent} opacity=".83" />
          <path d="M61 274q49-33 99-12t99 2v73H61Z" fill={bg} />
          <path d="M74 326V174a86 86 0 0 1 172 0v152M160 75v251M61 229h198M46 335h228m-219 8h210" fill="none" stroke={ink} opacity=".75" />
          <path d="M63 337 0 420h320l-63-83Z" fill={accent} opacity=".12" />
        </>
      );
    case "horizon":
      return (
        <>
          <circle cx="204" cy="198" r="64" fill={accent} opacity=".8" />
          <path d="M0 255 54 216l67 36 37-18 47 21 47-24 68 18v171H0Z" fill={bg} />
          <path d="M0 282q76-21 146 0t174-1v139H0Z" fill={ink} opacity=".18" />
          <path d="M182 280h64m-83 12h99m-74 15h47m-65 19h88m-118 26h142" stroke={accent} opacity=".74" />
          <path d="M0 366q57-24 107 0t213 4v50H0Z" fill={bg} />
        </>
      );
    case "staircase":
      return (
        <>
          <path d="M118 300V140a61 61 0 0 1 122 0v160Z" fill={accent} opacity=".45" />
          <path d="M138 301V147a41 41 0 0 1 82 0v154" fill="none" stroke={ink} opacity=".65" />
          <path d="M-10 391h50v-31h45v-31h45v-31h45v-31h45v-31h45v-31h64v215H-10Z" fill={bg} />
          <path d="M-10 391h50v-31h45v-31h45v-31h45v-31h45v-31h45v-31h64M40 391h289M85 360h244m-199-31h199m-154-31h154m-109-31h109m-64-31h64" fill="none" stroke={ink} opacity=".64" />
          <path d="m0 321 311-213M24 306v26m65-70v24m66-70v28m67-73v25m66-69v26" fill="none" stroke={accent} opacity=".58" />
        </>
      );
    case "observatory":
      return (
        <>
          <g fill="none" stroke={ink} opacity=".62">
            <ellipse cx="157" cy="192" rx="118" ry="51" transform="rotate(-27 157 192)" />
            <circle cx="157" cy="192" r="85" strokeDasharray="1 5" />
            <path d="M75 152h14m-7-7v14m142-21h12m-6-6v12m14 54h12m-6-6v12" />
          </g>
          <circle cx="157" cy="192" r="43" fill={accent} opacity=".74" />
          <path d="M0 362 64 325h192l64 36v59H0ZM94 326a66 66 0 0 1 132 0Z" fill={bg} stroke={ink} strokeOpacity=".55" />
          <path d="M112 324a48 48 0 0 1 96 0m-48-65v65m-96 18h192" fill="none" stroke={ink} opacity=".53" />
        </>
      );
    case "coast":
      return (
        <>
          <path d="M0 207q48-31 94-8l54 30-51 43L0 325Z" fill={ink} opacity=".25" />
          <path d="M0 311q126-78 142-95t55-23q-36 32-10 45t-33 40Q98 303 50 381L0 405Z" fill={accent} opacity=".72" />
          <path d="M0 341q123-78 157-87t14-29q-13-13 43-34M0 355q117-75 160-88t28-37q-13-14 31-36M15 364q130-79 167-92t15-39q-12-15 38-40" fill="none" stroke={ink} opacity=".8" />
          <path d="m233 313 24-14 26 5-23-1Zm-36 44 17-12 22 2-19 1Z" fill={ink} opacity=".7" />
        </>
      );
    case "city":
      return (
        <>
          <circle cx="219" cy="154" r="47" fill={accent} opacity=".7" />
          <path d="M0 343v-93h39v-36h28v81h27V175h36v21h20v125h22v-84h44v-28h22v87h18v-45h42v48h22v121H0Z" fill={ink} opacity=".29" />
          <path d="M0 420V248l82 27v145m238 0V227l-89 43v150M96 420v-75h37v-24h57v24h27v75" fill={bg} stroke={accent} strokeOpacity=".44" />
          <path d="m14 277 51 17m-51 6 51 17m-51 6 51 17m179-47 55-25m-55 46 55-24m-55 46 55-24M128 370h64m-64 14h64" fill="none" stroke={ink} opacity=".55" />
        </>
      );
    case "manor":
      return (
        <>
          <path d="M0 357q81-34 160-14t160-7v84H0Z" fill={accent} opacity=".22" />
          <path d="M49 340V218l47-36 40 33v-48l25-33 25 33v48l39-33 46 36v122Z" fill={bg} stroke={ink} strokeOpacity=".67" />
          <path d="M36 227l60-47 40 33m50 0 39-33 59 47m-152-57 29-39 29 39M47 340h227M147 340v-50a14 14 0 0 1 28 0v50" fill="none" stroke={ink} opacity=".73" />
          <path d="M82 228h28v41H82Zm129 0h28v41h-28ZM150 185h22v40h-22Z" fill={accent} opacity=".79" />
          <path d="M96 228v41m129-41v41m-64-84v40" stroke={bg} />
        </>
      );
    case "desert":
      return (
        <>
          <circle cx="187" cy="174" r="54" fill={accent} opacity=".82" />
          <path d="M0 270q55 5 105-19t215-31v200H0Z" fill={ink} opacity=".25" />
          <path d="M0 323q77 0 142-48t178-31v176H0Z" fill={accent} opacity=".55" />
          <path d="M0 369q74-53 153-24t167-32v107H0Z" fill={bg} />
          <path d="M0 337q68-5 142-49t178-35M0 382q74-53 153-24t167-32M0 398q74-53 153-24t167-32" fill="none" stroke={ink} opacity=".49" />
        </>
      );
  }
}

function PosterArtwork({ item, fit, framed }: { item: CatalogItem; fit: "cover" | "contain"; framed: boolean }) {
  const gradientId = useId();
  const { bg, accent, ink, director } = item.posterTheme;
  const words = item.titleTr.toLocaleUpperCase("tr-TR").split(/\s+/);
  const lines = words.reduce<string[]>((result, word) => {
    const last = result.at(-1);
    if (last && (last.length + word.length < 19 || result.length === 3)) {
      result[result.length - 1] = `${last} ${word}`;
    } else {
      result.push(word);
    }
    return result;
  }, []);

  return (
    <svg
      aria-hidden="true"
      className={fit === "contain"
        ? `block max-h-full max-w-full aspect-[2/3] h-auto w-auto rounded-[2px] ${framed ? "border border-[#a87f8c55]" : ""}`
        : "block size-full"}
      width={320}
      height={480}
      style={fit === "contain" ? { backgroundColor: bg } : undefined}
      viewBox="0 0 320 420"
      preserveAspectRatio={fit === "contain" ? "xMidYMid meet" : "xMidYMid slice"}
    >
      <defs>
        <linearGradient id={gradientId} x2="1" y2="1">
          <stop stopColor={accent} stopOpacity=".35" />
          <stop offset=".7" stopColor={bg} stopOpacity="0" />
          <stop offset="1" stopColor="#1c0c12" stopOpacity=".55" />
        </linearGradient>
      </defs>
      <path d="M0 0h320v420H0Z" fill={bg} />
      <path d="M0 0h320v420H0Z" fill={`url(#${gradientId})`} />
      <Motif {...item.posterTheme} />
      <path d="M17 18h286v384H17Z" fill="none" stroke={ink} opacity=".32" />
      <text x="31" y="55" fill={ink} className="[font-family:var(--font-playfair,Didot),serif]">
        {lines.map((line, index) => (
          <tspan x="31" dy={index === 0 ? 0 : 24} fontSize={Math.min(26, 380 / line.length)} key={index}>
            {line}
          </tspan>
        ))}
      </text>
      {director && (
        <text x="32" y="391" fill={ink} fontSize="9" letterSpacing="1.8">
          {director.toLocaleUpperCase("tr-TR")}
        </text>
      )}
    </svg>
  );
}

export function EditorialPoster({
  item,
  fit = "contain",
  priority = "auto",
  framed = true,
}: {
  item: CatalogItem;
  fit?: "cover" | "contain";
  priority?: "high" | "low" | "auto";
  framed?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const imgRef = useRef<HTMLImageElement>(null);
  const url = item.posterUrl;
  const isLoaded = Boolean(url) && loadedUrl === url;

  useEffect(() => {
    if (url && imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setLoadedUrl(url);
    }
  }, [url]);

  const poster = !url || failedUrl === url ? (
    <PosterArtwork item={item} fit={fit} framed={framed} />
  ) : (
    <>
      {!isLoaded && (
        <div
          aria-hidden="true"
          className={fit === "contain"
            ? "pointer-events-none absolute inset-0 flex items-center justify-center p-2.5 sm:p-3"
            : "pointer-events-none absolute inset-0"}
        >
          <PosterArtwork item={item} fit={fit} framed={framed} />
        </div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={url}
        alt=""
        fetchPriority={priority}
        loading={priority === "auto" ? undefined : "eager"}
        draggable={false}
        decoding="async"
        className={fit === "contain"
          ? `relative block max-h-full max-w-full h-auto w-auto object-contain rounded-[2px] motion-safe:transition-opacity motion-safe:duration-150 ${isLoaded ? "opacity-100" : "opacity-0"} ${framed ? "border border-[#a87f8c55] shadow-[0_10px_28px_rgba(16,5,10,0.62)]" : ""}`
          : `relative block size-full object-cover motion-safe:transition-opacity motion-safe:duration-150 ${isLoaded ? "opacity-100" : "opacity-0"}`}
        onLoad={() => setLoadedUrl(url)}
        onError={() => setFailedUrl(url)}
      />
    </>
  );

  return fit === "contain" ? (
    <div className="relative flex size-full items-center justify-center p-2.5 sm:p-3 bg-[radial-gradient(ellipse_at_50%_42%,#3a1a27_0%,#240f18_78%,#1c0c12_100%)]">
      {poster}
    </div>
  ) : (
    <div className="relative size-full">
      {poster}
    </div>
  );
}

const sentenceSegmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("tr", { granularity: "sentence" })
  : undefined;

export function MediaDetails({ item, platformLabel, clampSynopsis = true }: {
  item: CatalogItem;
  platformLabel: string;
  clampSynopsis?: boolean;
}) {
  const synopsis = item.overviewTr.trim();
  const firstSentence = sentenceSegmenter?.segment(synopsis).containing(0)?.segment.trim()
    ?? synopsis.match(/^.*?[.!?](?=\s+\p{Lu}|$)/u)?.[0]
    ?? synopsis;

  return (
    <>
      <p className="mt-1.5 text-xs leading-snug text-[var(--muted,#cfb9b8)]">
        {item.releaseYear > 0 && `${item.releaseYear} · `}
        {item.runtimeMinutes > 0 && `${item.runtimeMinutes} dk${item.mediaType === "tv" ? " · 1. bölüm" : ""} · `}
        <strong className="font-semibold text-[var(--ink,#faeee9)]">{platformLabel}</strong>
      </p>
      {firstSentence && <p className={`mt-2 text-sm leading-snug ${clampSynopsis ? "line-clamp-2" : ""}`}>{firstSentence}</p>}
    </>
  );
}
