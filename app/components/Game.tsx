"use client";
import { BN } from "@coral-xyz/anchor";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import type { PublicKey } from "@solana/web3.js";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadBurner } from "@/lib/burner";
import { DISCUSS_SECS, ER_URL, ER_VALIDATOR, ER_WS_URL, PROGRAM_ID, RPC_URL, VOTE_SECS } from "@/lib/config";
import {
  activePlayers, hasVoted, isAlive, lamportsToSol, Lobby, NONE, PHASE, ROLE, RugClient, Seat, shortKey, WINNER,
} from "@/lib/rugpull";

const EMOJI = ["🐸", "🐶", "🐱", "🦊", "🐵", "🐼", "🦄", "🐳", "🦍", "🐙", "🐲", "🤖", "👽", "🧙", "🥷", "🤡"];
const COLORS = ["#b6ff3b", "#ff2e63", "#7c5cff", "#ffd23f", "#2ee6ff", "#ff8a3d", "#ff5ce1", "#3dff9e"];
const avatar = (k: PublicKey) => {
  const b = k.toBytes();
  return { e: EMOJI[b[0] % EMOJI.length], c: COLORS[b[1] % COLORS.length] };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function Game({ id }: { id: string }) {
  const lobbyId = useMemo(() => new BN(id), [id]);
  const search = useSearchParams();
  const router = useRouter();
  const wallet = useWallet();
  const [client, setClient] = useState<RugClient | null>(null);
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [reveal, setReveal] = useState<Lobby | null>(null);
  const [myVote, setMyVote] = useState<number | null>(null);
  const lastRound = useRef<number>(0);
  const auto = useRef<Set<string>>(new Set());

  useEffect(() => {
    setClient(
      new RugClient(
        { rpcUrl: RPC_URL, erUrl: ER_URL, erWsUrl: ER_WS_URL, erValidator: ER_VALIDATOR, programId: PROGRAM_ID, storage: localStorage },
        loadBurner(),
      ),
    );
  }, []);

  // poll the lobby (base layer before start, ER during the game)
  useEffect(() => {
    if (!client) return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await client.fetchLobby(lobbyId);
        if (stop) return;
        setLobby(r?.lobby ?? null);
        setLoaded(true);
      } catch (e) {
        console.warn(e);
      }
    };
    tick();
    const t = setInterval(tick, 1200);
    const c = setInterval(() => setNow(Date.now() / 1000), 250);
    return () => {
      stop = true;
      clearInterval(t);
      clearInterval(c);
    };
  }, [client, lobbyId]);

  const me = wallet.publicKey;
  const myIndex = lobby && me ? activePlayers(lobby).findIndex((p) => p.equals(me)) : -1;
  const joined = myIndex >= 0;
  const isHost = !!(lobby && me && lobby.host.equals(me));

  // my private seat (role + hint), readable only through my burner's TEE token
  useEffect(() => {
    if (!client || !lobby || !me || !joined || lobby.phase < PHASE.VOTING) return;
    client.fetchSeat(lobbyId, me).then((s) => s && setSeat(s)).catch(() => {});
  }, [client, lobby?.round, lobby?.phase, me, joined, lobbyId]);

  // show the vote reveal whenever a round resolves
  useEffect(() => {
    if (!lobby) return;
    if (lastRound.current && (lobby.round > lastRound.current || (lobby.phase >= PHASE.ENDED && lastRound.current === lobby.round && lobby.lastEliminated !== NONE && !reveal))) {
      if (lobby.lastVotes.some((v) => v !== NONE) || lobby.lastEliminated !== NONE) setReveal(lobby);
      setMyVote(null);
    }
    if (lobby.phase >= PHASE.VOTING) lastRound.current = lobby.phase >= PHASE.ENDED ? lobby.round + 1 : lobby.round;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobby?.round, lobby?.phase]);

  const run = useCallback(async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setErr(null);
    try {
      await fn();
    } catch (e: any) {
      console.error(e);
      setErr(String(e?.message ?? e).split("\n")[0].slice(0, 200));
    } finally {
      setBusy(null);
    }
  }, []);

  // ───────── automation: any player's client pushes the game forward ─────────
  // The lowest alive seat acts at once; everyone else steps in after a delay,
  // so the game never stalls if one phone locks.
  useEffect(() => {
    if (!client || !lobby || !joined) return;
    const leader = activePlayers(lobby).findIndex((_, i) => isAlive(lobby, i));
    const delay = myIndex === leader || (isHost && lobby.phase === PHASE.STARTING) ? 0 : 6000 + myIndex * 2500;
    const key = `${lobby.phase}-${lobby.round}`;
    const once = (fn: () => Promise<unknown>) => {
      if (auto.current.has(key)) return;
      auto.current.add(key);
      setTimeout(async () => {
        try {
          const fresh = (await client.fetchLobby(lobbyId))?.lobby;
          if (!fresh || `${fresh.phase}-${fresh.round}` !== key) return;
          await fn();
        } catch (e) {
          console.warn("auto step failed", e);
          auto.current.delete(key);
        }
      }, delay);
    };
    if (lobby.phase === PHASE.STARTING) {
      once(async () => {
        setBusy("dealing roles…");
        try {
          await client.waitDelegated(lobby);
          await client.initPermissions(lobby);
          await client.begin(lobby);
        } finally {
          setBusy(null);
        }
      });
    } else if (lobby.phase === PHASE.VOTING && now > lobby.voteClose.toNumber() + 2) {
      once(() => client.resolve(lobby));
    } else if (lobby.phase === PHASE.ENDED) {
      once(() => client.settle(lobby));
    } else if (lobby.phase === PHASE.SETTLED) {
      once(() => client.payout(lobby));
    }
  }, [client, lobby, joined, myIndex, isHost, now, lobbyId]);

  // ───────── actions ─────────
  const create = search.get("new") === "1";
  const stakeSol = Number(search.get("stake") ?? 0);

  const join = () =>
    run("joining…", async () => {
      if (!client || !me || !wallet.signAllTransactions) throw new Error("connect a wallet first");
      const stake = lobby ? lobby.stake : new BN(Math.round(stakeSol * 1e9));
      const tx = await client.joinTx(me, lobbyId, stake, DISCUSS_SECS, VOTE_SECS);
      await client.sendSigned([tx], wallet as any);
    });

  const start = () =>
    run("delegating to the rollup…", async () => {
      if (!client || !me || !lobby) return;
      const txs = await client.startTxs(me, lobby);
      await client.sendSigned(txs, wallet as any);
    });

  const vote = (target: number) =>
    run("sealing vote…", async () => {
      if (!client || !lobby || !me) return;
      await client.vote(lobby, me, target);
      setMyVote(target);
    });

  // ───────── render ─────────
  if (!loaded) return <Shell><div className="display mt-32 text-center text-3xl wobble">loading…</div></Shell>;

  if (!lobby) {
    return (
      <Shell>
        <h1 className="display mt-6 text-5xl">{create ? "new lobby" : "lobby not found"}</h1>
        {create ? (
          <div className="card mt-6 space-y-4">
            <Row k="lobby" v={`#${id}`} />
            <Row k="stake" v={stakeSol ? `◎${stakeSol} each` : "free mode (points only)"} />
            <Row k="timers" v={`${DISCUSS_SECS}s talk · ${VOTE_SECS}s vote`} />
            <ConnectOrDo label="create & join" onClick={join} busy={busy} />
          </div>
        ) : (
          <Link href="/" className="btn-acid mt-8 block text-center">go home</Link>
        )}
        <Err err={err} />
      </Shell>
    );
  }

  const players = activePlayers(lobby);
  const pot = lamportsToSol(lobby.stake) * lobby.n;

  return (
    <Shell>
      <header className="flex items-center justify-between">
        <Link href="/" className="display text-2xl text-acid">RUG PULL</Link>
        <div className="text-right text-xs text-white/50">
          lobby #{id}
          <div className="display text-lg text-gold">{lobby.stake.isZero() ? "FREE" : `◎${pot.toFixed(2)}`}</div>
        </div>
      </header>

      {reveal && <Reveal lobby={reveal} me={me} onDone={() => setReveal(null)} />}

      {lobby.phase === PHASE.LOBBY && (
        <LobbyView lobby={lobby} id={id} joined={joined} isHost={isHost} busy={busy} onJoin={join} onStart={start} />
      )}

      {(lobby.phase === PHASE.STARTING || lobby.phase === PHASE.ASSIGNING) && (
        <Center title="🎲 rolling VRF" sub="MagicBlock is secretly picking the dev inside a private rollup…" />
      )}

      {(lobby.phase === PHASE.VOTING || lobby.phase === PHASE.RESOLVING) && (
        <Round lobby={lobby} seat={seat} myIndex={myIndex} now={now} myVote={myVote} busy={busy} onVote={vote} />
      )}

      {lobby.phase >= PHASE.ENDED && <Result lobby={lobby} me={me} myIndex={myIndex} id={id} onRematch={() => router.push(`/lobby/${Math.floor(Math.random() * 4e9) + 1}?new=1&stake=${lamportsToSol(lobby.stake)}`)} />}

      {busy && <div className="fixed inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-pump px-5 py-2 text-sm font-bold pop">{busy}</div>}
      <Err err={err} />
      {!joined && lobby.phase !== PHASE.LOBBY && <p className="mt-6 text-center text-white/40">spectating 👀</p>}
      <p className="mt-8 text-center text-[10px] text-white/20">{players.length} players · round {lobby.round}</p>
    </Shell>
  );
}

// ───────────────────────────── views ─────────────────────────────

function LobbyView({ lobby, id, joined, isHost, busy, onJoin, onStart }: any) {
  const [copied, setCopied] = useState(false);
  const players: PublicKey[] = activePlayers(lobby);
  const share = async () => {
    const url = window.location.origin + `/lobby/${id}`;
    if (navigator.share) {
      navigator.share({ title: "Rug Pull", text: "one of us is the dev. join my lobby:", url }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };
  return (
    <section className="mt-6 space-y-5">
      <h1 className="display text-5xl leading-none">waiting for<br /><span className="text-acid">degens</span></h1>
      <div className="card grid grid-cols-2 gap-3 text-center">
        <Stat k="stake" v={lobby.stake.isZero() ? "free" : `◎${lamportsToSol(lobby.stake)}`} />
        <Stat k="treasury" v={lobby.stake.isZero() ? "points" : `◎${(lamportsToSol(lobby.stake) * lobby.n).toFixed(2)}`} />
      </div>
      <div className="grid grid-cols-4 gap-3">
        {Array.from({ length: 8 }).map((_, i) => {
          const p = players[i];
          const a = p && avatar(p);
          return (
            <div key={i} className={`flex aspect-square flex-col items-center justify-center rounded-2xl ${p ? "pop" : "border-2 border-dashed border-white/10"}`} style={p ? { background: a!.c + "22", border: `2px solid ${a!.c}` } : {}}>
              {p ? <><span className="text-3xl">{a!.e}</span><span className="text-[10px] text-white/60">{shortKey(p)}</span></> : <span className="text-white/20">?</span>}
            </div>
          );
        })}
      </div>
      <button className="btn-ghost w-full" onClick={share}>{copied ? "copied ✓" : "🔗 share invite link"}</button>
      {!joined && <ConnectOrDo label={lobby.stake.isZero() ? "join (free)" : `stake ◎${lamportsToSol(lobby.stake)} & join`} onClick={onJoin} busy={busy} />}
      {joined && isHost && (
        <button className="btn-acid w-full" disabled={lobby.n < 5 || !!busy} onClick={onStart}>
          {lobby.n < 5 ? `need ${5 - lobby.n} more` : "start game 🚀"}
        </button>
      )}
      {joined && !isHost && <p className="text-center text-white/50">you&apos;re in. waiting for the host to start…</p>}
    </section>
  );
}

function RoleCard({ seat }: { seat: Seat | null }) {
  const [peek, setPeek] = useState(false);
  const dev = seat?.role === ROLE.DEV;
  return (
    <button
      className="relative h-36 w-full select-none overflow-hidden rounded-3xl border-2 border-white/15 bg-panel"
      onPointerDown={() => setPeek(true)} onPointerUp={() => setPeek(false)} onPointerLeave={() => setPeek(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {!peek ? (
        <div className="flex h-full flex-col items-center justify-center">
          <span className="text-4xl">🫣</span>
          <span className="display mt-1 text-lg text-white/60">hold to peek your role</span>
        </div>
      ) : (
        <div className={`flip flex h-full flex-col items-center justify-center ${dev ? "bg-rug" : "bg-acid text-ink"}`}>
          <span className="text-4xl">{dev ? "😈" : "💎"}</span>
          <span className="display text-4xl">{seat ? (dev ? "YOU ARE THE DEV" : "HOLDER") : "…"}</span>
          <span className="text-sm font-bold opacity-80">{dev ? "survive to the final 2 and rug them all" : "find the dev. diamond hands."}</span>
        </div>
      )}
    </button>
  );
}

function Round({ lobby, seat, myIndex, now, myVote, busy, onVote }: any) {
  const open = lobby.voteOpen.toNumber();
  const close = lobby.voteClose.toNumber();
  const talking = now < open;
  const left = Math.max(0, Math.ceil((talking ? open : close) - now));
  const players: PublicKey[] = activePlayers(lobby);
  const alive = myIndex >= 0 && isAlive(lobby, myIndex);
  const canVote = alive && !talking && lobby.phase === PHASE.VOTING && !busy;
  const hint = seat && seat.hint !== NONE && seat.hintRound === lobby.round ? seat.hint : null;

  return (
    <section className="mt-5 space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <div className="text-xs uppercase tracking-widest text-white/50">round {lobby.round}</div>
          <div className="display text-3xl">{lobby.phase === PHASE.RESOLVING ? "counting votes…" : talking ? "discuss 🗣️" : "VOTE NOW 🗳️"}</div>
        </div>
        <div className={`display text-6xl tabular-nums ${!talking && left <= 5 ? "text-rug shake" : "text-acid"}`}>{lobby.phase === PHASE.RESOLVING ? "🎲" : left}</div>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/10">
        <div className="h-full bg-acid transition-all" style={{ width: `${(left / (talking ? lobby.discussSecs : lobby.voteSecs)) * 100}%` }} />
      </div>

      {myIndex >= 0 && <RoleCard seat={seat} />}

      {hint !== null && (
        <div className="card pop border-gold/40 bg-gold/10 text-lg">
          🔍 <b>private intel:</b> {avatar(players[hint]).e} <b>{shortKey(players[hint])}</b> is <b className="text-acid">NOT</b> the dev
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {players.map((p, i) => {
          const a = avatar(p);
          const dead = !isAlive(lobby, i);
          const mine = myVote === i;
          return (
            <button
              key={i}
              disabled={!canVote || dead || i === myIndex}
              onClick={() => onVote(i)}
              className={`relative flex items-center gap-3 rounded-2xl p-3 text-left transition active:scale-95 ${dead ? "opacity-30 grayscale" : ""} ${mine ? "ring-4 ring-rug" : ""}`}
              style={{ background: a.c + "1f", border: `2px solid ${a.c}66` }}
            >
              <span className="text-3xl">{dead ? "🪦" : a.e}</span>
              <span className="min-w-0">
                <span className="block truncate font-bold">{i === myIndex ? "you" : shortKey(p)}</span>
                <span className="text-xs text-white/50">{dead ? (lobby.roles[i] === ROLE.DEV ? "was the dev" : "was a holder") : hasVoted(lobby, i) ? "voted ✓" : "thinking…"}</span>
              </span>
              {mine && <span className="absolute right-2 top-2 text-xs font-bold text-rug">your vote</span>}
            </button>
          );
        })}
      </div>
      {!alive && myIndex >= 0 && <p className="text-center text-white/50">you got voted out. watch the chaos 🍿</p>}
      {alive && talking && <p className="text-center text-sm text-white/40">voting opens in {left}s. argue on your call.</p>}
    </section>
  );
}

function Reveal({ lobby, me, onDone }: { lobby: Lobby; me: PublicKey | null; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 7000);
    return () => clearTimeout(t);
  }, [onDone]);
  const players = activePlayers(lobby);
  const out = lobby.lastEliminated;
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-center bg-ink/95 p-6" onClick={onDone}>
      <h2 className="display text-center text-4xl">votes revealed</h2>
      <div className="mx-auto mt-6 w-full max-w-sm space-y-2">
        {players.map((p, i) =>
          lobby.lastVotes[i] === NONE ? null : (
            <div key={i} className="flip flex items-center justify-between rounded-xl bg-white/5 px-4 py-2" style={{ animationDelay: `${i * 0.12}s` }}>
              <span>{avatar(p).e} {me && p.equals(me) ? "you" : shortKey(p)}</span>
              <span className="text-white/40">→</span>
              <span>{avatar(players[lobby.lastVotes[i]]).e} {shortKey(players[lobby.lastVotes[i]])}</span>
            </div>
          ),
        )}
      </div>
      {out !== NONE ? (
        <div className="pop mt-8 text-center" style={{ animationDelay: "1s" }}>
          <div className="text-6xl">{avatar(players[out]).e}</div>
          <div className="display text-3xl">{shortKey(players[out])} is out</div>
          <div className={`display mt-2 text-5xl ${lobby.roles[out] === ROLE.DEV ? "text-rug glow-rug" : "text-acid glow-acid"}`}>
            {lobby.roles[out] === ROLE.DEV ? "WAS THE DEV 😈" : "was a holder 💎"}
          </div>
        </div>
      ) : (
        <div className="display mt-8 text-center text-3xl text-white/60">no votes. nobody is out.</div>
      )}
    </div>
  );
}

function Result({ lobby, me, myIndex, id, onRematch }: any) {
  const players: PublicKey[] = activePlayers(lobby);
  const caught = lobby.winner === WINNER.HOLDERS;
  const devIdx = lobby.roles.findIndex((r: number) => r === ROLE.DEV);
  const pot = lamportsToSol(lobby.stake) * lobby.n;
  const winners = players.map((_, i) => i).filter((i) => (caught ? lobby.roles[i] === ROLE.HOLDER && isAlive(lobby, i) : i === devIdx));
  const share = winners.length ? (pot * 0.95) / winners.length : 0;
  const iWon = winners.includes(myIndex);
  const status = lobby.phase === PHASE.PAID ? "paid out ✓" : lobby.phase === PHASE.SETTLED ? "settling on Solana…" : "committing from the rollup…";
  const text = caught ? `we caught the dev in Rug Pull 🕵️ lobby #${id}` : `I got rugged in Rug Pull 😭 lobby #${id}`;
  return (
    <section className="mt-6 space-y-5 text-center">
      <div className={`display pop text-7xl leading-none ${caught ? "text-acid glow-acid" : "text-rug glow-rug"}`}>{caught ? "DEV CAUGHT" : "RUGGED"}</div>
      <p className="text-xl">{caught ? "the holders survive. diamond hands paid off." : `${shortKey(players[devIdx])} was the dev and drained the treasury.`}</p>

      {!lobby.stake.isZero() && (
        <div className="relative mx-auto h-48 w-32 overflow-hidden rounded-b-3xl rounded-t-lg border-4 border-white/20">
          <div className={`absolute bottom-0 w-full ${caught ? "bg-acid" : "bg-rug drain"}`} style={{ height: caught ? "100%" : undefined }} />
          <div className="display absolute inset-0 flex items-center justify-center text-2xl text-ink mix-blend-difference">◎{pot.toFixed(2)}</div>
          {!caught && <span className="coin absolute left-1/2 top-2 text-2xl">💸</span>}
        </div>
      )}

      <div className="card space-y-2 text-left">
        {players.map((p, i) => (
          <div key={i} className="flex items-center justify-between">
            <span>{avatar(p).e} {me && p.equals(me) ? "you" : shortKey(p)} <span className="text-xs text-white/40">{lobby.roles[i] === ROLE.DEV ? "😈 dev" : "💎 holder"}</span></span>
            <span className={winners.includes(i) ? "font-bold text-acid" : "text-white/30"}>
              {winners.includes(i) ? (lobby.stake.isZero() ? "+100 pts" : `+◎${share.toFixed(3)}`) : "—"}
            </span>
          </div>
        ))}
        <div className="pt-2 text-xs text-white/40">{status}{!lobby.stake.isZero() && " · 5% protocol fee"}</div>
      </div>
      {myIndex >= 0 && <div className="display text-3xl">{iWon ? "you won 🎉" : "ngmi 💀"}</div>}

      <div className="grid grid-cols-2 gap-3">
        <a className="btn-ghost text-sm" target="_blank" rel="noreferrer" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`}>share on X</a>
        <a className="btn-ghost text-sm" target="_blank" rel="noreferrer" href={`https://explorer.solana.com/address/${PROGRAM_ID.toBase58()}?cluster=devnet`}>explorer ↗</a>
      </div>
      <button className="btn-acid w-full" onClick={onRematch}>rematch 🔁</button>
    </section>
  );
}

// ───────────────────────────── bits ─────────────────────────────

function ConnectOrDo({ label, onClick, busy }: { label: string; onClick: () => void; busy: string | null }) {
  const { publicKey, wallets } = useWallet();
  const [mobileNoWallet, setMobileNoWallet] = useState(false);
  useEffect(() => {
    setMobileNoWallet(/Android|iPhone|iPad/i.test(navigator.userAgent) && wallets.filter((w) => w.readyState === "Installed").length === 0);
  }, [wallets]);
  if (publicKey) return <button className="btn-acid w-full" disabled={!!busy} onClick={onClick}>{busy ?? label}</button>;
  const url = typeof window !== "undefined" ? window.location.href : "";
  const ref = typeof window !== "undefined" ? window.location.origin : "";
  return (
    <div className="space-y-3">
      <div className="flex justify-center"><WalletMultiButton /></div>
      {mobileNoWallet && (
        <div className="grid grid-cols-2 gap-2">
          <a className="btn-ghost text-center text-sm" href={`https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(ref)}`}>open in Phantom</a>
          <a className="btn-ghost text-center text-sm" href={`https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(ref)}`}>open in Solflare</a>
        </div>
      )}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto min-h-dvh max-w-md px-5 pb-16 pt-5">{children}</main>;
}
function Center({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="mt-24 text-center">
      <div className="display wobble text-5xl">{title}</div>
      <p className="mt-4 text-white/60">{sub}</p>
    </div>
  );
}
function Stat({ k, v }: { k: string; v: string }) {
  return <div><div className="text-xs uppercase tracking-widest text-white/50">{k}</div><div className="display text-2xl text-gold">{v}</div></div>;
}
function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><span className="text-white/50">{k}</span><span className="font-bold">{v}</span></div>;
}
function Err({ err }: { err: string | null }) {
  return err ? <p className="mt-4 break-words rounded-xl bg-rug/20 p-3 text-sm text-rug">{err}</p> : null;
}
