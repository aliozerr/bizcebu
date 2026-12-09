import type { NextRequest } from "next/server";
import { apiRequest } from "@/lib/guest-cookie";

export async function GET(request: NextRequest) {
  return apiRequest(request, "profile");
}

export async function PATCH(request: NextRequest) {
  return apiRequest(request, "patch");
}
