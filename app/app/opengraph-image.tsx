import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";
export const alt = "Rug Pull: one of your friends is the dev";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const LINE = "#0a0c24";
const COLORS = ["#8bea3c", "#ff5cc8", "#3cc8ff", "#ff9a2e", "#9b6bff"];

function Blob({ c, x, y, s, dev }: { c: string; x: number; y: number; s: number; dev?: boolean }) {
  return (
    <svg width={s} height={s * 1.1} viewBox="0 0 100 110" style={{ position: "absolute", left: x, top: y }}>
      <rect x="30" y="84" width="15" height="20" rx="7" fill={c} stroke={LINE} strokeWidth="4" />
      <rect x="55" y="84" width="15" height="20" rx="7" fill={c} stroke={LINE} strokeWidth="4" />
      <path d="M50 14 C80 14 88 38 88 60 C88 84 72 94 50 94 C28 94 12 84 12 60 C12 38 20 14 50 14 Z" fill={c} stroke={LINE} strokeWidth="4" />
      <rect x="26" y="34" width="52" height="28" rx="14" fill="#cfe9ff" stroke={LINE} strokeWidth="4" />
      <circle cx="64" cy="48" r="9" fill={dev ? "#ff3b5c" : "#ffd23f"} stroke={LINE} strokeWidth="3" />
      {dev ? <path d="M36 18 L54 -10 L66 20 Z" fill="#ff3b5c" stroke={LINE} strokeWidth="4" /> : null}
    </svg>
  );
}

export default async function OG() {
  const font = await readFile(join(process.cwd(), "assets/LilitaOne-Regular.ttf"));
  const stroke = (w: number) =>
    [`${w}px 0 ${LINE}`, `-${w}px 0 ${LINE}`, `0 ${w}px ${LINE}`, `0 -${w}px ${LINE}`, `${w}px ${w}px ${LINE}`, `-${w}px ${w}px ${LINE}`, `${w}px -${w}px ${LINE}`, `-${w}px -${w}px ${LINE}`, `0 ${w + 8}px ${LINE}`].join(",");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "#12163a", fontFamily: "Lilita" }}>
        <div style={{ position: "absolute", left: 40, right: 40, bottom: 40, height: 150, borderRadius: 40, background: "#2a3170", border: `8px solid ${LINE}`, display: "flex" }} />
        {COLORS.map((c, i) => (
          <Blob key={c} c={c} x={70 + i * 220} y={300 + (i % 2) * 20} s={150} dev={i === 2} />
        ))}
        <div style={{ position: "absolute", top: 40, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 36, fontSize: 170 }}>
          <span style={{ color: "#ffd23f", textShadow: stroke(8) }}>RUG</span>
          <span style={{ color: "#ff3b5c", textShadow: stroke(8) }}>PULL</span>
        </div>
        <div style={{ position: "absolute", top: 228, left: 0, right: 0, display: "flex", justifyContent: "center", fontSize: 46, color: "#fff", textShadow: stroke(4) }}>
          one of your friends is the dev. find them!
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Lilita", data: font, style: "normal", weight: 400 }] },
  );
}
