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
        <h4 className="sk-label text-xs font-bold uppercase">
          Enter Animation
        </h4>
        <span className="sk-well flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-green-300">
          <span className="sk-led" />
          {activeTransition || "None"}
        </span>
      </div>

      <div className="sk-well grid grid-cols-3 gap-x-2 gap-y-3 p-2.5 pb-4">
        {Object.values(TRANSITION_CONFIGS).map((anim) => {
          const isActive = activeTransition === anim.id;
          return (
            <button
              key={anim.id}
              type="button"
              onClick={() => setActiveTransition(anim.id)}
              aria-pressed={isActive}
              className={`sk-pad flex h-[66px] flex-col items-center justify-center px-2 ${
                isActive ? "sk-pad-on" : ""
              }`}
            >
              <span className="mb-1 text-base leading-none">
                {anim.icon}
              </span>
              <span className="text-[11px]">
                {anim.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}