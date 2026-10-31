"use client";

import React, { useEffect, useRef, useState } from "react";

export default function HowItWorks() {
  const sectionRef = useRef<HTMLElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  const steps = [
    {
      num: "01",
      title: "Upload",
      desc: "Drop your video file.",
      icon: (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-8 h-8"
        >
          <path d="M12 16V4m-5 5 5-5 5 5" />
          <path d="M20 16.5v2A1.5 1.5 0 0 1 18.5 20h-13A1.5 1.5 0 0 1 4 18.5v-2" />
          <path d="M5 12a7 7 0 0 1 14 0" />
        </svg>
      ),
      detail: "Start with your raw footage",
    },
    {
      num: "02",
      title: "Select",
      desc: "Pick AI edits (Silence, Fillers, etc).",
      icon: (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-8 h-8"
        >
          <path d="M4 6h16M4 12h16M4 18h16" />
          <circle cx="9" cy="6" r="2" fill="#09090b" />
          <circle cx="15" cy="12" r="2" fill="#09090b" />
          <circle cx="8" cy="18" r="2" fill="#09090b" />
        </svg>
      ),
      detail: "Choose the edits you need",
    },
    {
      num: "03",
      title: "Review",
      desc: "Check or undo AI changes.",
      icon: (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-8 h-8"
        >
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      ),
      detail: "Stay in control of every edit",
    },
    {
      num: "04",
      title: "Export",
      desc: "Download your final cut.",
      icon: (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-8 h-8"
        >
          <path d="M12 3v12m-5-5 5 5 5-5" />
          <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
        </svg>
      ),
      detail: "Your video, ready to publish",
    },
  ];

  useEffect(() => {
    const section = sectionRef.current;

    if (!section) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.15 }
    );

    observer.observe(section);

    return () => observer.disconnect();
  }, []);

  return (
    <section
      ref={sectionRef}
      id="how-it-works"
      className="relative overflow-hidden border-t border-zinc-900 bg-zinc-950 py-24"
    >
      {/* Subtle background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/3 h-72 w-72 -translate-x-1/2 rounded-full bg-green-500/[0.06] blur-[120px]"
      />

      <div className="relative z-10 mx-auto max-w-7xl px-6 lg:px-8">
        {/* Section heading */}
        <div
          className={`mx-auto mb-16 max-w-2xl text-center transition-all duration-700 ease-out motion-reduce:transform-none motion-reduce:transition-none ${
            isVisible
              ? "translate-y-0 opacity-100"
              : "translate-y-6 opacity-0"
          }`}
        >
          <div className="mb-5 flex items-center justify-center gap-3">
            <span className="h-px w-8 bg-green-500" />
            <span className="text-xs font-semibold uppercase tracking-[0.35em] text-green-500">
              How It Works
            </span>
            <span className="h-px w-8 bg-green-500" />
          </div>

          <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl md:text-5xl">
            4 Simple{" "}
            <span className="bg-gradient-to-r from-green-400 to-emerald-500 bg-clip-text text-transparent">
              Steps
            </span>
          </h2>

          <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-zinc-400 md:text-lg">
            From raw footage to a polished video in just a few clicks.
            AI handles the hard work, you stay in control.
          </p>
        </div>

        {/* Cards and connecting line */}
        <div className="relative">
          {/* Animated connector for desktop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-[12.5%] right-[12.5%] top-14 hidden h-px bg-zinc-800 md:block"
          >
            <div
              className="h-full origin-left bg-gradient-to-r from-green-500/30 via-green-400 to-green-500/30 transition-transform duration-[1800ms] ease-out motion-reduce:transition-none"
              style={{
                transform: isVisible ? "scaleX(1)" : "scaleX(0)",
              }}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-4 md:gap-5 lg:gap-7">
            {steps.map((step, index) => (
              <div
                key={step.num}
                className={`group relative min-w-0 transition-all duration-700 ease-out motion-reduce:transform-none motion-reduce:transition-none ${
                  isVisible
                    ? "translate-y-0 opacity-100"
                    : "translate-y-10 opacity-0"
                }`}
                style={{
                  transitionDelay: isVisible
                    ? `${index * 160}ms`
                    : "0ms",
                }}
              >
                <article className="relative flex h-full min-h-[285px] flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-gradient-to-br from-zinc-900 via-zinc-900 to-zinc-950 p-6 transition-all duration-500 ease-out group-hover:-translate-y-2 group-hover:border-green-500/60 group-hover:shadow-[0_18px_50px_-20px_rgba(34,197,94,0.24)] motion-reduce:transform-none motion-reduce:transition-none sm:p-7">
                  {/* Animated corner glow */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-green-500/0 blur-3xl transition-colors duration-500 group-hover:bg-green-500/10"
                  />

                  {/* Card top row */}
                  <div className="relative mb-8 flex items-center justify-between">
                    <span className="text-sm font-semibold tracking-[0.2em] text-zinc-500 transition-colors duration-300 group-hover:text-green-500">
                      STEP {step.num}
                    </span>

                    <div className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-800 bg-zinc-950 text-zinc-500 transition-all duration-300 group-hover:border-green-500/50 group-hover:text-green-400">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                        aria-hidden="true"
                      >
                        <path d="M7 17 17 7M7 7h10v10" />
                      </svg>
                    </div>
                  </div>

                  {/* Icon tile */}
                  <div className="relative mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950 text-green-400 shadow-inner transition-all duration-500 group-hover:border-green-500/40 group-hover:bg-green-500/[0.08] group-hover:shadow-[0_0_28px_rgba(34,197,94,0.10)]">
                    <span className="transition-transform duration-500 group-hover:scale-110">
                      {step.icon}
                    </span>
                  </div>

                  {/* Card content */}
                  <div className="relative">
                    <h3 className="mb-3 text-xl font-bold text-white transition-colors duration-300 group-hover:text-green-400">
                      {step.title}
                    </h3>

                    <p className="text-sm leading-6 text-zinc-400 transition-colors duration-300 group-hover:text-zinc-300">
                      {step.desc}
                    </p>
                  </div>

                  {/* Bottom detail and animated accent */}
                  <div className="relative mt-auto pt-7">
                    <p className="mb-4 text-xs leading-5 text-zinc-500">
                      {step.detail}
                    </p>

                    <div className="h-px w-full overflow-hidden bg-zinc-800">
                      <div
                        className="h-full w-full origin-left bg-gradient-to-r from-green-500 to-emerald-300 transition-transform duration-700 ease-out motion-reduce:transition-none"
                        style={{
                          transform: isVisible
                            ? "scaleX(1)"
                            : "scaleX(0)",
                          transitionDelay: `${index * 180 + 250}ms`,
                        }}
                      />
                    </div>
                  </div>
                </article>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
