"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Degen } from "@/components/Degen";
import { Logo, Vault } from "@/components/Scenes";
import { IS_MAINNET, STAKE_PRESETS_SOL } from "@/lib/config";

const newId = () => String(Math.floor(Math.random() * 4_000_000_000) + 1);

const HOW = [
  { t: "Stake up", d: "5–8 degens join and drop the same stake into the vault.", art: <Coins /> },
  { t: "One is the dev", d: "MagicBlock VRF secretly picks the dev. Everyone else is a holder.", art: <Degen color={4} acc={2} size={58} /> },
  { t: "Talk it out", d: "60s on your call or group chat. Hit PANIC SELL to vote early.", art: <Bubble /> },
  { t: "Sealed vote", d: "Point at a degen. All votes flip at once. Most votes gets liquidated.", art: <Degen color={7} mood="point" size={58} /> },
  { t: "Secret intel", d: "Each round one holder learns who's NOT the dev. The dev gets a fake tip.", art: <Intel /> },
  { t: "Payday", d: "Catch the dev: holders split the vault. Dev in the final 2: the dev rugs it all.", art: <Vault size={64} /> },
];

export default function Home() {
  const router = useRouter();
  const [stake, setStake] = useState(STAKE_PRESETS_SOL[1]);

  return (
    <main className="mx-auto max-w-[430px] px-4 pb-14 pt-6">
      <Logo />
      <p className="mt-2 text-center text-xl leading-snug">
        one of your friends is the dev.
        <br />
        <span className="text-gold">find them before they rug you.</span>
      </p>

      {/* hero: degens bouncing around the vault */}
      <div className="relative mx-auto mt-4 flex h-64 w-full items-end justify-center">
        <div className="absolute left-1/2 top-6 -translate-x-1/2">
          <Vault size={170} />
        </div>
        {[
          { c: 0, a: 1, x: "2%", y: 120, d: 0 },
          { c: 1, a: 3, x: "20%", y: 170, d: 0.3 },
          { c: 2, a: 4, x: "66%", y: 165, d: 0.6 },
          { c: 3, a: 2, x: "82%", y: 110, d: 0.9 },
          { c: 6, a: 5, x: "40%", y: 190, d: 1.2 },
        ].map((p) => (
          <div key={p.c} className="hop absolute" style={{ left: p.x, top: p.y, animationDelay: `${p.d}s` }}>
            <Degen color={p.c} acc={p.a} size={62} bob={false} flip={p.c === 3} />
          </div>
        ))}
      </div>

      <section className="card mt-8">
        <div className="head mb-3 text-center text-2xl">pick your stake</div>
        <div className="flex justify-center gap-4">
          {STAKE_PRESETS_SOL.map((s) => (
            <button key={s} className="coin-chip" data-on={stake === s} onClick={() => setStake(s)} aria-pressed={stake === s}>
              ◎{s}
            </button>
          ))}
        </div>
        <p className="mt-2 text-center text-xs text-white/60">{IS_MAINNET ? "SOL" : "devnet SOL"} · 5% protocol fee</p>
        <div className="mt-5 grid gap-5">
          <button className="btn3d w-full" onClick={() => router.push(`/lobby/${newId()}?new=1&stake=${stake}`)}>
            create lobby
          </button>
          <button className="btn3d blue w-full" onClick={() => router.push(`/lobby/${newId()}?new=1&stake=0&free=1`)}>
            free play
          </button>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="head outlined-sm mb-4 text-center text-4xl text-gold">how to play</h2>
        <div className="grid grid-cols-2 gap-3">
          {HOW.map((h, i) => (
            <div key={h.t} className="card fade-up flex flex-col items-center !p-3 text-center" style={{ animationDelay: `${i * 0.06}s` }}>
              <div className="flex h-20 items-center justify-center">{h.art}</div>
              <div className="head mt-1 text-xl">{h.t}</div>
              <p className="mt-1 text-[13px] leading-snug text-white/80">{h.d}</p>
            </div>
          ))}
        </div>
        <p className="mt-5 text-center text-sm text-white/60">
          rounds run inside a private MagicBlock rollup. nobody, not even the RPC, can peek at roles or votes.
        </p>
      </section>

      <footer className="mt-10 text-center text-xs text-white/40">
        built for MagicBlock Solana Blitz v11 · <Link href="https://github.com/lawrxxx/rug-pull" className="underline">source</Link>
      </footer>
    </main>
  );
}

function Coins() {
  return (
    <div className="relative h-16 w-20">
      {[0, 1, 2].map((i) => (
        <div key={i} className="absolute h-9 w-14 rounded-[50%] border-4 border-line bg-gold" style={{ left: 8, bottom: i * 12 }} />
      ))}
    </div>
  );
}
function Bubble() {
  return (
    <div className="relative rounded-2xl border-4 border-line bg-white px-3 py-1 text-lg text-line">
      sus 👀
      <div className="absolute -bottom-3 left-4 h-4 w-4 rotate-45 border-b-4 border-r-4 border-line bg-white" />
    </div>
  );
}
function Intel() {
  return (
    <div className="flex h-16 w-14 rotate-[-6deg] flex-col items-center justify-center rounded-lg border-4 border-line bg-gold text-line">
      <span className="text-xl">🔍</span>
      <span className="head text-xs">NOT DEV</span>
    </div>
  );
}
