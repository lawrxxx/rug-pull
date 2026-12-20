// Cartoon scene pieces for Rug Pull (all original SVG/CSS).
import { Degen } from "./Degen";

const LINE = "#0a0c24";

export function Logo({ size = 92 }: { size?: number }) {
  return (
    <h1 className="head text-center" style={{ fontSize: size }}>
      <span className="outlined block text-gold" style={{ transform: "rotate(-4deg)", display: "inline-block" }}>RUG</span>{" "}
      <span className="outlined block text-danger wiggle" style={{ display: "inline-block" }}>PULL</span>
    </h1>
  );
}

/** Cartoon vault. state: closed | open | drained */
export function Vault({ state = "closed", size = 190, label }: { state?: "closed" | "open" | "drained"; size?: number; label?: string }) {
  return (
    <div className="relative" style={{ width: size, height: size * 0.95 }}>
      <svg viewBox="0 0 200 190" width={size} height={size * 0.95} style={{ overflow: "visible" }} aria-hidden>
        <rect x="14" y="20" width="172" height="150" rx="26" fill="#3d4796" stroke={LINE} strokeWidth="6" />
        <rect x="28" y="34" width="144" height="122" rx="18" fill="#0d1033" stroke={LINE} strokeWidth="5" />
        {/* gold inside */}
        <g className={state === "drained" ? "drain-down" : undefined} style={{ transformBox: "fill-box" }}>
          {[0, 1, 2, 3].map((r) =>
            [0, 1, 2, 3, 4].map((c) => (
              <ellipse key={`${r}-${c}`} cx={50 + c * 25 + (r % 2) * 12} cy={142 - r * 16} rx="13" ry="7" fill="#ffd23f" stroke={LINE} strokeWidth="3" />
            )),
          )}
        </g>
        {/* door */}
        <g className={state !== "closed" ? "door-open" : undefined} style={{ transformBox: "fill-box" }}>
          <rect x="28" y="34" width="144" height="122" rx="18" fill="#5361c9" stroke={LINE} strokeWidth="5" />
          <circle cx="100" cy="95" r="34" fill="#8e9bff" stroke={LINE} strokeWidth="5" />
          <circle cx="100" cy="95" r="12" fill="#ffd23f" stroke={LINE} strokeWidth="4" />
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <rect key={a} x="96" y="56" width="8" height="18" rx="4" fill="#cfd5ff" stroke={LINE} strokeWidth="3" transform={`rotate(${a} 100 95)`} />
          ))}
        </g>
        <rect x="30" y="168" width="26" height="14" rx="5" fill="#2a3170" stroke={LINE} strokeWidth="4" />
        <rect x="144" y="168" width="26" height="14" rx="5" fill="#2a3170" stroke={LINE} strokeWidth="4" />
      </svg>
      {label && (
        <div className="head outlined-sm absolute inset-x-0 -bottom-2 text-center text-2xl text-gold">{label}</div>
      )}
    </div>
  );
}

/** Loading: a degen running on a treadmill made of a price chart. */
export function Treadmill({ color = 0, acc = 0, text = "loading…" }: { color?: number; acc?: number; text?: string }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative h-40 w-64">
        <div className="absolute bottom-10 left-1/2 -translate-x-1/2">
          <Degen color={color} acc={acc} mood="run" size={84} bob={false} />
        </div>
        <div className="absolute bottom-0 h-12 w-full overflow-hidden rounded-2xl border-4 border-line bg-panel">
          <svg className="belt" viewBox="0 0 360 48" width="360" height="40" aria-hidden>
            <polyline
              points={Array.from({ length: 13 }, (_, i) => `${i * 30},${i % 2 ? 14 : 34}`).join(" ")}
              fill="none" stroke="#4dffb0" strokeWidth="4" strokeLinejoin="round"
            />
            {Array.from({ length: 12 }, (_, i) => (
              <rect key={i} x={i * 30 + 12} y={i % 3 ? 18 : 10} width="7" height={i % 3 ? 16 : 26} fill={i % 2 ? "#ff3b5c" : "#4dffb0"} stroke={LINE} strokeWidth="2" />
            ))}
          </svg>
        </div>
      </div>
      <p className="head text-3xl outlined-sm text-gold">{text}</p>
    </div>
  );
}

/** Timer as a candle that drains. */
export function CandleTimer({ left, total, danger }: { left: number; total: number; danger?: boolean }) {
  const pct = Math.max(0, Math.min(1, total ? left / total : 0));
  const color = danger ? "#ff3b5c" : "#4dffb0";
  return (
    <div className="flex items-center gap-3">
      <div className="relative h-24 w-10">
        <div className="absolute left-1/2 top-0 h-full w-1.5 -translate-x-1/2 rounded bg-line" />
        <div className="absolute bottom-2 left-0 h-[calc(100%-16px)] w-full overflow-hidden rounded-lg border-4 border-line bg-panel2">
          <div className="absolute bottom-0 w-full transition-[height] duration-300 ease-linear" style={{ height: `${pct * 100}%`, background: color }} />
        </div>
      </div>
      <div className={`head text-6xl tabular-nums outlined-sm ${danger ? "text-danger shake" : "text-white"}`}>{left}</div>
    </div>
  );
}

/** Trading-floor stage the degens stand on. */
export function Stage({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative">
      <div className="mb-2 flex items-center justify-center gap-2">
        <div className="head rounded-xl border-4 border-line bg-danger px-3 py-0.5 text-lg">TRADING FLOOR</div>
      </div>
      <div className="relative rounded-[28px] border-4 border-line bg-[#2a3170] px-2 pb-7 pt-4 shadow-[0_6px_0_#0a0c24]">
        {/* ticker */}
        <div className="absolute inset-x-3 top-1 overflow-hidden whitespace-nowrap text-[10px] font-extrabold text-mint/70">
          <div className="belt inline-block">◎ +4.20% · $RUG -99% · $DEV ??? · $HODL +69% · ◎ +4.20% · $RUG -99% · $DEV ???</div>
        </div>
        {children}
        <div className="absolute inset-x-0 bottom-0 h-5 rounded-b-[24px] border-t-4 border-line bg-[#3d4796]" />
      </div>
    </div>
  );
}

/** Liquidation: a red candle crushes the degen into coins. */
export function Liquidation({ color, acc, name, wasDev }: { color: number; acc: number; name: string; wasDev: boolean }) {
  const coins = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return { dx: Math.cos(a) * (70 + (i % 3) * 20), dy: Math.sin(a) * 50 - 40 };
  });
  return (
    <div className="flex flex-col items-center">
      <div className="relative h-64 w-56 overflow-visible">
        <div className="squash absolute bottom-0 left-1/2 -translate-x-1/2">
          <Degen color={color} acc={acc} mood="scared" size={110} bob={false} />
        </div>
        <div className="slam absolute bottom-0 left-1/2 -ml-10">
          <div className="mx-auto h-16 w-2 bg-line" />
          <div className="h-48 w-20 rounded-xl border-4 border-line bg-danger shadow-[inset_-10px_0_0_#a3122f]" />
        </div>
        {coins.map((c, i) => (
          <div key={i} className="burst absolute bottom-6 left-1/2 h-7 w-7 rounded-full border-4 border-line bg-gold" style={{ ["--dx" as any]: `${c.dx}px`, ["--dy" as any]: `${c.dy}px` }} />
        ))}
      </div>
      <div className="head mt-4 text-center text-5xl outlined text-danger spring" style={{ animationDelay: "1.4s" }}>LIQUIDATED</div>
      <div className="fade-up mt-3 text-center text-2xl" style={{ animationDelay: "1.8s" }}>
        <b>{name}</b> was {wasDev ? <span className="head outlined-sm text-3xl text-danger">THE DEV 😈</span> : <span className="head outlined-sm text-3xl text-mint">a holder</span>}
      </div>
    </div>
  );
}

/** Falling coins overlay. */
export function CoinRain({ n = 18 }: { n?: number }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {Array.from({ length: n }, (_, i) => (
        <div
          key={i}
          className="coin-fall absolute top-0 h-7 w-7 rounded-full border-4 border-line bg-gold"
          style={{ left: `${(i * 53) % 100}%`, animationDelay: `${(i % 7) * 0.3}s`, animationDuration: `${1.8 + (i % 4) * 0.3}s` }}
        />
      ))}
    </div>
  );
}

/** Dev escapes with the bag. */
export function DevRunsOff({ color, acc }: { color: number; acc: number }) {
  return (
    <div className="run-off relative inline-block">
      <Degen color={color} acc={acc} mood="run" size={90} bob={false} />
      <div className="absolute -right-6 top-6 flex h-14 w-14 items-center justify-center rounded-full border-4 border-line bg-[#c8a05a] text-xl">◎</div>
    </div>
  );
}
