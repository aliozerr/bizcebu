"use client";

import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_DECK_SIZE,
  DECK_SIZE_OPTIONS,
  type AvatarId,
  type DeckSize,
  MOOD_OPTIONS,
  TR_PROVIDERS,
  type GuestProfile,
  type MediaFormat,
  type MoodId,
  type ProviderId,
  type RoomSnapshot,
} from "@/types/bizcebu";
import { ArchMark, HeroArches } from "./ArchMark";

import { AvatarBadge, AvatarPicker } from "./AvatarBadge";

const formatOptions: ReadonlyArray<{ id: MediaFormat; label: string }> = [
  { id: "movie", label: "Film" },
  { id: "tv", label: "Dizi" },
  { id: "both", label: "İkisi" },
];

export async function requestJson<T>(
  url: string,
  options: RequestInit,
  errorMessage: string,
): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options });
  if (response.ok) return response.json();

  const body = await response.json().catch(() => null);
  const message = body?.error ?? body?.message;
  throw new Error(
    response.status < 500 && typeof message === "string" ? message : errorMessage,
  );
}

export function SessionHeader({ label }: { label: string }) {
  return (
    <header className="gs-mast">
      <Link href="/" className="gs-wordmark">
        <ArchMark className="gs-mark" />
        Bizce Bu
      </Link>
      <span className="gs-mast-note">{label}</span>
    </header>
  );
}

export function ProviderField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ProviderId[];
  onChange: (value: ProviderId[]) => void;
}) {
  return (
    <fieldset className="gs-field" aria-describedby="gs-provider-note">
      <legend>{label}</legend>
      <div className="gs-platforms flex! flex-wrap gap-1.5!">
        {TR_PROVIDERS.map((provider) => (
          <label className="gs-choice flex-auto px-2.5! text-[12.5px]! whitespace-nowrap" key={provider.id}>
            <input
              type="checkbox"
              name="provider"
              value={provider.id}
              aria-label={provider.label}
              checked={value.includes(provider.id)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...value, provider.id]
                    : value.filter((id) => id !== provider.id),
                )
              }
            />
            <Check aria-hidden="true" size={12} strokeWidth={2} />
            <span>{provider.label}</span>
          </label>
        ))}
      </div>
      <p id="gs-provider-note" className="gs-small gs-provider-note">
        GAİN, TOD ve Tabii’de doğrulanmış sınırlı seçki.
      </p>
    </fieldset>
  );
}

export function NicknameField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="gs-field gs-name">
      <span>
        Adın <span className="gs-optional">İsteğe bağlı</span>
      </span>
      <input
        className="gs-text-input"
        name="nickname"
        autoComplete="nickname"
        maxLength={32}
        placeholder="Örn. Deniz"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function DeckSizeField({ deckSize, onChange }: { deckSize: DeckSize; onChange: (size: DeckSize) => void }) {
  return (
    <fieldset className="gs-field gs-deck-size">
      <legend>Deste boyutu <output>{deckSize} yapım</output></legend>
      <input className="gs-slider" type="range" min={0} max={3} step={1}
        value={DECK_SIZE_OPTIONS.indexOf(deckSize)} aria-label="Deste boyutu" aria-valuetext={`${deckSize} yapım`}
        onChange={event => onChange(DECK_SIZE_OPTIONS[event.target.valueAsNumber])} />
      <div className="gs-slider-steps">
        {DECK_SIZE_OPTIONS.map(size => (
          <button key={size} type="button" aria-pressed={size === deckSize} onClick={() => onChange(size)}>{size}</button>
        ))}
      </div>
    </fieldset>
  );
}

export default function SetupScreen() {
  const router = useRouter();
  const edited = useRef(new Set<string>());
  const [recentSpace, setRecentSpace] = useState<GuestProfile["recentSpace"]>(null);
  const [format, setFormat] = useState<MediaFormat>("both");
  const [providers, setProviders] = useState<ProviderId[]>(["netflix", "prime"]);
  const [mood, setMood] = useState<MoodId | null>(null);
  const [shortRuntime, setShortRuntime] = useState(false);
  const [avatarId, setAvatarId] = useState<AvatarId | null>(null);
  const [deckSize, setDeckSize] = useState<DeckSize>(DEFAULT_DECK_SIZE);
  const [nickname, setNickname] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;
    const timeout = window.setTimeout(() => controller.abort(), 6000);

    requestJson<{ profile: GuestProfile }>(
      "/api/guest",
      { signal: controller.signal },
      "Profil yüklenemedi.",
    )
      .then(({ profile }) => {
        if (!mounted) return;
        if (!edited.current.has("avatar")) setAvatarId(profile.avatarId ?? null);
        if (!edited.current.has("deck")) setDeckSize(profile.preferredDeckSize ?? DEFAULT_DECK_SIZE);
        setRecentSpace(profile.recentSpace);
        if (!edited.current.has("format")) setFormat(profile.preferredFormat);
        if (!edited.current.has("providers")) setProviders(profile.selectedProviders);
        if (!edited.current.has("duration")) setShortRuntime(profile.preferShortRuntime);
        if (!edited.current.has("nickname")) setNickname(profile.nickname ?? "");
      })
      .catch(() => {
        // Oda açma isteği de misafir oturumu oluşturabilir.
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (mounted) setLoadingProfile(false);
      });

    return () => {
      mounted = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  async function openRoom(pairSpaceId?: string) {
    if (loadingProfile || sending) return;
    if (providers.length === 0) {
      setError("Devam etmek için en az bir platform seç.");
      document.querySelector<HTMLInputElement>('.gs-platforms input[name="provider"]')?.focus();
      return;
    }

    const failure = "Oda açılamadı. Tekrar dene.";
    setError("");
    setSending(true);
    try {
      const { room } = await requestJson<{ room: RoomSnapshot }>(
        "/api/rooms",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mediaFormat: format,
            selectedProviders: providers,
            selectedMood: mood ?? undefined,
            preferShortRuntime: shortRuntime,
            nickname: nickname.trim() || undefined,
            avatarId,
            deckSize,
            pairSpaceId,
          }),
        },
        failure,
      );
      router.push(`/r/${encodeURIComponent(room.code)}`);
    } catch (cause) {
      setError(cause instanceof TypeError || !(cause instanceof Error) ? failure : cause.message);
      setSending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void openRoom();
  }

  const durationLabel = format === "tv" ? "≤ 35 dk bölüm" : "<100 dk";
  const recentContent = recentSpace && (
    <>
      <span className="gs-faces" aria-hidden="true">
        {recentSpace.displayLabel.split(/\s*&\s*/).slice(0, 2).map((name, index) => (
          <AvatarBadge key={index} size="sm" tone={index === 0 ? "primary" : "secondary"}
            avatarId={recentSpace.memberAvatars?.[index]} fallbackInitial={name} />
        ))}
      </span>
      <span>
        <span className="gs-small">Son Salonun:</span>
        <strong>{recentSpace.displayLabel}</strong>
      </span>
      <ArrowRight size={20} strokeWidth={1.5} aria-hidden="true" />
    </>
  );

  return (
    <main className="gs-stage" aria-label="Oda kurulumu">
      <SessionHeader label="Oda kurulumu" />

      {recentSpace && (
        recentSpace.lastRoomCode ? (
          <Link
            className="gs-resume"
            href={`/r/${encodeURIComponent(recentSpace.lastRoomCode)}`}
            prefetch={false}
          >
            {recentContent}
          </Link>
        ) : (
          <button
            className="gs-resume"
            type="button"
            disabled={sending}
            onClick={() => void openRoom(recentSpace.id)}
          >
            {recentContent}
          </button>
        )
      )}

      <section className="gs-hero">
        <HeroArches className="gs-hero-art" />
        <h1 className="gs-display">
          Bu gece<br />
          <em>birlikte seçin.</em>
        </h1>
        <p>Bir oda açın, iki dakikada karar verin.</p>
      </section>

      <form id="room-setup" className="gs-form" onSubmit={submit} onChange={() => setError("")}>
        <fieldset className="gs-field">
          <legend>Ne izleyelim?</legend>
          <div className="gs-segments">
            {formatOptions.map((option) => (
              <label className="gs-choice" key={option.id}>
                <input
                  type="radio"
                  name="format"
                  value={option.id}
                  checked={format === option.id}
                  onChange={() => {
                    edited.current.add("format");
                    setFormat(option.id);
                  }}
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>

        <ProviderField
          label="Hangi platformlar?"
          value={providers}
          onChange={(value) => {
            edited.current.add("providers");
            setProviders(value);
          }}
        />

        <fieldset className="gs-field">
          <legend>Bu gecenin modu <span className="gs-optional">İsteğe bağlı</span></legend>
          <div className="gs-moods">
            {MOOD_OPTIONS.map((option) => (
              <label className="gs-choice" key={option.id}>
                <input
                  type="checkbox"
                  name="mood"
                  value={option.id}
                  checked={mood === option.id}
                  onChange={(event) => setMood(event.target.checked ? option.id : null)}
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="gs-duration">
          <span>
            <strong>{durationLabel}</strong>
            {format === "both" && (
              <span id="gs-short-note" className="gs-small">Dizilerde ≤ 35 dk bölüm</span>
            )}
          </span>
          <span className="gs-switch">
            <input
              type="checkbox"
              role="switch"
              aria-label={durationLabel}
              aria-describedby={format === "both" ? "gs-short-note" : undefined}
              checked={shortRuntime}
              onChange={(event) => {
                edited.current.add("duration");
                setShortRuntime(event.target.checked);
              }}
            />
          </span>
        </label>

        <DeckSizeField deckSize={deckSize} onChange={value => {
          edited.current.add("deck");
          setDeckSize(value);
        }} />

        <NicknameField
          value={nickname}
          onChange={(value) => {
            edited.current.add("nickname");
            setNickname(value);
          }}
        />
        <AvatarPicker value={avatarId} fallbackInitial={nickname.trim() || "A"} onChange={value => {
          edited.current.add("avatar");
          setAvatarId(value);
        }} />
      </form>

      <footer className="gs-footer">
        {error && <p className="gs-error" role="alert">{error}</p>}
        <button className="gs-cta" type="submit" form="room-setup" disabled={loadingProfile || sending}>
          {sending ? "Oda açılıyor…" : "Odayı aç"}
          <ArrowRight size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <p className="gs-small">Tek linkle katılın. Hesap gerekmez.</p>
      </footer>
    </main>
  );
}
