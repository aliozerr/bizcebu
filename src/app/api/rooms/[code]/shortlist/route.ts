import type { NextRequest } from "next/server";
import { apiRequest } from "@/lib/guest-cookie";

export async function POST(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  return apiRequest(request, "shortlist", (await params).code);
}
