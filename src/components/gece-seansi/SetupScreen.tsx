"use client";

import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_DECK_SIZE, GROUP_SIZE_OPTIONS, DEFAULT_GROUP_SIZE, type GroupSize,
  DECK_SIZE_OPTIONS,
  type AnyAvatarId,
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
import { HeroArches } from "./ArchMark";
import { requestJson, SessionHeader } from "./session-chrome";

export { requestJson, SessionHeader } from "./session-chrome";

import { ScrollRail } from "./ScrollRail";
import { normalizeAvatar, AvatarBadge, AvatarPicker } from "./AvatarBadge";

const formatOptions: ReadonlyArray<{ id: MediaFormat; label: string }> = [
  { id: "movie", label: "Film" },
  { id: "tv", label: "Dizi" },
  { id: "both", label: "İkisi" },
];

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

function nicknameLimit(avatarId: AvatarId | null): number {
  const maxNameLength = avatarId ? 32 - avatarId.length - 2 : 32;
  return maxNameLength;
}

export function useGuestIdentity() {
  const [identity, setIdentity] = useState<{ avatarId: AvatarId | null; nickname: string }>({
    avatarId: null,
    nickname: "",
  });

  const updateIdentity = useCallback((updates: { avatarId?: AnyAvatarId | null; nickname?: string }) => {
    setIdentity((current) => {
      const avatarId = updates.avatarId === undefined ? current.avatarId : normalizeAvatar(updates.avatarId);
      const maxNameLength = nicknameLimit(avatarId);
      const nickname = updates.nickname ?? current.nickname;
      return { avatarId, nickname: nickname.slice(0, maxNameLength).replace(/[\uD800-\uDBFF]$/, "") };
    });
  }, []);

  return { ...identity, updateIdentity };
}

export function NicknameField({
  nickname,
  avatarId,
  onChange,
}: {
  nickname: string;
  avatarId: AvatarId | null;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const maxNameLength = nicknameLimit(avatarId);
  const showCount = nickname.length >= maxNameLength - 4;

  return (
    <div className="gs-field gs-name">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id}>
          Adın <span className="gs-optional">İsteğe bağlı</span>
        </label>
        {showCount && (
          <span id={`${id}-count`} className="gs-small font-normal tabular-nums">
            {nickname.length}/{maxNameLength}
          </span>
        )}
      </div>
      <input
        id={id}
        className="gs-text-input"
        name="nickname"
        autoComplete="nickname"
        maxLength={maxNameLength}
        aria-describedby={showCount ? `${id}-count` : undefined}
        placeholder="Örn. Deniz"
        value={nickname}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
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
  const [maxMembers, setMaxMembers] = useState<GroupSize>(DEFAULT_GROUP_SIZE);
  const { avatarId, nickname, updateIdentity } = useGuestIdentity();
  const [deckSize, setDeckSize] = useState<DeckSize>(DEFAULT_DECK_SIZE);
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
        updateIdentity({
          ...(!edited.current.has("avatar") ? { avatarId: profile.avatarId ?? null } : {}),
          ...(!edited.current.has("nickname") ? { nickname: profile.nickname ?? "" } : {}),
        });
        if (!edited.current.has("deck")) setDeckSize(profile.preferredDeckSize ?? DEFAULT_DECK_SIZE);
        setRecentSpace(profile.recentSpace);
        if (!edited.current.has("format")) setFormat(profile.preferredFormat);
        if (!edited.current.has("providers")) setProviders(profile.selectedProviders);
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
  }, [updateIdentity]);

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
            preferShortRuntime: false,
            maxMembers:
              pairSpaceId && recentSpace && !(typeof edited !== "undefined" && edited.current.has("capacity"))
                ? Math.min(6, Math.max(2, recentSpace.memberAvatars?.length ?? maxMembers))
                : maxMembers,
            nickname: nickname.trim(),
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

  const recentContent = recentSpace && (
    <>
      <span className="gs-faces" aria-hidden="true">
        {recentSpace.displayLabel.split(recentSpace.displayLabel.includes(" & ") ? /\s*&\s*/ : /\s*,\s*/).filter(Boolean).slice(0, 3).map((name, index) => (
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

        <fieldset className="gs-field">
          <legend>Kaç kişiyiz?</legend>
          <div className="gs-group-row">{GROUP_SIZE_OPTIONS.map(size => (
            <label className="gs-choice" key={size}>
              <input
                type="radio"
                name="capacity"
                checked={maxMembers === size}
                onChange={() => {
                  edited.current.add("capacity");
                  setMaxMembers(size);
                }}
              />
              {size}
            </label>
          ))}</div>
          <p className="gs-small gs-provider-note">Link en fazla {maxMembers} kişiye açıktır · Ortak eşleşme için herkesin beğenisi gerekir</p>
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
          <ScrollRail className="gs-moods" label="Bu gecenin modu" selectedKey={mood}>
            {MOOD_OPTIONS.map((option) => (
              <label className="gs-choice" data-selected={mood === option.id ? "true" : undefined} key={option.id}>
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
          </ScrollRail>
        </fieldset>

        <DeckSizeField deckSize={deckSize} onChange={value => {
          edited.current.add("deck");
          setDeckSize(value);
        }} />

        <NicknameField
          nickname={nickname}
          avatarId={avatarId}
          onChange={(value) => {
            edited.current.add("nickname");
            updateIdentity({ nickname: value });
          }}
        />
        <AvatarPicker value={avatarId} fallbackInitial={nickname.trim() || "A"} onChange={value => {
          edited.current.add("avatar");
          updateIdentity({ avatarId: value });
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
