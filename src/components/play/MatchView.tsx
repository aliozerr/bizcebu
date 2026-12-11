"use client";

import { ArrowUpRight, Clock3, List, RotateCcw, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import {
  getPlatformActionLink,
  type CatalogItem,
  type MatchRecord,
  type ProviderId,
} from "@/types/bizcebu";
import { EditorialPoster, MediaDetails } from "./EditorialPoster";

export interface MatchViewProps {
  match: MatchRecord;
  shortlist: MatchRecord[];
  likedItems: CatalogItem[];
  preferredProviders: ProviderId[];
  busy: boolean;
  justRevealed?: boolean;
  onNewRound: () => void;
  onShortlist: (matchId: string, shortlisted: boolean) => void;
}

const serif = "font-normal leading-none tracking-[-.045em] [font-family:var(--display,var(--font-playfair,Didot)),serif]";
const control = "inline-flex min-h-11 items-center gap-2 rounded-[3px] text-[var(--muted,#cfb9b8)] hover:text-[#faeee9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0cbd2] disabled:opacity-45";
const primary = "flex min-h-[54px] w-full items-center justify-between gap-3 rounded-[3px] bg-[#ded0c9] px-4 text-sm font-bold text-[#301721] hover:bg-[#f3e1db] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0cbd2] disabled:opacity-45";

const providerSuffix: Record<ProviderId, string> = {
  netflix: "’te", prime: "’da", disney: "’ta", max: "’te",
  mubi: "’de", gain: "’de", tod: "’da", tabii: "’de",
};

const clock = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

async function copyTitle(title: string) {
  try {
    await navigator.clipboard.writeText(title);
    toast.success("Başlık panoya kopyalandı");
  } catch {
    toast.error("Başlık kopyalanamadı", { description: title });
  }
}

function platformLabel(action: ReturnType<typeof getPlatformActionLink>) {
  if (action.actionVerb === "ara") {
    if (action.providerId === "tod") return "TOD’u aç";
    if (action.providerId === "tabii") return "Tabii’yi aç";
  }
  return `${action.providerLabel}${providerSuffix[action.providerId]} ${action.actionVerb}`;
}

function PlatformLink({ item, providers, className }: {
  item: CatalogItem;
  providers: ProviderId[];
  className: string;
}) {
  const action = getPlatformActionLink(item, providers);
  return (
    <a
      className={className}
      href={action.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={action.requiresClipboardCopy ? () => void copyTitle(item.titleTr) : undefined}
    >
      {platformLabel(action)}
      <ArrowUpRight size={18} strokeWidth={1.5} aria-hidden="true" />
    </a>
  );
}

function DrawerSection({ title, entries, emptyMessage, providers }: {
  title: string;
  entries: { id: string | number; media: CatalogItem }[];
  emptyMessage: string;
  providers: ProviderId[];
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-4">
      <h3 id={titleId} className="text-sm font-semibold text-[var(--mark,#e2bfc4)]">{title}</h3>
      {entries.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--muted,#cfb9b8)]">{emptyMessage}</p>
      ) : (
        <ul>
          {entries.map(({ id, media }) => (
            <li key={id} className="flex items-center justify-between gap-3 border-b border-[var(--line,#b4a09c55)] py-2">
              <span className="min-w-0">
                <strong className="block wrap-anywhere text-sm font-semibold">{media.titleTr}</strong>
                {media.runtimeMinutes > 0 && <span className="text-xs text-[var(--muted,#cfb9b8)]">{media.runtimeMinutes} dk</span>}
              </span>
              <PlatformLink item={media} providers={providers} className={`${control} shrink-0 text-xs`} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FinishTime({ minutes, isSeries }: { minutes: number; isSeries: boolean }) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    if (minutes <= 0) return;
    let timer: number;
    const update = () => {
      const current = Date.now();
      setNow(current);
      timer = window.setTimeout(update, 60_000 - current % 60_000);
    };
    update();
    return () => window.clearTimeout(timer);
  }, [minutes]);

  if (minutes <= 0) return null;
  const end = now === undefined ? undefined : new Date(now + minutes * 60_000);
  return (
    <p className="mt-4 flex min-h-[50px] items-center justify-between gap-3 border-y border-[var(--line,#b4a09c55)] text-[13px] text-[var(--muted,#cfb9b8)]">
      <span className="flex items-center gap-2">
        <Clock3 aria-hidden="true" className="shrink-0" size={17} strokeWidth={1.5} />
        {isSeries ? "İlk bölümün tahmini bitişi" : "Şimdi başlarsanız tahmini bitiş"}
      </span>
      <time dateTime={end?.toISOString()} className="text-lg font-semibold tabular-nums text-[var(--ink,#faeee9)]">
        {end ? clock.format(end) : "—"}
      </time>
    </p>
  );
}

function voteSummary({ totalMembers, voterCount }: MatchRecord) {
  if (totalMembers === 2 && voterCount === 2) return "İkiniz de izlemek istediniz";
  if (totalMembers > 2 && voterCount === totalMembers) return `${totalMembers} kişi de izlemek istedi`;
  const suffix = ["’ı", "’i", "’si", "’ü", "’ü", "’i", "’sı", "’si", "’i", "’u"];
  const tensSuffix = ["’ü", "’u", "’si", "’u", "’ı", "’si", "’ı", "’i", "’i", "’ı"];
  const ending = voterCount % 10
    ? suffix[voterCount % 10]
    : tensSuffix[Math.floor((voterCount % 100) / 10)];
  return `${totalMembers} kişiden ${voterCount}${ending} seçti`;
}

export function MatchView({
  match, shortlist, likedItems, preferredProviders, busy, justRevealed,
  onNewRound, onShortlist,
}: MatchViewProps) {
  const panel = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const reduceMotion = useReducedMotion();
  const animateEntrance = justRevealed && !reduceMotion;
  const item = match.media;
  const provider = getPlatformActionLink(item, preferredProviders);
  const saved = shortlist.some(({ id }) => id === match.id);
  const shortlistedMediaIds = new Set(shortlist.map(({ media }) => media.id));
  const myLiked = likedItems.filter(({ id }) => !shortlistedMediaIds.has(id));

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [match.id, justRevealed]);

  return (
    <>
      <motion.header
        initial={animateEntrance ? { y: 8, opacity: 0 } : false}
        animate={animateEntrance ? { y: 0, opacity: 1 } : undefined}
        transition={{ duration: 0.26, ease: "easeOut" }}
        className="flex min-h-[clamp(118px,18svh,176px)] flex-col items-center justify-center gap-2.5 text-center"
      >
        <h1 ref={heading} tabIndex={-1} className={`${serif} text-[clamp(44px,12vw,60px)] outline-none focus:outline-none focus-visible:outline-none`}>Perde açılıyor.</h1>
        <p className="text-sm text-[var(--mark,#e2bfc4)] sm:text-[15px]">{voteSummary(match)}</p>
      </motion.header>

      <figure className="h-[clamp(205px,38svh,360px)]">
        <EditorialPoster key={item.id} item={item} fit="contain" priority="high" />
      </figure>

      <section className="mx-auto max-w-[36ch] pt-3.5 text-center" aria-labelledby="match-title">
        <h2 id="match-title" className={`${serif} wrap-anywhere text-[clamp(32px,9vw,42px)]`}>{item.titleTr}</h2>
        <MediaDetails item={item} platformLabel={provider.providerLabel} clampSynopsis={false} />
      </section>

      <FinishTime minutes={item.runtimeMinutes} isSeries={item.mediaType === "tv"} />

      <motion.footer
        initial={animateEntrance ? { y: 10, opacity: 0 } : false}
        animate={animateEntrance ? { y: 0, opacity: 1 } : undefined}
        transition={{ duration: 0.3, delay: 0.06, ease: "easeOut" }}
        className="mt-auto pt-4"
      >
        <PlatformLink item={item} providers={preferredProviders} className={primary} />
        <div className="mt-1.5 flex items-center justify-between px-0.5 text-[13px]">
          <button type="button" disabled={busy} className={control} onClick={onNewRound}>
            <RotateCcw aria-hidden="true" size={16} strokeWidth={1.5} /> Yeni tur
          </button>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-controls="match-shortlist"
            className={control}
            onClick={() => panel.current?.showModal()}
          >
            <List aria-hidden="true" size={16} strokeWidth={1.5} /> Kısa liste
          </button>
        </div>
      </motion.footer>

      <dialog
        ref={panel}
        id="match-shortlist"
        aria-labelledby="shortlist-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            const rect = event.currentTarget.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
              event.currentTarget.close();
            }
          }
        }}
        className="fixed inset-x-0 top-auto bottom-0 mx-auto my-0 max-h-[min(500px,90svh)] w-full max-w-[460px] overflow-y-auto overscroll-contain border-t border-[#b28b95] bg-[var(--bg,#321621)] text-[var(--ink,#faeee9)] backdrop:bg-[#1c0c12b3]"
      >
        <div className="px-6 pt-5 pb-[max(24px,env(safe-area-inset-bottom))] sm:px-8">
          <header className="flex items-center justify-between gap-3">
            <h2 id="shortlist-title" className={`${serif} text-[38px]`}>Kısa liste</h2>
            <button type="button" aria-label="Kısa listeyi kapat" autoFocus className={`${control} justify-center px-3`} onClick={() => panel.current?.close()}>
              <X aria-hidden="true" size={20} strokeWidth={1.5} />
            </button>
          </header>
          <DrawerSection
            title="Ortak kısa liste"
            entries={shortlist}
            emptyMessage="Ortak kısa liste henüz boş."
            providers={preferredProviders}
          />
          <DrawerSection
            title="Bu turda beğendiklerin"
            entries={myLiked.map(media => ({ id: media.id, media }))}
            emptyMessage="Kısa liste dışında beğeni yok."
            providers={preferredProviders}
          />
          <button type="button" disabled={busy} className={`${primary} mt-4`} onClick={() => onShortlist(match.id, !saved)}>
            {saved ? "Bu seçimi listeden çıkar" : "Bu seçimi listeye kaydet"}
            <List aria-hidden="true" size={18} strokeWidth={1.5} />
          </button>
        </div>
      </dialog>
    </>
  );
}
