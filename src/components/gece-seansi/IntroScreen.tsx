"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { GuestProfile } from "@/types/bizcebu";
import { requestJson, SessionHeader } from "./session-chrome";
import { HeroArches } from "./ArchMark";

const steps = [
  ["Odanı kur", "Platformlarını, modunu ve kaç kişi olduğunuzu seç."],
  ["Linki paylaş", "Arkadaşların kayıt olmadan tek dokunuşla katılsın."],
  ["Birlikte karar ver", "Kartları sağa sola kaydırın; ortak beğenide perde açılsın."],
];

export default function IntroScreen() {
  const [recent, setRecent] = useState<GuestProfile["recentSpace"]>(null);
  useEffect(() => {
    const controller = new AbortController();
    requestJson<{profile: GuestProfile}>("/api/guest", {signal: controller.signal}, "Profil yüklenemedi.")
      .then(({profile}) => { if (!controller.signal.aborted) setRecent(profile.recentSpace); }).catch(() => {});
    return () => controller.abort();
  }, []);
  return <main className="gs-stage gs-intro">
    <SessionHeader label="GECE SEANSI" />
    {recent && <Link className="gs-resume" href={recent.lastRoomCode ? `/r/${encodeURIComponent(recent.lastRoomCode)}` : "/kurulum"}>
      <span><small>Son Salonun</small><strong>{recent.displayLabel}</strong></span><ArrowRight size={18}/>
    </Link>}
    <section className="gs-hero"><HeroArches className="gs-hero-art"/>
      <h1 className="gs-display">Bu gece<br/><em>birlikte seçin.</em></h1>
      <p>2’den 6 kişiye kadar aynı salonda kaydırın; herkesin beğendiği ilk yapım perdeyi açsın.</p>
    </section>
    <ol className="gs-intro-steps">{steps.map(([title, copy], i) => <li key={title}>
      <span aria-hidden="true">0{i + 1}</span><div><strong>{title}</strong><p>{copy}</p></div>
    </li>)}</ol>
    <footer className="gs-footer"><Link href="/kurulum" className="gs-cta">{recent ? "Yeni oda kur" : "Başlayalım"} <ArrowRight size={19}/></Link>
      <p className="gs-small">8 Türkiye platformu · Kayıt gerekmez</p></footer>
  </main>;
}
