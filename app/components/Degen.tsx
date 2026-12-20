// Original "degen" mascot for Rug Pull: a round blob with a ◎ coin visor,
// stubby legs, a per-player color and an optional accessory.
import type { CSSProperties } from "react";

export const PALETTE = [
  { name: "lime", body: "#8bea3c", shade: "#5aa81f" },
  { name: "hot pink", body: "#ff5cc8", shade: "#c22e8f" },
  { name: "sky", body: "#3cc8ff", shade: "#1c86b8" },
  { name: "tangerine", body: "#ff9a2e", shade: "#c2650d" },
  { name: "violet", body: "#9b6bff", shade: "#6339c2" },
  { name: "lemon", body: "#ffe14d", shade: "#c2a312" },
  { name: "mint", body: "#4dffb0", shade: "#1fae70" },
  { name: "coral", body: "#ff6f61", shade: "#c23b2f" },
  { name: "white", body: "#f2f4ff", shade: "#aab0d6" },
  { name: "brown", body: "#b9774a", shade: "#7d4a28" },
  { name: "teal", body: "#1fd1c1", shade: "#11877d" },
  { name: "slate", body: "#7f8bb8", shade: "#4c5683" },
] as const;

export const ACCESSORIES = ["none", "party hat", "laser eyes", "crown", "headphones", "hoodie"] as const;

const LINE = "#0a0c24";

export type Mood = "idle" | "point" | "scared" | "run" | "dead" | "happy";

export function Degen({
  color = 0,
  acc = 0,
  size = 72,
  mood = "idle",
  bob = true,
  delay = 0,
  flip = false,
  style,
}: {
  color?: number;
  acc?: number;
  size?: number;
  mood?: Mood;
  bob?: boolean;
  delay?: number;
  flip?: boolean;
  style?: CSSProperties;
}) {
  const c = PALETTE[((color % 12) + 12) % 12];
  const running = mood === "run";
  return (
    <div
      className={bob && mood !== "dead" ? "bob" : undefined}
      style={{ width: size, height: size * 1.1, animationDelay: `${delay}s`, ...style }}
    >
      <svg viewBox="0 0 100 110" width={size} height={size * 1.1} style={{ overflow: "visible", transform: flip ? "scaleX(-1)" : undefined }} aria-hidden>
        {/* legs */}
        <g className={running ? "leg-a" : undefined} style={{ transformBox: "fill-box" }}>
          <rect x="30" y="84" width="15" height="20" rx="7" fill={c.shade} stroke={LINE} strokeWidth="4" />
        </g>
        <g className={running ? "leg-b" : undefined} style={{ transformBox: "fill-box" }}>
          <rect x="55" y="84" width="15" height="20" rx="7" fill={c.shade} stroke={LINE} strokeWidth="4" />
        </g>

        {/* pointing arm (behind body) */}
        {mood === "point" && <rect x="78" y="52" width="26" height="13" rx="6.5" fill={c.body} stroke={LINE} strokeWidth="4" transform="rotate(-18 80 58)" />}

        {/* hoodie back */}
        {acc === 5 && <path d="M14 60 Q12 14 50 10 Q88 14 86 60 Z" fill={c.shade} stroke={LINE} strokeWidth="4" />}

        {/* body */}
        <path d="M50 14 C80 14 88 38 88 60 C88 84 72 94 50 94 C28 94 12 84 12 60 C12 38 20 14 50 14 Z" fill={c.body} stroke={LINE} strokeWidth="4" />
        <path d="M24 72 C28 86 40 90 50 90" fill="none" stroke={c.shade} strokeWidth="5" strokeLinecap="round" opacity=".7" />
        {/* hoodie front rim */}
        {acc === 5 && <path d="M18 46 Q50 22 82 46" fill="none" stroke={c.shade} strokeWidth="8" strokeLinecap="round" />}

        {/* ◎ coin visor */}
        <rect x="26" y="34" width="52" height="28" rx="14" fill="#cfe9ff" stroke={LINE} strokeWidth="4" />
        <path d="M34 40 h14" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".9" />
        {mood === "dead" ? (
          <g stroke={LINE} strokeWidth="4" strokeLinecap="round">
            <path d="M40 42 l8 10 M48 42 l-8 10 M58 42 l8 10 M66 42 l-8 10" />
          </g>
        ) : (
          <g>
            <circle cx="64" cy="48" r="9" fill="#ffd23f" stroke={LINE} strokeWidth="3" />
            <circle cx="64" cy="48" r="4" fill="none" stroke={LINE} strokeWidth="2.5" />
            {mood === "scared" && <circle cx="40" cy="49" r="4" fill={LINE} />}
          </g>
        )}

        {/* mouth */}
        {mood === "happy" && <path d="M40 72 Q50 80 60 72" fill="none" stroke={LINE} strokeWidth="4" strokeLinecap="round" />}
        {mood === "scared" && <ellipse cx="50" cy="74" rx="5" ry="6" fill={LINE} />}

        {/* accessories */}
        {acc === 1 && (
          <g>
            <path d="M36 18 L54 -14 L66 20 Z" fill="#ff5c8a" stroke={LINE} strokeWidth="4" strokeLinejoin="round" />
            <path d="M44 4 L60 8 M40 12 L63 16" stroke="#ffd23f" strokeWidth="4" />
            <circle cx="54" cy="-15" r="6" fill="#ffd23f" stroke={LINE} strokeWidth="3" />
          </g>
        )}
        {acc === 2 && mood !== "dead" && (
          <g>
            <path d="M68 46 L130 36 L130 44 L68 50 Z" fill="#ff3b5c" opacity=".85" />
            <path d="M68 47 L130 40" stroke="#fff" strokeWidth="2" />
            <circle cx="64" cy="48" r="6" fill="#ff3b5c" stroke={LINE} strokeWidth="2" />
          </g>
        )}
        {acc === 3 && (
          <path d="M30 20 L30 2 L40 12 L50 -2 L60 12 L70 2 L70 20 Z" fill="#ffd23f" stroke={LINE} strokeWidth="4" strokeLinejoin="round" />
        )}
        {acc === 4 && (
          <g>
            <path d="M16 50 Q16 6 50 6 Q84 6 84 50" fill="none" stroke={LINE} strokeWidth="9" />
            <path d="M16 50 Q16 6 50 6 Q84 6 84 50" fill="none" stroke="#5b6cff" strokeWidth="4" />
            <rect x="6" y="40" width="16" height="26" rx="7" fill="#5b6cff" stroke={LINE} strokeWidth="4" />
            <rect x="78" y="40" width="16" height="26" rx="7" fill="#5b6cff" stroke={LINE} strokeWidth="4" />
          </g>
        )}
      </svg>
    </div>
  );
}

/** Dashed empty spot on the stage. */
export function Silhouette({ size = 64 }: { size?: number }) {
  return (
    <svg viewBox="0 0 100 110" width={size} height={size * 1.1} aria-hidden style={{ overflow: "visible" }}>
      <path d="M50 14 C80 14 88 38 88 60 C88 84 72 94 50 94 C28 94 12 84 12 60 C12 38 20 14 50 14 Z" fill="#ffffff0d" stroke="#ffffff40" strokeWidth="4" strokeDasharray="9 7" />
      <rect x="30" y="86" width="15" height="16" rx="7" fill="none" stroke="#ffffff30" strokeWidth="4" strokeDasharray="6 6" />
      <rect x="55" y="86" width="15" height="16" rx="7" fill="none" stroke="#ffffff30" strokeWidth="4" strokeDasharray="6 6" />
      <text x="50" y="66" textAnchor="middle" fontSize="30" fill="#ffffff55" fontFamily="var(--font-head)">?</text>
    </svg>
  );
}
