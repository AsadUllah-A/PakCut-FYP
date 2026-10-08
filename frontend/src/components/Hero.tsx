import Link from "next/link";

export default function Hero() {
  return (
    <section className="relative pt-32 pb-16 overflow-hidden bg-black flex flex-col items-center justify-center min-h-[85vh]">
      
      {/* Background Glow */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-green-500/10 blur-[150px] rounded-full pointer-events-none"></div>

      <div className="container mx-auto px-6 relative z-10 text-center flex flex-col items-center">
        
        {/* Badge */}
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-neutral-800 bg-neutral-900/50 text-sm font-medium text-gray-300 mb-8">
          <span className="w-2 h-2 rounded-full bg-green-500"></span>
          Final Year Project
        </div>

        {/* Heading */}
        <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight text-white mb-6 max-w-4xl mx-auto leading-tight">
          AI Video Editing for <br className="hidden md:block"/>
          <span className="text-green-500">Digital Creators</span>
        </h1>

        {/* Subtitle */}
        <p className="text-gray-400 text-lg md:text-xl max-w-2xl mx-auto mb-10 leading-relaxed">
          Simplify your workflow with AI-assisted silence removal, filler-word extraction, and highly accurate Roman Urdu captions in seconds. Less editing, more creating.
        </p>

        {/* Buttons */}
        <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
          <Link href="/login" className="flex items-center gap-2 bg-green-500 text-black px-8 py-4 rounded-full font-bold text-lg hover:bg-green-400 hover:scale-105 transition-all duration-300 shadow-[0_0_20px_rgba(34,197,94,0.3)]">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
            Start for free
          </Link>
          <a href="/#features" className="px-8 py-4 rounded-full font-bold text-lg text-white border border-neutral-700 hover:bg-neutral-900 transition-colors duration-300">
            Explore Features
          </a>
        </div>

      </div>
    </section>
  );
}