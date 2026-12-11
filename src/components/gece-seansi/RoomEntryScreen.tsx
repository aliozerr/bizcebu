"use client";

import { ArrowRight, Copy, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { DEFAULT_DECK_SIZE, getProviderDefinition, type RoomSnapshot } from "@/types/bizcebu";
import { HeroArches } from "./ArchMark";
import { AvatarBadge, AvatarPicker } from "./AvatarBadge";
import { requestJson, SessionHeader } from "./session-chrome";
import { NicknameField, useGuestIdentity } from "./SetupScreen";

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
        <figcaption>Arkadaşını davet et</figcaption>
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
  const { avatarId, nickname, updateIdentity } = useGuestIdentity();
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [canPreview, setCanPreview] = useState(false);
  const [startedRound, setStartedRound] = useState(false);
  const [stayInLobby, setStayInLobby] = useState(false);
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const finalizeButton = useRef<HTMLButtonElement>(null);

  const roomPath = `/r/${encodeURIComponent(room?.code ?? code)}`;
  const apiPath = `/api/rooms/${encodeURIComponent(code)}`;
  const playPath = `${roomPath}/play`;
  const isVisitor = room?.selfRole === "visitor";
  const isStale = Boolean(room?.isStaleForNewRound && !isVisitor);
  const isLobby = Boolean(room?.selfRole === "host" && room.members.length < (room.maxMembers ?? 2) && !isStale);
  const shouldContinue = Boolean(room && !stayInLobby && !isVisitor && !isStale && !isLobby && !startedRound);

  useEffect(() => {
    setStayInLobby(new URLSearchParams(window.location.search).get("view") === "lobby");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const failure = "Oda yüklenemedi. Bağlantıyı kontrol edip tekrar dene.";

    requestJson<{ room: RoomSnapshot }>(apiPath, { signal: controller.signal }, failure)
      .then(({ room }) => {
        if (controller.signal.aborted) return;
        setRoom(room);
        updateIdentity({ avatarId: room.selfAvatarId ?? null, nickname: room.selfNickname ?? "" });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(cause instanceof TypeError || !(cause instanceof Error) ? failure : cause.message);
      });

    return () => controller.abort();
  }, [apiPath, loadAttempt, updateIdentity]);

  useEffect(() => {
    if (shouldContinue) router.replace(playPath);
  }, [playPath, router, shouldContinue]);

  useEffect(() => {
    if (!isLobby || sending) return;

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
  }, [apiPath, isLobby, sending]);

  async function submitRoomAction(action: "join" | "round" | "finalize") {
    if (!room || sending) return;

    const failure = {
      join: "Odaya katılınamadı. Tekrar dene.",
      round: "Yeni tur açılamadı. Tekrar dene.",
      finalize: "Oyun başlatılamadı. Tekrar dene.",
    }[action];
    setActionError("");
    setSending(true);
    try {
      const body = action === "join"
        ? { nickname: nickname.trim(), avatarId }
        : action === "round" ? { expectedRound: room.currentRound } : {};
      const { room: updated } = await requestJson<{ room: RoomSnapshot }>(
        `${apiPath}/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
        failure,
      );

      if (action !== "round") {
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

  const maxMembers = room.maxMembers ?? 2;
  const cardCount = room.selfRole === "visitor" ? (room.deckCount ?? (room.deck.length || room.deckSize || DEFAULT_DECK_SIZE)) : room.deck.length;

  if (isVisitor) {
    const host = room.members.find((member) => member.role === "host")?.displayName || "Arkadaşın";
    const roomFull = room.members.length >= maxMembers;

    return (
      <main className="gs-stage gs-room">
        <SessionHeader label="Oda daveti" />
        <RoomHero>
          {roomFull ? <>Bu oda <em>doldu.</em></> : <>{host} seni bu gece için <em>seçmeye çağırdı.</em></>}
        </RoomHero>
        <p className="gs-small mb-4 text-center">
          {room.members.length} / {maxMembers} kişi · {cardCount} kart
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
              <section aria-labelledby="gs-room-platforms">
                <h2 id="gs-room-platforms" className="mb-2 text-sm font-semibold">Bu odanın platformları</h2>
                <ul className="flex flex-wrap gap-1.5">
                  {room.selectedProviders.map((id) => (
                    <li key={id} className="gs-small rounded-full border border-[var(--line)] px-2.5 py-1">
                      {getProviderDefinition(id).label}
                    </li>
                  ))}
                </ul>
              </section>
              <NicknameField
                nickname={nickname}
                avatarId={avatarId}
                onChange={(value) => updateIdentity({ nickname: value })}
              />
              <AvatarPicker
                value={avatarId}
                onChange={(value) => updateIdentity({ avatarId: value })}
                fallbackInitial={nickname.trim() || "A"}
              />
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

  if (isStale && !stayInLobby) {
    const seen = new Set<string>();
    const matches = [...(room.activeMatch ? [room.activeMatch] : []), ...room.previousMatches].filter(({ id }) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });

    return (
      <main className="gs-stage gs-room">
        <SessionHeader label="Son salonun" />
        <RoomHero>{room.pairLabel || "Yeniden"} <em>birlikte seçin.</em></RoomHero>
        <section className="gs-history" aria-labelledby="gs-history-title">
          <h2 id="gs-history-title">Önceki ortak seçimler</h2>
          {matches.length > 0 ? (
            <ul>
              {matches.map((match) => (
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

  const canFinalize = room.selfRole === "host" && room.members.length >= 2 && room.members.length < maxMembers;

  return (
    <main className="gs-stage gs-room">
      <SessionHeader label={startedRound ? "Yeni tur" : "Canlı lobi"} />
      <RoomHero>
        {startedRound ? <>Yeni tur <em>hazır.</em></> : <>Odan <em>hazır.</em></>}
      </RoomHero>
      {isLobby && <p className="gs-live" role="status">{room.members.length} / {maxMembers} kişi katıldı</p>}
      <p className="gs-small mb-4 text-center">{maxMembers} kişilik salon · {cardCount} kart</p>
      <ul className="gs-members">{room.members.map(member => <li key={member.guestId}>
        <AvatarBadge size="sm" avatarId={member.avatarId} fallbackInitial={member.displayName} /><span>{member.displayName}</span>
      </li>)}</ul>
      {stayInLobby && (
        <Link className="gs-cta mb-4" href={playPath}>
          Seçime devam et
          <ArrowRight size={20} strokeWidth={1.5} aria-hidden="true" />
        </Link>
      )}
      {canFinalize && (
        <div className="mb-4 text-center">
          <button
            ref={finalizeButton}
            type="button"
            className="gs-plain rounded-[var(--radius)] border border-[var(--line)] px-3 disabled:opacity-60"
            aria-expanded={confirmFinalize}
            aria-controls="gs-finalize-confirm"
            disabled={sending}
            onClick={() => {
              setActionError("");
              setConfirmFinalize(!confirmFinalize);
            }}
          >
            Bu {room.members.length} kişiyle başlat
          </button>
          <div id="gs-finalize-confirm" hidden={!confirmFinalize} className="mt-3">
            <p className="gs-small">Yeni katılım kapanacak, mevcut oylar korunacak.</p>
            <div className="gs-share-links">
              <button
                type="button"
                className="gs-plain font-semibold disabled:opacity-60"
                onClick={() => void submitRoomAction("finalize")}
                disabled={sending}
              >
                {sending ? "Başlatılıyor…" : "Onayla"}
              </button>
              <button
                type="button"
                className="gs-plain disabled:opacity-60"
                disabled={sending}
                onClick={() => {
                  setConfirmFinalize(false);
                  setActionError("");
                  finalizeButton.current?.focus();
                }}
              >
                Vazgeç
              </button>
            </div>
            {actionError && <p className="gs-error" role="alert">{actionError}</p>}
          </div>
        </div>
      )}
      <RoomShare code={room.code} />
      {!stayInLobby && (startedRound || canPreview || room.members.length >= 2) && (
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
