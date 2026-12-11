import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { dispatch, localCookieKey, StoreError, type Action } from "./store";

const name = "bgni_guest_token";
const maxAge = 400 * 86400;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
async function signature(payload: string) {
  let key = process.env.GUEST_COOKIE_SECRET;
  if (key?.startsWith("dev-only-change-in-production") || (key && Buffer.byteLength(key) < 32)) {
    if (process.env.NODE_ENV === "production") throw new Error("GUEST_COOKIE_SECRET en az 32 rastgele bayt olmalı.");
    key = undefined;
  }
  if (!key) {
    key = process.env.SUPABASE_SERVICE_ROLE_KEY || await localCookieKey();
  }
  return createHmac("sha256", key).update(name + "." + payload).digest("base64url");
}

export async function getOrCreateGuestId(request: NextRequest): Promise<string> {
  const token = request.cookies.get(name)?.value;
  if (token) {
    const [id, expires, mac, ...extra] = token.split(".");
    const now = Math.floor(Date.now() / 1000);
    if (uuid.test(id) && /^\d{10}$/.test(expires) && Number(expires) > now && Number(expires) <= now + maxAge + 300 &&
      /^[A-Za-z0-9_-]{43}$/.test(mac) && extra.length === 0) {
      const expected = await signature(id + "." + expires);
      if (timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return id;
    }
  }
  return randomUUID();
}

export async function attachGuestCookie(response: NextResponse, id: string): Promise<NextResponse> {
  const payload = id + "." + (Math.floor(Date.now() / 1000) + maxAge);
  response.cookies.set(name, payload + "." + await signature(payload), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    maxAge, path: "/"
  });
  return response;
}

export async function apiRequest(request: NextRequest, action: Action, code?: string) {
  const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie" };
  try {
    let body: unknown = {};
    if (request.method !== "GET") {
      const origin = request.headers.get("origin");
      const siteOrigin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
      if (origin && origin !== request.nextUrl.origin && origin !== siteOrigin)
        return NextResponse.json({ error: "İstek kaynağı geçersiz." }, { status: 403, headers });
      const contentLength = Number(request.headers.get("content-length") ?? "0");
      if (Number.isFinite(contentLength) && contentLength > 65_536)
        return NextResponse.json({ error: "İstek gövdesi çok büyük." }, { status: 413, headers });
      const raw = await request.text();
      if (Buffer.byteLength(raw, "utf8") > 65_536)
        return NextResponse.json({ error: "İstek gövdesi çok büyük." }, { status: 413, headers });
      if (raw) {
        try { body = JSON.parse(raw); }
        catch { return NextResponse.json({ error: "Geçersiz JSON." }, { status: 400, headers }); }
      }
    }
    const id = await getOrCreateGuestId(request);
    const result = await dispatch(action, id, code, body, { waitUntil: (p) => after(() => p) });
    return await attachGuestCookie(NextResponse.json(result, { headers }), id);
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ error: "Gönderilen alanlar geçersiz.", issues: error.issues }, { status: 400, headers });
    if (error instanceof StoreError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    console.error("Bizce Bu API", error instanceof Error ? error.message : "Depo hatası");
    return NextResponse.json({ error: "İşlem tamamlanamadı." }, { status: 500, headers });
  }
}
