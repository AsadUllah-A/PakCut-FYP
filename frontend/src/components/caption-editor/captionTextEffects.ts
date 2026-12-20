import type { CSSProperties } from "react";

export function silverChromeTextStyle(): CSSProperties {
  return {
    backgroundImage:
      "linear-gradient(180deg, #363c42 0%, #7d858d 14%, #e8ebee 27%, #ffffff 36%, #aeb5bc 47%, #f7f8f9 57%, #8a929a 70%, #dfe3e6 82%, #606870 100%)",
    backgroundClip: "text",
    WebkitBackgroundClip: "text",
    color: "transparent",
    WebkitTextFillColor: "transparent",
    WebkitTextStroke: "0.55px #4e555c",
    textShadow:
      "0 -1px 0 rgba(255,255,255,0.95), 0 1px 0 rgba(20,24,29,0.9), 1px 2px 0 #373d43, 2px 3px 0 #292e33, 3px 4px 0 #171a1e, 0 7px 8px rgba(0,0,0,0.72), 0 12px 15px rgba(0,0,0,0.45)",
  };
}
