// app/api/captions/progress/route.ts
import { NextResponse } from "next/server";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get("videoId");

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  // Setup Server-Sent Events stream for smooth UI updates
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      
      const sendProgress = (data: { progress: number; status: string; captions?: any }) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };

      // Poll Redis / DB for backend progress updates
      let attempts = 0;
      const interval = setInterval(async () => {
        attempts++;
        // Replace with actual Redis/DB read:
        // const record = await redis.get(`caption_status:${videoId}`);
        
        // Mocking steady progress update for demonstration:
        const progress = Math.min(100, attempts * 10);
        
        if (progress < 100) {
          sendProgress({ progress, status: "TRANSCRIBING" });
        } else {
          sendProgress({ 
            progress: 100, 
            status: "COMPLETED", 
            captions: [{ start: 0, end: 2.5, text: "Welcome to the video" }] 
          });
          clearInterval(interval);
          controller.close();
        }
      }, 1000);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}