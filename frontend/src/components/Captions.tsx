"use client";
import { useRef, useEffect, useState } from "react";

export default function Captions() {
  
  // ==========================================
  // INSTRUCTION: Yahan apko video ka naam dalna hai. 
  // Agar video nahi hai, to isko empty ("") rakhein.
  // Example: const VIDEO_PATH = "/home-video.mp4"; 
  // ==========================================
  const VIDEO_PATH = "/caption-home-video.mp4"; 
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isMuted, setIsMuted] = useState(true);

  // Auto-play logic when video comes into view
  useEffect(() => {
    if (!VIDEO_PATH) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            videoRef.current?.play().catch(() => {});
          } else {
            videoRef.current?.pause();
          }
        });
      },
      { threshold: 0.5 }
    );

    if (videoRef.current) {
      observer.observe(videoRef.current);
    }

    return () => {
      if (videoRef.current) observer.unobserve(videoRef.current);
    };
  }, [VIDEO_PATH]);

  return (
    // Gap kam karne ke liye 'py-24' ki jagah 'pt-24 pb-8' kar diya hai
    <section className="pt-24 pb-8 bg-black text-white border-t border-neutral-900" id="captions">
      <div className="container mx-auto px-6">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <h2 className="text-4xl md:text-5xl font-bold mb-6">
            Captions the way you <span className="text-green-500">actually speak.</span>
          </h2>
          <p className="text-gray-400 text-lg">
            PakCut understands Roman Urdu and Urdu-English code-mixed speech, generating highly accurate captions automatically without manual typing.
          </p>
        </div>

        {/* Video Area */}
        <div className="max-w-4xl mx-auto flex justify-center relative">
          {/* Subtle Green Glow Background */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[80%] h-[80%] bg-green-500/10 blur-[100px] pointer-events-none rounded-full z-0"></div>

          {VIDEO_PATH ? (
            <div className="relative z-10 inline-block max-w-full max-h-[65vh] rounded-xl shadow-2xl overflow-hidden">
              <video 
                ref={videoRef}
                src={VIDEO_PATH} 
                className="w-full max-h-[65vh] object-contain block"
                loop
                muted={isMuted}
                playsInline
              />
              
              {/* Volume / Mute Button */}
              <button
                onClick={() => setIsMuted(!isMuted)}
                className="absolute top-4 right-4 bg-black/60 hover:bg-black/90 text-white p-2.5 rounded-full transition-all z-20 backdrop-blur-sm border border-neutral-700"
                aria-label="Toggle Volume"
              >
                {isMuted ? (
                  // Mute Icon
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
                  </svg>
                ) : (
                  // Volume On Icon
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                  </svg>
                )}
              </button>
            </div>
          ) : (
            // Jab video na ho to khali div show hoga
            <div className="w-full min-h-[50px] bg-transparent"></div>
          )}
        </div>

      </div>
    </section>
  );
}