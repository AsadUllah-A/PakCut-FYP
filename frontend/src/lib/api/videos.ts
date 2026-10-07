import { apiFetch } from "@/lib/api/client";
import type { VideosHealthResponse } from "@/lib/api/types";

export async function checkVideosApi(): Promise<VideosHealthResponse> {
  return apiFetch<VideosHealthResponse>("/api/videos/health");
}