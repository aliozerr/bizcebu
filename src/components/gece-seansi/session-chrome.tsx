"use client";

import Link from "next/link";
import { ArchMark } from "./ArchMark";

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
