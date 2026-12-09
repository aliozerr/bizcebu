import type { NextRequest } from "next/server";
import { apiRequest } from "@/lib/guest-cookie";

export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  return apiRequest(request, "read", (await params).code);
}
