export default function AboutPage() {
  return (
    <div className="pt-32 pb-20 px-6">
      <div className="container mx-auto max-w-4xl bg-neutral-950 border border-neutral-900 rounded-2xl p-8 md:p-14">
        <h1 className="text-4xl md:text-5xl font-bold mb-8 text-center">
          About <span className="text-green-500">PakCut</span>
        </h1>
        
        <div className="space-y-6 text-gray-400 text-lg leading-relaxed">
          <p>
            PakCut is a modern, AI-powered video editing tool explicitly designed to cater to the unique needs of Desi content creators. Born as a comprehensive Final Year Project, it aims to solve the most tedious and time-consuming aspects of post-production.
          </p>
          
          <p>
            We realized that while there are many video editing tools available globally, very few understand the linguistic nuances of South Asian creators. Code-mixing (speaking in Urdu-English mix) and Roman Urdu text are standard in our region, yet generating accurate automated captions for them was a major challenge. PakCut tackles this head-on by providing highly accurate, culturally aware captions.
          </p>

          <p>
            Beyond captions, PakCut streamlines the rough-cut phase. Editing out awkward silences, removing repetitive filler words, and framing the subject properly takes hours of manual labor. Our intelligent AI processing algorithms detect and suggest removals for these unwanted segments, allowing creators to make their final cut in minutes rather than hours.
          </p>

          <h3 className="text-2xl font-bold text-white mt-8 mb-4">Our Philosophy</h3>
          <p>
            <strong>Automation with Control:</strong> We don't believe in "black box" AI that takes over the creative process. PakCut operates on a philosophy of transparency. Every AI-suggested edit is recorded in the Edit Log, giving you full authority to review, keep, or undo any change before exporting your final masterpiece.
          </p>
        </div>
      </div>
    </div>
  );
}