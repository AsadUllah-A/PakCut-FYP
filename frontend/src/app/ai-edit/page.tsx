"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function AIEditPage() {
  const router = useRouter();

  const [editOptions, setEditOptions] = useState({
    deadAir: true,
    fillerWord: true,
    sceneDetection: false,
    manualTrimming: false,
    audioEnhancement: true,
    autoReframe: false,
  });

  const aiFeatures = [
    { key: "deadAir", label: "Dead-air removal", desc: "Automatically detects and removes silent pauses to keep your video engaging." },
    { key: "fillerWord", label: "Filler-word removal", desc: "Detects and cuts out 'ums', 'ahs', and other repetitive filler words." },
    { key: "sceneDetection", label: "Scene detection", desc: "Identifies camera shot changes to automatically split your video into separate clips." },
    { key: "manualTrimming", label: "Manual trimming", desc: "Provides a timeline editor so you can manually cut out any unwanted sections." },
    { key: "audioEnhancement", label: "Audio enhancement", desc: "Cleans up background noise and makes voice audio sound studio-quality." },
    { key: "autoReframe", label: "Auto reframe", desc: "Dynamically tracks the main subject to fit vertical or square aspect ratios perfectly." },
  ];

  const handleCheckboxChange = (option: string) => {
    setEditOptions((prev: any) => ({ ...prev, [option]: !prev[option] }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col font-sans select-none">
      {/* Top Header Row */}
      <header className="h-16 border-b border-neutral-900 bg-black/90 px-6 flex justify-between items-center z-10">
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push("/dashboard")}
            className="p-2 hover:bg-neutral-900 text-gray-400 hover:text-white rounded-lg transition-colors flex items-center gap-2"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            <span>Dashboard</span>
          </button>
          <span className="text-neutral-700">|</span>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold truncate text-white">Current Project</h1>
            <p className="text-[10px] text-green-500 font-medium">AI Smart-Editing Mode</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/dashboard")}
            className="px-4 py-2 border border-neutral-800 rounded-lg hover:bg-neutral-900 hover:border-neutral-700 text-sm font-medium transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => alert("AI smart filter & export running")}
            className="px-5 py-2 bg-green-500 text-black text-sm font-bold rounded-lg hover:bg-green-400 transition-colors"
          >
            Export Video
          </button>
        </div>
      </header>

      {/* Workspace Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Main Video View Control Area (Left/Middle) */}
        <div className="flex-1 flex flex-col bg-[#050505] overflow-hidden p-6 relative">
          <div className="flex-1 flex items-center justify-center relative rounded-2xl border border-neutral-900/50 bg-[#020202] overflow-hidden shadow-inner p-4">
            {/* Dummy Video Placeholder for UI */}
            <div className="text-gray-600 font-mono text-sm">Video Player Placeholder</div>
          </div>

          {/* Simulated Multi-Cut timeline and mark points */}
          <div className="mt-4 bg-neutral-950 border border-neutral-900 rounded-xl p-4">
            <div className="flex justify-between text-[11px] text-gray-500 mb-2">
              <span>00:00</span>
              <span>00:05</span>
              <span>00:10</span>
              <span>00:15</span>
              <span>00:20</span>
              <span>00:25</span>
            </div>
            
            <div className="h-10 bg-neutral-900/80 rounded-lg border border-neutral-800 relative flex items-center overflow-hidden">
              <div className="absolute inset-x-0 h-[2px] bg-neutral-800"></div>
              {/* Audio timeline peaks */}
              <div className="flex gap-[1.5px] items-end opacity-10 w-full h-8 px-4 pointer-events-none">
                {Array.from({ length: 90 }).map((_, i) => (
                  <div key={i} className="bg-green-500 rounded-full flex-1" style={{ height: `${Math.random() * 80 + 10}%` }}></div>
                ))}
              </div>
              {/* Mark Red-cut areas (simulated remove frames) */}
              <div className="absolute left-[20%] w-[8%] h-full bg-red-500/20 border-l border-r border-red-500/40"></div>
              <div className="absolute left-[55%] w-[5%] h-full bg-red-500/20 border-l border-r border-red-500/40"></div>
              
              <div className="absolute left-[35%] inset-y-0 w-[2px] bg-green-500 z-10"></div>
            </div>
            <div className="flex justify-between text-[10px] text-gray-400 mt-1.5 font-medium">
              <span className="flex items-center gap-1.5 text-red-400">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500"></span> Cut Areas
              </span>
              <span className="flex items-center gap-1.5 text-green-400">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500"></span> Active Track
              </span>
            </div>
          </div>
        </div>

        {/* AI Settings Control (Right) */}
        <div className="w-96 border-l border-neutral-900 bg-neutral-950 flex flex-col">
          <div className="p-4 border-b border-neutral-900">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">AI Task Status</h2>
            <p className="text-xs text-gray-400 mt-0.5">Toggle active background operations</p>
          </div>

          {/* Enabled settings logs */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {aiFeatures.map((feat) => {
              const isChecked = editOptions[feat.key as keyof typeof editOptions];
              return (
                <div key={feat.key} className="bg-neutral-900 border border-neutral-800 rounded-xl p-3.5 flex items-start gap-3">
                  <div className="flex-shrink-0 mt-0.5">
                    {/* Tiny Checkbox Switch */}
                    <button
                      onClick={() => handleCheckboxChange(feat.key)}
                      className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${
                        isChecked ? 'bg-green-500 border-green-500' : 'border-neutral-600 bg-neutral-950'
                      }`}
                    >
                      <svg className={`w-3.5 h-3.5 text-black transition-opacity ${isChecked ? 'opacity-100' : 'opacity-0'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    </button>
                  </div>

                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-semibold ${isChecked ? 'text-green-400' : 'text-gray-300'}`}>
                        {feat.label}
                      </span>
                      {isChecked && (
                        <span className="text-[10px] text-green-500 bg-green-500/10 border border-green-500/20 px-2 py-0.5 rounded-full font-medium">Applied</span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1">{feat.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick Status Box */}
          <div className="p-4 border-t border-neutral-900 bg-neutral-950/80 text-xs">
            <h3 className="font-semibold text-white mb-2 uppercase tracking-wide">Processing Info</h3>
            <div className="space-y-1 text-gray-400">
              <div className="flex justify-between">
                <span>Detected pauses:</span>
                <span className="text-white">12 found</span>
              </div>
              <div className="flex justify-between">
                <span>Audible Filler-Words:</span>
                <span className="text-white">4 found</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}