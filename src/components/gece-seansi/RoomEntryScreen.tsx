"use client";

import { ArrowRight, Copy, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { DEFAULT_DECK_SIZE, type AvatarId, type DeckSize, type ProviderId, type RoomSnapshot } from "@/types/bizcebu";
import { HeroArches } from "./ArchMark";
import { normalizeAvatar, AvatarBadge, AvatarPicker } from "./AvatarBadge";
import { requestJson, SessionHeader } from "./session-chrome";
import { DeckSizeField, NicknameField, ProviderField } from "./SetupScreen";

function RoomHero({ children }: { children: ReactNode }) {
  return (
    <section className="gs-hero gs-room-hero">
      <HeroArches className="gs-hero-art" />
      <h1 className="gs-display">{children}</h1>
    </section>
  );
}

function RoomShare({ code }: { code: string }) {
  const url = new URL(`/r/${encodeURIComponent(code)}`, window.location.origin).href;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`Bu gece birlikte seçelim. ${url}`)}`;
  const [manualCopy, setManualCopy] = useState(false);
  const copyInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (manualCopy) {
      copyInput.current?.focus();
      copyInput.current?.select();
    }
  }, [manualCopy]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setManualCopy(false);
      toast.success("Davet bağlantısı kopyalandı.");
    } catch {
      setManualCopy(true);
      copyInput.current?.select();
    }
  }

  async function shareLink() {
    try {
      await navigator.share({
        title: "Bizce Bu",
        text: "Bu gece birlikte seçelim.",
        url,
      });
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") return;
      await copyLink();
    }
  }

  return (
    <section className="gs-share" aria-label="Oda daveti">
      <div className="gs-room-code">
        <span className="gs-small">Oda kodu</span>
        <strong aria-label={code}>
          {code.slice(0, 3)} <span aria-hidden="true">•</span> {code.slice(3)}
        </strong>
      </div>

      <figure className="gs-qr">
        <QRCodeSVG
          value={url}
          size={128}
          marginSize={4}
          bgColor="transparent"
          fgColor="#321621"
          title="Oda davet bağlantısının QR kodu"
        />
        <figcaption>Telefondan devam et</figcaption>
      </figure>

      <a className="gs-cta" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
        WhatsApp’ta paylaş
        <ArrowRight size={20} strokeWidth={1.5} aria-hidden="true" />
      </a>
      <div className="gs-share-links">
        {typeof navigator.share === "function" && (
          <button type="button" className="gs-plain" onClick={shareLink}>
            <Share2 size={16} strokeWidth={1.5} aria-hidden="true" /> Paylaş
          </button>
        )}
        <button type="button" className="gs-plain" onClick={copyLink}>
          <Copy size={16} strokeWidth={1.5} aria-hidden="true" /> Linki kopyala
        </button>
      </div>
      {manualCopy && (
        <label className="gs-name">
          Kopyalamak için davet bağlantısını seç
          <input ref={copyInput} className="gs-text-input" type="url" value={url} readOnly />
        </label>
      )}
    </section>
  );
}

export default function RoomEntryScreen({ code }: { code: string }) {
  const router = useRouter();
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [avatarId, setAvatarId] = useState<AvatarId | null>(null);
  const [deckSize, setDeckSize] = useState<DeckSize>(DEFAULT_DECK_SIZE);
  const [nickname, setNickname] = useState("");
  const [providers, setProviders] = useState<ProviderId[]>([]);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [canPreview, setCanPreview] = useState(false);
  const [startedRound, setStartedRound] = useState(false);

  const roomPath = `/r/${encodeURIComponent(room?.code ?? code)}`;
  const apiPath = `/api/rooms/${encodeURIComponent(code)}`;
  const playPath = `${roomPath}/play`;
  const isVisitor = room?.selfRole === "visitor";
  const isStale = Boolean(room?.isStaleForNewRound && !isVisitor);
  const isLobby = Boolean(room?.selfRole === "host" && room.members.length < (room.maxMembers ?? 2) && !isStale);
  const shouldContinue = Boolean(room && !isVisitor && !isStale && !isLobby && !startedRound);

  useEffect(() => {
    const controller = new AbortController();
    const failure = "Oda yüklenemedi. Bağlantıyı kontrol edip tekrar dene.";

    requestJson<{ room: RoomSnapshot }>(apiPath, { signal: controller.signal }, failure)
      .then(({ room }) => {
        if (controller.signal.aborted) return;
        setRoom(room);
        setAvatarId(normalizeAvatar(room.selfAvatarId));
        setDeckSize(room.deckSize ?? DEFAULT_DECK_SIZE);
        setNickname(room.selfNickname ?? "");
        setProviders(room.selectedProviders);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(cause instanceof TypeError || !(cause instanceof Error) ? failure : cause.message);
      });

    return () => controller.abort();
  }, [apiPath, loadAttempt]);

  useEffect(() => {
    if (shouldContinue) router.replace(playPath);
  }, [playPath, router, shouldContinue]);

  useEffect(() => {
    if (!isLobby) return;

    const controller = new AbortController();
    const previewTimer = window.setTimeout(() => setCanPreview(true), 5000);
    let pollTimer = window.setTimeout(poll, 1500);

    async function poll() {
      try {
        const { room: latest } = await requestJson<{ room: RoomSnapshot }>(
          apiPath,
          { signal: controller.signal },
          "Oda durumu güncellenemedi.",
        );
        if (controller.signal.aborted) return;
        setRoom(latest);
        if (latest.members.length >= (latest.maxMembers ?? 2) || latest.isStaleForNewRound || latest.selfRole !== "host") {
          setStartedRound(false);
          return;
        }
      } catch {
        // Geçici bağlantı hatasından sonra yoklamaya devam et.
      }
      if (!controller.signal.aborted) pollTimer = window.setTimeout(poll, 1500);
    }

    return () => {
      controller.abort();
      window.clearTimeout(pollTimer);
      window.clearTimeout(previewTimer);
    };
  }, [apiPath, isLobby]);

  async function submitRoomAction(action: "join" | "round") {
    if (sending) return;
    if (action === "join" && providers.length === 0) {
      setActionError("Devam etmek için en az bir platform seç.");
      return;
    }

    const failure = action === "join" ? "Odaya katılınamadı. Tekrar dene." : "Yeni tur açılamadı. Tekrar dene.";
    setActionError("");
    setSending(true);
    try {
      const body = action === "join"
        ? { avatarId, nickname: nickname.trim(), selectedProviders: providers }
        : { deckSize, preferShortRuntime: false };
      const { room: updated } = await requestJson<{ room: RoomSnapshot }>(
        `${apiPath}/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
        failure,
      );

      if (action === "join") {
        router.replace(`/r/${encodeURIComponent(updated.code)}/play`);
        return;
      }
      setStartedRound(true);
      setRoom(updated);
    } catch (cause) {
      setActionError(cause instanceof TypeError || !(cause instanceof Error) ? failure : cause.message);
    }
    setSending(false);
  }

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitRoomAction("join");
  }

  if (!room || shouldContinue) {
    return (
      <main className="gs-stage gs-room">
        <SessionHeader label="Oda" />
        <div className="gs-entry-status">
          {loadError ? (
            <>
              <p role="alert">{loadError}</p>
              <button
                type="button"
                className="gs-cta"
                onClick={() => {
                  setLoadError("");
                  setLoadAttempt((attempt) => attempt + 1);
                }}
              >
                Tekrar dene <ArrowRight size={20} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <Link className="gs-plain" href="/kurulum">Yeni oda kur</Link>
            </>
          ) : (
            <p role="status">{shouldContinue ? "Kartlar açılıyor…" : "Oda yükleniyor…"}</p>
          )}
        </div>
      </main>
    );
  }

  if (isVisitor) {
    const host = room.members.find((member) => member.role === "host")?.displayName || "Arkadaşın";
    const roomFull = room.members.length >= (room.maxMembers ?? 2);

    return (
      <main className="gs-stage gs-room">
        <SessionHeader label="Oda daveti" />
        <RoomHero>
          {roomFull ? <>Bu oda <em>doldu.</em></> : <>{host} seni bu gece için <em>seçmeye çağırdı.</em></>}
        </RoomHero>
        <p className="gs-small mb-4 text-center">
          {room.members.length} / {room.maxMembers ?? 2} kişi · {room.deckSize ?? DEFAULT_DECK_SIZE} kart
        </p>
        {roomFull ? (
          <div className="gs-entry-status">
            <p role="status">Bu oda doldu. Yeni bir oda kurup arkadaşlarını davet edebilirsin.</p>
            <Link className="gs-cta" href="/kurulum">
              Yeni oda kur
              <ArrowRight size={20} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <>
            <form id="room-join" className="gs-form" onSubmit={join} onChange={() => setActionError("")}>
              <ProviderField label="Ortak platformlar" value={providers} onChange={setProviders} />
              <NicknameField value={nickname} onChange={setNickname} />
              <AvatarPicker value={avatarId} onChange={setAvatarId} fallbackInitial={nickname.trim() || "A"} />
            </form>
            <footer className="gs-footer">
              {actionError && <p className="gs-error" role="alert">{actionError}</p>}
              <button className="gs-cta" type="submit" form="room-join" disabled={sending}>
                {sending ? "Odaya katılıyor…" : "Kartlara geç"}
                <ArrowRight size={20} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </footer>
          </>
        )}
      </main>
    );
  }

  if (isStale) {
    return (
      <main className="gs-stage gs-room">
        <SessionHeader label="Son salonun" />
        <RoomHero>{room.pairLabel || "Yeniden"} <em>birlikte seçin.</em></RoomHero>
        <section className="gs-history" aria-labelledby="gs-history-title">
          <h2 id="gs-history-title">Önceki ortak seçimler</h2>
          {room.previousMatches.length > 0 ? (
            <ul>
              {room.previousMatches.map((match) => (
                <li key={match.id}>
                  <span>{match.media.titleTr}</span>
                  <span className="gs-small">{match.media.releaseYear}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="gs-small">Henüz ortak bir seçim yok.</p>
          )}
        </section>
        <div className="mt-5"><DeckSizeField deckSize={deckSize} onChange={setDeckSize} /></div>
        <footer className="gs-footer">
          {actionError && <p className="gs-error" role="alert">{actionError}</p>}
          <button className="gs-cta" type="button" onClick={() => submitRoomAction("round")} disabled={sending}>
            {sending ? "Tur açılıyor…" : "Yeni tur başlat"}
            <ArrowRight size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </footer>
      </main>
    );
  }

  return (
    <main className="gs-stage gs-room">
      <SessionHeader label={startedRound ? "Yeni tur" : "Canlı lobi"} />
      <RoomHero>
        {startedRound ? <>Yeni tur <em>hazır.</em></> : <>Odan <em>hazır.</em></>}
      </RoomHero>
      {isLobby && <p className="gs-live" role="status">{room.members.length} / {room.maxMembers ?? 2} kişi katıldı</p>}
      <p className="gs-small mb-4 text-center">{room.maxMembers ?? 2} kişilik salon · {room.deckSize ?? DEFAULT_DECK_SIZE} kart</p>
      <ul className="gs-members">{room.members.map(member => <li key={member.guestId}>
        <AvatarBadge size="sm" avatarId={member.avatarId} fallbackInitial={member.displayName} /><span>{member.displayName}</span>
      </li>)}</ul>
      <RoomShare code={room.code} />
      {(startedRound || canPreview || room.members.length >= 2) && (
        <footer className="gs-footer">
          <Link className="gs-plain gs-preview" href={playPath}>
            Kartlara geç
            <ArrowRight size={17} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </footer>
      )}
      <Link className="gs-plain" href="/kurulum">Yeni oda kur</Link>
    </main>
  );
}
