"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { STAKE_PRESETS_SOL } from "@/lib/config";

const newId = () => String(Math.floor(Math.random() * 4_000_000_000) + 1);

export default function Home() {
  const router = useRouter();
  const [stake, setStake] = useState(STAKE_PRESETS_SOL[1]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pb-10 pt-8">
      <div className="overflow-hidden whitespace-nowrap text-xs uppercase tracking-widest text-white/40">
        <div className="marquee inline-block">
          {"🚨 dev wallet detected · liquidity unlocked · ser this is a rug · ngmi · wagmi · trust me bro · ".repeat(4)}
        </div>
      </div>

      <h1 className="display mt-10 text-7xl leading-[0.85] text-acid glow-acid">
        RUG
        <br />
        <span className="wobble inline-block text-rug glow-rug">PULL</span>
      </h1>
      <p className="mt-6 text-2xl font-bold leading-tight">
        one of your friends is the dev. <span className="text-acid">find them before they rug you.</span>
      </p>

      <div className="card mt-8 space-y-4">
        <div className="text-sm uppercase tracking-widest text-white/50">stake per player (devnet SOL)</div>
        <div className="grid grid-cols-3 gap-2">
          {STAKE_PRESETS_SOL.map((s) => (
            <button
              key={s}
              onClick={() => setStake(s)}
              className={`display rounded-xl py-3 text-lg ${stake === s ? "bg-gold text-ink" : "bg-white/5"}`}
            >
              ◎{s}
            </button>
          ))}
        </div>
        <button className="btn-acid w-full" onClick={() => router.push(`/lobby/${newId()}?new=1&stake=${stake}`)}>
          create lobby
        </button>
        <button className="btn-ghost w-full" onClick={() => router.push(`/lobby/${newId()}?new=1&stake=0`)}>
          try free mode 🎈
        </button>
      </div>

      <section className="mt-10 space-y-4">
        <h2 className="display text-3xl">how to play</h2>
        {[
          ["🪙", "5–8 frens join and stake the same amount into the treasury."],
          ["🎲", "MagicBlock VRF secretly makes one of you the dev. everyone else is a holder."],
          ["🗣️", "60s to argue on your call or group chat, then a 15s sealed vote."],
          ["🗳️", "votes flip at once. most-voted is out and their role is shown."],
          ["🔍", "each round one holder gets a private clue: “X is NOT the dev”. the dev gets a fake one to bluff with."],
          ["💸", "catch the dev → surviving holders split the pot. dev hits the final 2 → dev rugs everything."],
        ].map(([e, t]) => (
          <div key={t} className="flex gap-3 text-lg leading-snug">
            <span className="text-2xl">{e}</span>
            <span className="text-white/80">{t}</span>
          </div>
        ))}
        <p className="pt-2 text-sm text-white/40">
          rounds run inside a private MagicBlock ephemeral rollup, so nobody (not even the RPC) can peek at roles or votes. 5% protocol fee. devnet only.
        </p>
      </section>

      <footer className="mt-auto pt-10 text-center text-xs text-white/30">
        built for MagicBlock Solana Blitz v11 · <Link href="https://github.com/lawrxxx/rug-pull" className="underline">source</Link>
      </footer>
    </main>
  );
}
