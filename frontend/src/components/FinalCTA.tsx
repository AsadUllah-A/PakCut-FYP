
import Link from "next/link";

export default function FinalCTA() {
  return (
    <section className="py-24 bg-neutral-950 relative overflow-hidden" id="upload-section">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-green-500/10 blur-[120px] rounded-full pointer-events-none"></div>

      <div className="container mx-auto px-6 relative z-10 max-w-4xl text-center">
        <h2 className="text-4xl md:text-5xl font-bold mb-12 text-white">
          Try it <span className="text-green-500">now</span>
        </h2>

        <Link
          href="/login"
          className="border-2 border-dashed border-neutral-700 bg-neutral-900/50 hover:bg-neutral-800/80 transition-all duration-300 rounded-3xl p-16 flex flex-col items-center justify-center group cursor-pointer"
        >
          <div className="w-20 h-20 bg-neutral-800 rounded-full flex items-center justify-center mb-6">
            <svg
              className="w-8 h-8 text-green-500"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
              />
            </svg>
          </div>

          <h3 className="text-2xl font-semibold text-white mb-2">
            Click to upload or drag & drop video
          </h3>

          <p className="text-gray-500">
            MP4, MOV, or WEBM format supported
          </p>

          <div className="mt-8">
            <span className="bg-green-500 text-black font-semibold px-8 py-3 rounded-full inline-block group-hover:bg-green-400 transition">
              Select Video
            </span>
          </div>
        </Link>
      </div>
    </section>
  );
}
