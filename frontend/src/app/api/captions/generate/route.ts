// app/api/captions/generate/route.ts
import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const { videoId, language } = await req.json();

    if (!videoId) {
      return NextResponse.json({ error: "videoId is required" }, { status: 400 });
    }

    // 1. Initialize DB / Redis state for tracking progress
    // e.g., await redis.set(`caption_status:${videoId}`, JSON.stringify({ status: "PROCESSING", progress: 10 }));

    // 2. Queue background worker job (BullMQ / QStash)
    // await captionQueue.add("generate-captions", { videoId, language });

    return NextResponse.json({ success: true, message: "Caption generation started", videoId });
  } catch (error) {
    return NextResponse.json({ error: "Failed to start caption process" }, { status: 500 });
  }
}