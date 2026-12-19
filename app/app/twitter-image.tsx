import { ImageResponse } from "next/og";

export const alt = "Rug Pull: one of your friends is the dev";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OG() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", background: "#07060b", color: "#f4f1ff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", gap: 18, marginBottom: 10 }}>{["#b6ff3b", "#ff2e63", "#7c5cff", "#ffd23f", "#2ee6ff"].map((c, i) => (<div key={c} style={{ width: 54, height: 54, borderRadius: 27, background: i === 1 ? "#ff2e63" : c, border: i === 1 ? "6px solid #fff" : "none" }} />))}</div>
        <div style={{ fontSize: 170, fontWeight: 900, color: "#b6ff3b", letterSpacing: -8, display: "flex" }}>RUG PULL</div>
        <div style={{ fontSize: 44, fontWeight: 700, textAlign: "center", maxWidth: 1000, display: "flex" }}>one of your friends is the dev. find them before they rug you.</div>
        <div style={{ marginTop: 36, fontSize: 28, color: "#ff2e63", display: "flex" }}>5-8 players / stake SOL / vote / powered by MagicBlock</div>
      </div>
    ),
    size,
  );
}
