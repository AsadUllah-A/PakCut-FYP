import { apiFetch } from "@/lib/api/client";
import type { AuthSessionResponse } from "@/lib/api/types";

export async function getAuthSession(): Promise<AuthSessionResponse> {
  return apiFetch<AuthSessionResponse>("/api/auth/session");
}
