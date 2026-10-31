"use client";

import React from "react";

export interface TransitionsTabProps {
  activeTransition: string;
  setActiveTransition: (transition: string) => void;
}

export type TransitionType =
  | "None"
  | "Cut"
  | "Fade"
  | "Pop"
  | "Zoom"
  | "Focus"
  | "Scale"
  | "Slide L/R"
  | "Slide U/D";

export interface TransitionConfig {
  id: TransitionType;
  label: string;
  icon: string;
  cssClass: string;
}

export const TRANSITION_CONFIGS: Record<TransitionType, TransitionConfig> = {
  None: { id: "None", label: "None", icon: "—", cssClass: "animate-none" },
  Cut: { id: "Cut", label: "Cut", icon: "■", cssClass: "animate-none" },
  Fade: { id: "Fade", label: "Fade", icon: "↘", cssClass: "animate-fade-in" },
  Pop: { id: "Pop", label: "Pop", icon: "◎", cssClass: "animate-pop-in" },
  Zoom: { id: "Zoom", label: "Zoom", icon: "↗", cssClass: "animate-zoom-in" },
  Focus: { id: "Focus", label: "Focus", icon: "◑", cssClass: "animate-focus-in" },
  Scale: { id: "Scale", label: "Scale", icon: "□", cssClass: "animate-scale-up" },
  "Slide L/R": { id: "Slide L/R", label: "Slide L/R", icon: "↔", cssClass: "animate-slide-left" },
  "Slide U/D": { id: "Slide U/D", label: "Slide U/D", icon: "↕", cssClass: "animate-slide-up" },
};

export default function TransitionsTab({
  activeTransition,
  setActiveTransition,
}: TransitionsTabProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-[10px] font-bold text-gray-400 tracking-wider uppercase">
          Enter Animation
        </h4>
        <span className="text-[10px] text-green-500 font-mono font-bold bg-green-500/10 px-2 py-0.5 rounded border border-green-500/20">
          {activeTransition || "None"}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {Object.values(TRANSITION_CONFIGS).map((anim) => {
          const isActive = activeTransition === anim.id;
          return (
            <button
              key={anim.id}
              type="button"
              onClick={() => setActiveTransition(anim.id)}
              className={`flex flex-col items-center justify-center py-3.5 px-2 rounded-xl border transition-all duration-200 group relative overflow-hidden ${
                isActive
                  ? "bg-green-500/10 border-green-500 text-green-400 shadow-[0_0_15px_rgba(34,197,94,0.15)]"
                  : "bg-[#1a1a1b] border-[#2e2e30] text-gray-400 hover:border-[#444] hover:text-gray-200"
              }`}
            >
              <span className="text-base mb-1 transition-transform group-hover:scale-110">
                {anim.icon}
              </span>
              <span className="text-[10px] font-medium tracking-tight">
                {anim.label}
              </span>

              {isActive && (
                <span className="absolute bottom-1 w-1 h-1 bg-green-500 rounded-full" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}