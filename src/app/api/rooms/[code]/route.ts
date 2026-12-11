import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { apiRequest } from "@/lib/guest-cookie";
import type { RoomSnapshot } from "@/types/bizcebu";

export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const response = await apiRequest(request, "read", (await params).code);
  if (!response.ok) return response;

  const { room } = await response.clone().json() as { room: RoomSnapshot };
  const validator = JSON.stringify([
    room.id, room.currentRound, room.lastActivityAt, room.members.length, room.mySwipedIds.length,
    room.shortlist.map(m => m.id).join(","), room.activeMatch?.id ?? "",
    room.selfGuestId, room.selfNickname, room.selfAvatarId, room.isStaleForNewRound,
    room.members.map(m => m.swipedCount), room.mySwipedIds, room.myLikedIds, room.watchedMediaIds,
    room.activeMatch?.isWatchedTogether, room.shortlist.map(m => m.isWatchedTogether),
    room.previousMatches.map(m => [m.id, m.isWatchedTogether])
  ]);
  const etag = `W/"${createHash("sha256").update(validator).digest("hex")}"`;
  response.headers.set("ETag", etag);
  const tags = request.headers.get("If-None-Match")?.split(",") ?? [];
  if (tags.some(tag => tag.trim() === "*" || tag.trim().replace(/^W\//, "") === etag.slice(2))) {
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    return new NextResponse(null, { status: 304, headers });
  }
  return response;
}
