import React from 'react';
import {
  MicOff, MessageSquare, Type, Video,
  Volume2, Maximize, Check, Scissors
} from 'lucide-react';

export default function Features() {
  const features = [
    { icon: <MicOff />, title: "Silence Removal", desc: "Cuts out dead air instantly." },
    { icon: <MessageSquare />, title: "Filler-Word Removal", desc: "Removes 'umms' and repetitive words." },
    { icon: <Type />, title: "Roman Urdu Captions", desc: "Native code-mixed transcription." },
    { icon: <Video />, title: "Scene Detection", desc: "Finds cuts and transitions automatically." },
    { icon: <Volume2 />, title: "Sound Enhancement", desc: "Studio-quality audio cleanup." },
    { icon: <Maximize />, title: "Auto Reframing", desc: "Keeps the subject in the center." },
    { icon: <Check />, title: "Edit Review", desc: "Full control over AI decisions." },
    { icon: <Scissors />, title: "Manual Trimming", desc: "Easy timeline adjustments." },
  ];

  return (
    <section id="features" className="py-24 bg-black">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-4xl font-bold mb-4">Everything you need. Nothing you don't.</h2>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {features.map((feature, i) => (
            <div key={i} className="p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800 hover:border-green-500/50 transition-colors">
              <div className="text-green-500 mb-4">
                {React.cloneElement(feature.icon, { className: 'w-6 h-6' })}
              </div>
              <h3 className="text-lg font-bold text-white mb-1">{feature.title}</h3>
              <p className="text-sm text-zinc-400">{feature.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}