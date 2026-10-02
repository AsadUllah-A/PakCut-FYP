export default function UseCasesPage() {
  const cases = [
    {
      title: "YouTube Content Creators",
      desc: "Remove unwanted dead air and filler words from your talking-head videos automatically. Focus on storytelling while PakCut handles the tedious rough cut.",
      icon: "🎥"
    },
    {
      title: "Podcasters & Interviewers",
      desc: "Clean up long-form conversational content. Automatically trim awkward pauses and generate accurate Roman Urdu captions for your audience.",
      icon: "🎙️"
    },
    {
      title: "Short-Form (Reels & TikToks)",
      desc: "Get snappy, fast-paced clips instantly. Auto-reframe landscape videos for mobile and add engaging captions exactly the way you speak.",
      icon: "📱"
    },
    {
      title: "Educational Content",
      desc: "Deliver clear lectures without fumbling words. Code-mixed Urdu-English captions ensure your students understand every concept perfectly.",
      icon: "📚"
    }
  ];

  return (
    <div className="pt-32 pb-24 px-6 min-h-screen">
      <div className="container mx-auto max-w-5xl">
        <div className="text-center mb-16">
          <h1 className="text-4xl md:text-6xl font-bold mb-6">
            Built for Every <span className="text-green-500">Desi Creator</span>
          </h1>
          <p className="text-gray-400 text-lg max-w-2xl mx-auto">
            Whether you make vlogs, podcasts, or tutorials, PakCut streamlines your workflow so you spend less time editing and more time creating.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {cases.map((item, idx) => (
            <div key={idx} className="bg-neutral-950 border border-neutral-900 rounded-2xl p-8 hover:border-green-500/30 transition-colors">
              <div className="text-4xl mb-4">{item.icon}</div>
              <h2 className="text-2xl font-bold text-white mb-3">{item.title}</h2>
              <p className="text-gray-400 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}