import React from 'react';

export default function HowItWorks() {
  const steps = [
    { num: "01", title: "Upload", desc: "Drop your video file." },
    { num: "02", title: "Select", desc: "Pick AI edits (Silence, Fillers, etc)." },
    { num: "03", title: "Review", desc: "Check or undo AI changes." },
    { num: "04", title: "Export", desc: "Download your final cut." },
  ];

  return (
    <section id="how-it-works" className="py-24 bg-zinc-950 border-t border-zinc-900">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <h2 className="text-3xl md:text-4xl font-bold mb-16 text-center">4 Simple Steps</h2>

        <div className="grid md:grid-cols-4 gap-8">
          {steps.map((step, i) => (
            <div key={i} className="flex flex-col md:items-center md:text-center group">
              <div className="w-12 h-12 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-lg font-bold text-zinc-500 mb-4 group-hover:border-green-500 group-hover:text-green-500 transition-colors">
                {step.num}
              </div>
              <h3 className="text-xl font-bold text-white mb-2">{step.title}</h3>
              <p className="text-zinc-400 text-sm">{step.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}