"use client";

import { useEffect, useRef } from "react";

type ExportWaveformProps = {
  /** Finished part, 0 to 100. */
  percent: number;
  state: "running" | "done" | "failed";
};

const HEIGHT = 66;
const PITCH = 8; // Distance between two bars, in CSS pixels.
const PIXEL_COUNT = 16;

/** Fixed pseudo-random number (0 to 1), so every frame draws the same pattern. */
const noise = (index: number) => {
  const value = Math.sin(index * 127.1) * 43758.5453;
  return value - Math.floor(value);
};

const barLevel = (index: number) =>
  0.28 +
  0.72 *
    Math.abs(
      Math.sin(index * 0.55) * 0.55 +
        Math.sin(index * 1.7 + 1) * 0.3 +
        Math.sin(index * 0.21 + 2) * 0.35
    );

function drawWaveform(
  context: CanvasRenderingContext2D,
  width: number,
  fraction: number,
  time: number,
  state: ExportWaveformProps["state"],
  doneFor: number
) {
  context.clearRect(0, 0, width, HEIGHT);
  const middle = HEIGHT / 2;
  const count = Math.floor(width / PITCH);
  const head = fraction * width;

  const green = context.createLinearGradient(0, 6, 0, HEIGHT - 6);
  green.addColorStop(0, "#a7f8bd");
  green.addColorStop(0.5, "#2fd45a");
  green.addColorStop(1, "#12913a");

  for (let index = 0; index < count; index += 1) {
    const x = index * PITCH + PITCH / 2;
    if (x > head) {
      context.fillStyle = "#39413d";
      context.fillRect(x - 2, middle - 2, 4, 4);
      continue;
    }
    let level = barLevel(index);
    if (state !== "failed") {
      level *= 0.86 + 0.14 * Math.sin(time * 5 + index * 0.5);
    }
    if (state === "running") {
      // Bars next to the play button bounce the most.
      const distance = (head - x) / PITCH;
      if (distance < 9) {
        level += (1 - distance / 9) * (0.3 + 0.3 * Math.sin(time * 13 + index * 1.3));
      }
    }
    if (state === "done") {
      // One wave runs through the whole bar when the export is complete.
      level *= 1 + 0.55 * Math.exp(-(((index - doneFor * 60) / 6) ** 2));
    }
    const height = Math.max(5, Math.min(1, level) * (HEIGHT - 14));
    context.fillStyle = state === "failed" ? "#6b7280" : green;
    context.beginPath();
    context.roundRect(x - 2.5, middle - height / 2, 5, height, 2.5);
    context.fill();
  }

  if (state !== "running") return;

  // Pixels from the PakCut logo fly into the play button.
  context.fillStyle = "#4ade80";
  for (let index = 0; index < PIXEL_COUNT; index += 1) {
    const life = (time * (0.7 + noise(index) * 0.6) + noise(index + 40)) % 1;
    const size = 3 + noise(index + 9) * 5;
    const x = head + 16 + (70 + noise(index + 3) * 50) * (1 - life) * (1 - life * 0.2);
    const y = middle + (noise(index + 20) - 0.5) * 60 * (1 - life * life);
    if (x > width - 4) continue;
    context.globalAlpha = Math.max(
      0,
      Math.min(1, life * 2.2) * (1 - Math.max(0, life - 0.85) * 6)
    );
    context.fillRect(x - size / 2, y - size / 2, size, size);
  }
  context.globalAlpha = 1;

  const buttonX = Math.max(18, Math.min(width - 18, head));
  context.fillStyle = "#22c55e29";
  context.beginPath();
  context.arc(buttonX, middle, 24 + 2 * Math.sin(time * 6), 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#0b1f12";
  context.strokeStyle = "#4ade80";
  context.lineWidth = 2.5;
  context.beginPath();
  context.arc(buttonX, middle, 17, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.fillStyle = "#8cf6a7";
  context.strokeStyle = "#8cf6a7";
  context.lineWidth = 2;
  context.lineJoin = "round";
  context.beginPath();
  context.moveTo(buttonX - 4.5, middle - 7.5);
  context.lineTo(buttonX + 8, middle);
  context.lineTo(buttonX - 4.5, middle + 7.5);
  context.closePath();
  context.fill();
  context.stroke();
}

/** Export progress drawn as a sound wave that fills up from left to right. */
export default function ExportWaveform({ percent, state }: ExportWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shownRef = useRef(percent / 100);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const target = state === "done" ? 1 : Math.max(0, Math.min(1, percent / 100));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const startedAt = performance.now();
    let previous = startedAt;
    let frame = 0;

    const draw = (now: number) => {
      const width = canvas.clientWidth;
      const ratio = window.devicePixelRatio || 1;
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(HEIGHT * ratio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);

      // Glide to the newest value: the server only reports it every second or so.
      const step = Math.min(0.1, (now - previous) / 1000);
      previous = now;
      shownRef.current = reducedMotion
        ? target
        : shownRef.current + (target - shownRef.current) * (1 - Math.exp(-step * 3));
      drawWaveform(
        context,
        width,
        shownRef.current,
        reducedMotion ? 0 : now / 1000,
        state,
        reducedMotion ? 10 : (now - startedAt) / 1000
      );
      if (!reducedMotion && state !== "failed") frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [percent, state]);

  return (
    <div className="sk-well px-[11px]" style={{ borderRadius: 14 }}>
      <canvas ref={canvasRef} aria-hidden="true" className="block w-full" style={{ height: HEIGHT }} />
    </div>
  );
}