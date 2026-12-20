"use client";
import { BN } from "@coral-xyz/anchor";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ACCESSORIES, Degen, PALETTE, Silhouette } from "@/components/Degen";
import { CandleTimer, CoinRain, DevRunsOff, Liquidation, Stage, Treadmill, Vault } from "@/components/Scenes";
import { useTeeAttestation, type Attestation } from "@/lib/attest";
import { loadBurner } from "@/lib/burner";
import { demoLobby } from "@/lib/demo";
import { DISCUSS_SECS, ER_URL, EXPLORER_CLUSTER, IS_MAINNET, ER_VALIDATOR, ER_WS_URL, PROGRAM_ID, RPC_URL, VOTE_SECS } from "@/lib/config";
import {
  activePlayers, hasPanicked, hasVoted, isAlive, lamportsToSol, Lobby, lookOf, nameOf, NONE, PHASE, ROLE, RugClient, Seat, shortKey, stuckIn, WINNER, CLOSE_GRACE_SECS,
} from "@/lib/rugpull";

const FREE_RENT = 0.015 * LAMPORTS_PER_SOL;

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
  const [editing, setEditing] = useState(false);
  const lastRound = useRef(0);
  const attestation = useTeeAttestation(ER_URL, !search.get("demo"));
  const auto = useRef<Set<string>>(new Set());

  useEffect(() => {
    setClient(
      new RugClient(
        { rpcUrl: RPC_URL, erUrl: ER_URL, erWsUrl: ER_WS_URL, erValidator: ER_VALIDATOR, programId: PROGRAM_ID, storage: localStorage },
        loadBurner(),
      ),
    );
  }, []);

  const demo = search.get("demo");
  useEffect(() => {
    if (!client) return;
    if (demo) {
      setLobby(demoLobby(demo, client.burner.publicKey));
      setLoaded(true);
      const c = setInterval(() => setNow(Date.now() / 1000), 250);
      return () => clearInterval(c);
    }
    let stop = false;
    const tick = async () => {
      try {
        const r = await client.fetchLobby(lobbyId);
        if (stop) return;
        setLobby(r?.lobby ?? null);
        setLoaded(true);
      } catch {
        /* transient RPC hiccup: next tick retries */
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
  }, [client, lobbyId, demo]);

  // who am I? wallet player, or (free play) my session key
  const burnerKey = client?.burner.publicKey ?? null;
  const players = lobby ? activePlayers(lobby) : [];
  const walletIdx = wallet.publicKey ? players.findIndex((p) => p.equals(wallet.publicKey!)) : -1;
  const burnerIdx = burnerKey ? players.findIndex((p) => p.equals(burnerKey)) : -1;
  const myIndex = walletIdx >= 0 ? walletIdx : burnerIdx;
  const me: PublicKey | null = myIndex >= 0 ? players[myIndex] : null;
  const joined = myIndex >= 0;
  const isHost = !!(lobby && me && lobby.host.equals(me));
  const myLook = lobby && myIndex >= 0 ? lookOf(lobby, myIndex) : { color: 0, acc: 0 };

  useEffect(() => {
    if (!client || !lobby || !me || demo || lobby.phase < PHASE.VOTING) return;
    client.fetchSeat(lobbyId, me).then((s) => s && setSeat(s)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, lobby?.round, lobby?.phase, me?.toBase58(), lobbyId]);

  // a round just resolved → reveal + liquidation
  useEffect(() => {
    if (!lobby) return;
    if (lastRound.current && lobby.phase >= PHASE.VOTING) {
      const resolved = lobby.round > lastRound.current || (lobby.phase >= PHASE.ENDED && lastRound.current === lobby.round);
      if (resolved && (lobby.lastEliminated !== NONE || lobby.lastVotes.some((v) => v !== NONE))) setReveal(lobby);
      if (resolved) setMyVote(null);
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
      setErr(String(e?.message ?? e).split("\n")[0].slice(0, 220));
    } finally {
      setBusy(null);
    }
  }, []);

  // automation: any player's client pushes the game forward
  useEffect(() => {
    if (!client || !lobby || !joined || demo) return;
    const leader = players.findIndex((_, i) => isAlive(lobby, i));
    const delay = myIndex === leader || (isHost && lobby.phase === PHASE.STARTING) ? 0 : 6000 + myIndex * 2500;
    const key = `${lobby.phase}-${lobby.round}`;
    const once = (fn: () => Promise<unknown>, tag = "") => {
      const k = key + tag;
      if (auto.current.has(k)) return;
      auto.current.add(k);
      setTimeout(async () => {
        try {
          const fresh = (await client.fetchLobby(lobbyId))?.lobby;
          if (!fresh || `${fresh.phase}-${fresh.round}` !== key) return;
          await fn();
        } catch {
          auto.current.delete(k); // retry on the next poll
        }
      }, delay);
    };
    if (lobby.phase === PHASE.STARTING) {
      once(async () => {
        await client.waitDelegated(lobby);
        await client.initPermissions(lobby);
        await client.begin(lobby);
      });
    } else if (lobby.phase === PHASE.VOTING && now > lobby.voteClose.toNumber() + 2) {
      once(() => client.resolve(lobby));
    } else if (lobby.phase === PHASE.ENDED) {
      once(() => client.settle(lobby));
    } else if (lobby.phase === PHASE.SETTLED) {
      once(() => client.payout(lobby));
    }
    // stalled game (VRF never answered, nobody resolved): end it with a refund
    const left = stuckIn(lobby, now);
    if (lobby.phase !== PHASE.LOBBY && left !== null && left <= 0) {
      once(() => (lobby.phase === PHASE.STARTING ? client.abort(lobby).catch(() => client.cancel(lobby)) : client.abort(lobby)), "-abort");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, lobby, joined, myIndex, isHost, now, lobbyId]);

  // ───────── actions ─────────
  const create = search.get("new") === "1";
  const stakeSol = Number(search.get("stake") ?? 0);
  const isFree = lobby ? lobby.stake.isZero() : stakeSol === 0;

  const joinWithWallet = () =>
    run("joining…", async () => {
      if (!client || !wallet.publicKey || !wallet.signAllTransactions) throw new Error("connect a wallet first");
      const stake = lobby ? lobby.stake : new BN(Math.round(stakeSol * 1e9));
      const tx = await client.joinTx(wallet.publicKey, lobbyId, stake, DISCUSS_SECS, VOTE_SECS);
      await client.sendSigned([tx], wallet as any);
    });

  const [needsFunding, setNeedsFunding] = useState(false);
  const joinFree = (nickname: string) =>
    run("joining…", async () => {
      if (!client) return;
      const bal = await client.base.getBalance(client.burner.publicKey);
      if (bal < FREE_RENT) {
        const r = await fetch("/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: client.burner.publicKey.toBase58() }) });
        if (!r.ok) {
          setNeedsFunding(true);
          throw new Error(IS_MAINNET ? "free play needs ~0.02 SOL on your session key for rent (see below)" : "free play needs a pinch of devnet SOL for rent (see below)");
        }
        for (let i = 0; i < 20 && (await client.base.getBalance(client.burner.publicKey)) < FREE_RENT; i++) await new Promise((r) => setTimeout(r, 1000));
      }
      await client.joinAsBurner(lobbyId, DISCUSS_SECS, VOTE_SECS);
      const fresh = (await client.fetchLobby(lobbyId))?.lobby;
      if (fresh && nickname.trim()) {
        const idx = activePlayers(fresh).findIndex((p) => p.equals(client.burner.publicKey));
        await client.setLook(fresh, client.burner.publicKey, (fresh.looks[idx] ?? idx) & 255, nickname);
      }
    });

  const cancelGame = () =>
    run("cancelling…", async () => {
      if (!client || !lobby) return;
      await client.cancel(lobby);
    });

  const reclaim = () =>
    run("reclaiming rent…", async () => {
      if (!client || !lobby) return;
      await client.closeGame(lobby);
    });

  const start = () =>
    run("moving to the rollup…", async () => {
      if (!client || !lobby || !me) return;
      const txs = await client.startTxs(me, lobby);
      if (me.equals(client.burner.publicKey)) {
        for (const t of txs) {
          t.sign(client.burner);
          const sig = await client.base.sendRawTransaction(t.serialize());
          await client.base.confirmTransaction(sig, "confirmed");
        }
      } else {
        await client.sendSigned(txs, wallet as any);
      }
    });

  const vote = (target: number) =>
    run("sealing vote…", async () => {
      if (!client || !lobby || !me) return;
      await client.vote(lobby, me, target);
      setMyVote(target);
    });

  const panic = () =>
    run("PANIC!", async () => {
      if (!client || !lobby || !me) return;
      await client.panic(lobby, me);
    });

  const saveLook = (color: number, acc: number, nickname: string) =>
    run("dressing up…", async () => {
      if (!client || !lobby || !me) return;
      await client.setLook(lobby, me, (acc << 4) | color, nickname);
      setEditing(false);
    });

  const label = (i: number) => {
    if (!lobby) return "";
    const n = nameOf(lobby, i);
    return i === myIndex ? (n && n !== "you" ? `${n} (you)` : "you") : n || shortKey(players[i]);
  };

  // ───────── render ─────────
  if (!loaded) return <Shell><div className="mt-32"><Treadmill text="loading…" /></div></Shell>;

  if (!lobby) {
    return (
      <Shell>
        <TopBar id={id} />
        {create ? (
          <CreatePanel id={id} stakeSol={stakeSol} free={isFree} busy={busy} onWallet={joinWithWallet} onFree={joinFree} needsFunding={needsFunding} burner={burnerKey} />
        ) : (
          <div className="card mt-10 text-center">
            <Degen color={11} mood="scared" size={90} style={{ margin: "0 auto" }} />
            <div className="head mt-2 text-3xl">lobby not found</div>
            <Link href="/" className="btn3d mt-5 w-full">go home</Link>
          </div>
        )}
        <Err err={err} />
      </Shell>
    );
  }

  const pot = lamportsToSol(lobby.stake) * lobby.n;

  return (
    <Shell>
      <TopBar id={id} pot={lobby.stake.isZero() ? null : pot} />
      {demo ? (
        <div className="mt-3 rounded-xl border-2 border-dashed border-[#ffd23f] px-3 py-2 text-center text-sm font-extrabold text-[#ffd23f]">
          PREVIEW · simulated players · no transactions are sent
        </div>
      ) : (
        <PrivacyStrip a={attestation} />
      )}

      {reveal && <RevealOverlay lobby={reveal} label={label} onDone={() => setReveal(null)} />}
      {editing && joined && lobby.phase === PHASE.LOBBY && (
        <LookSheet color={myLook.color} acc={myLook.acc} name={nameOf(lobby, myIndex)} busy={busy} onSave={saveLook} onClose={() => setEditing(false)} />
      )}

      {lobby.phase === PHASE.LOBBY && (
        <LobbyView
          lobby={lobby} id={id} myIndex={myIndex} isHost={isHost} busy={busy} label={label} free={isFree}
          onJoinWallet={joinWithWallet} onJoinFree={joinFree} onStart={start} onCancel={cancelGame} canCancel={isHost || (stuckIn(lobby, now) ?? 1) <= 0} onEdit={() => setEditing(true)}
          needsFunding={needsFunding} burner={burnerKey}
        />
      )}

      {(lobby.phase === PHASE.STARTING || lobby.phase === PHASE.ASSIGNING) && (
        <div className="mt-16 text-center">
          <Treadmill color={myLook.color} acc={myLook.acc} text="rolling the dice…" />
          <p className="mx-auto mt-3 max-w-xs text-white/70">MagicBlock VRF is secretly picking the dev inside a private rollup</p>
        </div>
      )}

      {(lobby.phase === PHASE.VOTING || lobby.phase === PHASE.RESOLVING) && (
        <Round lobby={lobby} seat={seat} myIndex={myIndex} now={now} myVote={myVote} busy={busy} label={label} onVote={vote} onPanic={panic} />
      )}

      {lobby.phase >= PHASE.ENDED && !reveal && (
        <Result lobby={lobby} myIndex={myIndex} id={id} label={label} now={now} isHost={isHost} onReclaim={reclaim}
          onRematch={() => router.push(`/lobby/${Math.floor(Math.random() * 4e9) + 1}?new=1&stake=${lamportsToSol(lobby.stake)}${lobby.stake.isZero() ? "&free=1" : ""}`)} />
      )}

      {busy && <div className="head spring fixed inset-x-0 bottom-5 z-40 mx-auto w-fit rounded-2xl border-4 border-line bg-gold px-5 py-2 text-xl text-line">{busy}</div>}
      <Err err={err} />
      {!joined && lobby.phase !== PHASE.LOBBY && <p className="mt-6 text-center text-white/60">spectating 👀</p>}
    </Shell>
  );
}

// ───────────────────────────── views ─────────────────────────────

function TopBar({ id, pot }: { id: string; pot?: number | null }) {
  return (
    <header className="flex items-center justify-between">
      <Link href="/" className="head outlined-sm text-3xl"><span className="text-gold">RUG</span> <span className="text-danger">PULL</span></Link>
      <div className="flex items-center gap-2">
        <span className="rounded-xl border-4 border-line bg-panel px-2 py-0.5 text-xs">#{id}</span>
        {pot != null && <span className="head rounded-xl border-4 border-line bg-gold px-2 text-lg text-line">◎{pot.toFixed(2)}</span>}
      </div>
    </header>
  );
}

function CreatePanel({ id, stakeSol, free, busy, onWallet, onFree, needsFunding, burner }: any) {
  return (
    <div className="mt-6 space-y-5">
      <div className="flex justify-center"><Vault size={150} label={free ? "FREE PLAY" : `◎${stakeSol} each`} /></div>
      <div className="card space-y-2">
        <Row k="lobby" v={`#${id}`} />
        <Row k="mode" v={free ? "free play · points only" : `◎${stakeSol} stake`} />
        <Row k="timers" v={`${DISCUSS_SECS}s talk · ${VOTE_SECS}s vote`} />
      </div>
      <JoinBox free={free} label={free ? "create lobby" : `stake ◎${stakeSol} & create`} busy={busy} onWallet={onWallet} onFree={onFree} needsFunding={needsFunding} burner={burner} />
    </div>
  );
}

function JoinBox({ free, label, busy, onWallet, onFree, needsFunding, burner }: any) {
  const { publicKey } = useWallet();
  const [nick, setNick] = useState("");
  if (free) {
    return (
      <div className="space-y-4">
        <input
          className="w-full rounded-2xl border-4 border-line bg-white px-4 py-3 text-xl text-line outline-none placeholder:text-line/40"
          placeholder="your nickname" maxLength={12} value={nick} onChange={(e) => setNick(e.target.value)}
        />
        <button className="btn3d mint w-full" disabled={!!busy || !nick.trim()} onClick={() => onFree(nick)}>{busy ?? label}</button>
        <p className="text-center text-xs text-white/60">no wallet needed. a throwaway session key plays for you.</p>
        {needsFunding && burner && <FundHelp burner={burner} />}
      </div>
    );
  }
  return publicKey ? (
    <button className="btn3d w-full" disabled={!!busy} onClick={onWallet}>{busy ?? label}</button>
  ) : (
    <ConnectWallet />
  );
}

function FundHelp({ burner }: { burner: PublicKey }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="card !bg-panel2 text-sm">
      <p>{IS_MAINNET ? "Send ~0.02 SOL to your session key for rent, then tap again:" : "The free-play faucet isn\u2019t switched on yet. Send ~0.02 devnet SOL to your session key, then tap again:"}</p>
      <button className="mt-2 w-full break-all rounded-xl border-4 border-line bg-navy p-2 text-left text-xs" onClick={() => { navigator.clipboard.writeText(burner.toBase58()); setCopied(true); }}>
        {burner.toBase58()} {copied ? "✓ copied" : "(tap to copy)"}
      </button>
      {!IS_MAINNET && <a className="mt-2 block text-center text-gold underline" href="https://faucet.solana.com" target="_blank" rel="noreferrer">open faucet.solana.com</a>}
    </div>
  );
}

function ConnectWallet() {
  const { wallets } = useWallet();
  const [mobileNoWallet, setMobileNoWallet] = useState(false);
  const [href, setHref] = useState({ url: "", ref: "" });
  useEffect(() => {
    setMobileNoWallet(/Android|iPhone|iPad/i.test(navigator.userAgent) && wallets.filter((w) => w.readyState === "Installed").length === 0);
    setHref({ url: window.location.href, ref: window.location.origin });
  }, [wallets]);
  return (
    <div className="space-y-4">
      <div className="flex justify-center"><WalletMultiButton>connect wallet</WalletMultiButton></div>
      {mobileNoWallet && (
        <div className="grid grid-cols-2 gap-3">
          <a className="btn3d ghost !text-base" href={`https://phantom.app/ul/browse/${encodeURIComponent(href.url)}?ref=${encodeURIComponent(href.ref)}`}>open in Phantom</a>
          <a className="btn3d ghost !text-base" href={`https://solflare.com/ul/v1/browse/${encodeURIComponent(href.url)}?ref=${encodeURIComponent(href.ref)}`}>open in Solflare</a>
        </div>
      )}
    </div>
  );
}

function LobbyView({ lobby, id, myIndex, isHost, busy, label, free, onJoinWallet, onJoinFree, onStart, onCancel, canCancel, onEdit, needsFunding, burner }: any) {
  const [copied, setCopied] = useState(false);
  const players: PublicKey[] = activePlayers(lobby);
  const url = typeof window !== "undefined" ? `${window.location.origin}/lobby/${id}` : `/lobby/${id}`;
  const copy = async () => {
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const share = () => {
    if (navigator.share) navigator.share({ title: "Rug Pull", text: "one of us is the dev. get in here:", url }).catch(() => {});
    else copy();
  };
  const joined = myIndex >= 0;
  return (
    <section className="mt-4 space-y-5">
      <h1 className="head outlined text-center text-5xl">
        waiting for <span className="text-gold">degens</span>
      </h1>
      <Stage>
        <div className="grid grid-cols-4 gap-y-3 pt-3">
          {Array.from({ length: 8 }).map((_, i) => {
            const p = players[i];
            if (!p) return <div key={i} className="flex flex-col items-center"><Silhouette size={58} /><span className="text-[10px] text-white/40">open</span></div>;
            const lk = lookOf(lobby, i);
            const mine = i === myIndex;
            return (
              <button key={i} className={`spring flex flex-col items-center ${mine ? "cursor-pointer" : "cursor-default"}`} onClick={mine ? onEdit : undefined} style={{ animationDelay: `${i * 0.05}s` }}>
                <div className="relative">
                  <Degen color={lk.color} acc={lk.acc} size={58} delay={i * 0.17} />
                  {lobby.host.equals(p) && <span className="absolute -right-2 -top-1 rounded-md border-2 border-line bg-gold px-1 text-[9px] text-line">HOST</span>}
                  {mine && <span className="absolute -left-2 -top-1 rounded-md border-2 border-line bg-white px-1 text-[9px] text-line">✏️</span>}
                </div>
                <span className={`mt-0.5 max-w-[78px] truncate text-[11px] ${mine ? "text-gold" : "text-white/80"}`}>{label(i)}</span>
              </button>
            );
          })}
        </div>
      </Stage>
      {joined && <p className="text-center text-sm text-white/70">tap your degen to change color, hat &amp; name</p>}

      <div className="card flex items-center gap-2 !p-3">
        <div className="min-w-0 flex-1 truncate rounded-xl border-4 border-line bg-navy px-3 py-2 text-sm">{url.replace(/^https?:\/\//, "")}</div>
        <button className="btn3d !px-3 !py-2 !text-base" onClick={copy}>{copied ? "✓" : "copy"}</button>
        <button className="btn3d blue !px-3 !py-2 !text-base" onClick={share}>share</button>
      </div>

      <div className="grid grid-cols-2 gap-3 text-center">
        <div className="card !p-2"><div className="text-xs uppercase text-white/60">stake</div><div className="head text-3xl text-gold">{free ? "free" : `◎${lamportsToSol(lobby.stake)}`}</div></div>
        <div className="card !p-2"><div className="text-xs uppercase text-white/60">vault</div><div className="head text-3xl text-gold">{free ? "points" : `◎${(lamportsToSol(lobby.stake) * lobby.n).toFixed(2)}`}</div></div>
      </div>

      {!joined && <JoinBox free={free} label={free ? "hop in" : `stake ◎${lamportsToSol(lobby.stake)} & join`} busy={busy} onWallet={onJoinWallet} onFree={onJoinFree} needsFunding={needsFunding} burner={burner} />}
      {joined && isHost && (
        <button className="btn3d w-full" disabled={lobby.n < 5 || !!busy} onClick={onStart}>
          {lobby.n < 5 ? `need ${5 - lobby.n} more degens` : "start game 🚀"}
        </button>
      )}
      {joined && !isHost && <p className="head text-center text-xl text-white/80">you&apos;re in! waiting for the host…</p>}
      {joined && canCancel && (
        <button className="btn3d ghost w-full !text-base" disabled={!!busy} onClick={onCancel}>
          cancel lobby{free ? "" : " & refund everyone"}
        </button>
      )}
    </section>
  );
}

function LookSheet({ color, acc, name, busy, onSave, onClose }: any) {
  const [c, setC] = useState(color);
  const [a, setA] = useState(acc);
  const [n, setN] = useState(name);
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-line/70" onClick={onClose}>
      <div className="spring mx-auto w-full max-w-[430px] rounded-t-[32px] border-4 border-line bg-panel p-5 pb-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-center"><Degen color={c} acc={a} size={110} mood="happy" /></div>
        <input className="mt-3 w-full rounded-2xl border-4 border-line bg-white px-4 py-2 text-lg text-line outline-none" placeholder="nickname" maxLength={12} value={n} onChange={(e) => setN(e.target.value)} />
        <div className="mt-4 grid grid-cols-6 gap-2">
          {PALETTE.map((p, i) => (
            <button key={p.name} aria-label={p.name} onClick={() => setC(i)} className="aspect-square rounded-full border-4 border-line transition-transform" style={{ background: p.body, transform: c === i ? "scale(1.15)" : undefined, boxShadow: c === i ? "0 0 0 3px #fff" : undefined }} />
          ))}
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {ACCESSORIES.map((name, i) => (
            <button key={name} onClick={() => setA(i)} className={`rounded-2xl border-4 border-line px-2 py-2 text-sm ${a === i ? "bg-gold text-line" : "bg-panel2"}`}>{name}</button>
          ))}
        </div>
        <button className="btn3d mt-5 w-full" disabled={!!busy} onClick={() => onSave(c, a, n)}>{busy ?? "looking good"}</button>
      </div>
    </div>
  );
}

function RoleCard({ seat }: { seat: Seat | null }) {
  const [peek, setPeek] = useState(false);
  const dev = seat?.role === ROLE.DEV;
  return (
    <button
      className={`card relative h-28 w-full select-none overflow-hidden !p-0 transition-colors ${peek ? (dev ? "!bg-danger" : "!bg-mint") : ""}`}
      onPointerDown={() => setPeek(true)} onPointerUp={() => setPeek(false)} onPointerLeave={() => setPeek(false)} onContextMenu={(e) => e.preventDefault()}
    >
      {!peek ? (
        <div className="flex h-full items-center justify-center gap-3">
          <span className="text-4xl">🫣</span>
          <span className="head text-2xl text-white/80">hold to peek your role</span>
        </div>
      ) : (
        <div className="spring flex h-full flex-col items-center justify-center text-line">
          <span className="head text-4xl">{seat ? (dev ? "YOU ARE THE DEV 😈" : "HOLDER 💎") : "…"}</span>
          <span className="text-sm">{dev ? "survive to the final 2 and rug them all" : "find the dev. diamond hands."}</span>
        </div>
      )}
    </button>
  );
}

function Round({ lobby, seat, myIndex, now, myVote, busy, label, onVote, onPanic }: any) {
  const open = lobby.voteOpen.toNumber();
  const close = lobby.voteClose.toNumber();
  const talking = now < open;
  const resolving = lobby.phase === PHASE.RESOLVING;
  const left = Math.max(0, Math.ceil((talking ? open : close) - now));
  const players: PublicKey[] = activePlayers(lobby);
  const alive = myIndex >= 0 && isAlive(lobby, myIndex);
  const canVote = alive && !talking && lobby.phase === PHASE.VOTING && !busy;
  const hint = seat && seat.hint !== NONE && seat.hintRound === lobby.round ? seat.hint : null;
  const aliveCount = players.filter((_, i) => isAlive(lobby, i)).length;
  const panicCount = players.filter((_, i) => isAlive(lobby, i) && hasPanicked(lobby, i)).length;
  const iPanicked = myIndex >= 0 && hasPanicked(lobby, myIndex);

  return (
    <section className="mt-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-sm uppercase text-white/60">round {lobby.round}</div>
          <div className="head outlined-sm text-4xl">{resolving ? "counting…" : talking ? "discuss" : <span className="text-danger">VOTE!</span>}</div>
        </div>
        {resolving ? <Degen color={5} mood="scared" size={60} /> : <CandleTimer left={left} total={talking ? lobby.discussSecs : lobby.voteSecs} danger={!talking && left <= 5} />}
      </div>

      {myIndex >= 0 && <RoleCard seat={seat} />}

      {hint !== null && (
        <div className="card spring flex items-center gap-3 !bg-gold !p-3 text-line">
          <span className="text-3xl">🔍</span>
          <div><div className="head text-xl">secret intel</div><div><b>{label(hint)}</b> is NOT the dev</div></div>
        </div>
      )}

      <Stage>
        <div className="grid grid-cols-4 gap-y-5 pt-5">
          {players.map((p, i) => {
            const lk = lookOf(lobby, i);
            const dead = !isAlive(lobby, i);
            const mine = myVote === i;
            const me = i === myIndex;
            return (
              <button key={i} disabled={!canVote || dead || me} onClick={() => onVote(i)} className={`relative flex flex-col items-center transition-transform active:scale-90 ${dead ? "opacity-35 grayscale" : ""}`}>
                {!dead && !talking && hasVoted(lobby, i) && <span className="vote-chip head whitespace-nowrap rounded-lg border-2 border-line bg-white px-1.5 text-xs text-line">✔ voted</span>}
                {!dead && talking && hasPanicked(lobby, i) && <span className="vote-chip head whitespace-nowrap rounded-lg border-2 border-line bg-danger px-1.5 text-xs">PANIC</span>}
                {mine && <span className="vote-chip head z-10 mt-[-16px] whitespace-nowrap rounded-lg border-2 border-line bg-gold px-1.5 text-xs text-line">👉 your vote</span>}
                <div className={mine ? "wiggle" : undefined}>
                  <Degen color={lk.color} acc={lk.acc} size={58} delay={i * 0.17} mood={dead ? "dead" : me && myVote !== null ? "point" : canVote && !me ? "idle" : "idle"} />
                </div>
                <span className={`max-w-[78px] truncate text-[11px] ${me ? "text-gold" : "text-white/85"}`}>{label(i)}</span>
              </button>
            );
          })}
        </div>
      </Stage>

      {talking && alive && !resolving && (
        <div className="space-y-2 pt-2">
          <button className={`btn3d red w-full !text-3xl ${!iPanicked ? "pulse-red" : ""}`} disabled={iPanicked || !!busy} onClick={onPanic}>
            {iPanicked ? "panicking…" : "PANIC SELL"}
          </button>
          <p className="text-center text-sm text-white/70">{panicCount}/{aliveCount} panicking · more than half opens the vote early</p>
        </div>
      )}
      {!talking && canVote && <p className="head text-center text-2xl text-gold">tap a degen to point at them 👉</p>}
      {!alive && myIndex >= 0 && <p className="text-center text-white/70">you got liquidated. enjoy the show 🍿</p>}
    </section>
  );
}

function RevealOverlay({ lobby, label, onDone }: { lobby: Lobby; label: (i: number) => string; onDone: () => void }) {
  const [stage, setStage] = useState<"votes" | "liq">("votes");
  useEffect(() => {
    const t1 = setTimeout(() => setStage(lobby.lastEliminated !== NONE ? "liq" : "votes"), 2600);
    const t2 = setTimeout(onDone, lobby.lastEliminated !== NONE ? 7600 : 4200);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [lobby, onDone]);
  const players = activePlayers(lobby);
  const out = lobby.lastEliminated;
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-navy/97 p-5" onClick={onDone}>
      {stage === "votes" ? (
        <>
          <h2 className="head outlined mb-6 text-5xl text-gold">votes revealed!</h2>
          <div className="grid w-full max-w-[400px] grid-cols-4 gap-y-8">
            {players.map((p, i) => {
              const v = lobby.lastVotes[i];
              const lk = lookOf(lobby, i);
              return (
                <div key={i} className="relative flex flex-col items-center">
                  {v !== NONE && (
                    <span className="vote-chip head whitespace-nowrap rounded-lg border-2 border-line bg-gold px-1.5 text-xs text-line" style={{ animationDelay: `${i * 0.12}s` }}>
                      👉 {label(v).slice(0, 8)}
                    </span>
                  )}
                  <Degen color={lk.color} acc={lk.acc} size={56} mood={v !== NONE ? "point" : "idle"} delay={i * 0.1} />
                  <span className="max-w-[78px] truncate text-[11px]">{label(i)}</span>
                </div>
              );
            })}
          </div>
          {out === NONE && <div className="head mt-10 text-3xl text-white/80">no votes. nobody gets liquidated.</div>}
        </>
      ) : (
        <Liquidation color={lookOf(lobby, out).color} acc={lookOf(lobby, out).acc} name={label(out)} wasDev={lobby.roles[out] === ROLE.DEV} />
      )}
    </div>
  );
}

function Result({ lobby, myIndex, id, label, onRematch, now, isHost, onReclaim }: any) {
  const players: PublicKey[] = activePlayers(lobby);
  const canReclaim = isHost && lobby.phase === PHASE.PAID && now >= (lobby.updatedAt?.toNumber() ?? 0) + CLOSE_GRACE_SECS;
  if (lobby.winner === WINNER.REFUND) {
    const free = lobby.stake.isZero();
    return (
      <section className="relative mt-4 space-y-5 text-center">
        <div className="head outlined spring text-6xl text-gold">CALLED OFF</div>
        <p className="text-lg">{free ? "this game was cancelled." : `game cancelled. everyone gets their ◎${lamportsToSol(lobby.stake)} back, no fee.`}</p>
        <div className="text-xs text-white/60">{lobby.phase === PHASE.PAID ? (free ? "done ✓" : "refunded ✓") : "refunding…"}</div>
        {canReclaim && <button className="btn3d ghost w-full !text-base" onClick={onReclaim}>reclaim rent</button>}
        <button className="btn3d w-full" onClick={onRematch}>new game 🔁</button>
      </section>
    );
  }
  const caught = lobby.winner === WINNER.HOLDERS;
  const devIdx = lobby.roles.findIndex((r: number) => r === ROLE.DEV);
  const pot = lamportsToSol(lobby.stake) * lobby.n;
  const free = lobby.stake.isZero();
  const winners = players.map((_, i) => i).filter((i) => (caught ? lobby.roles[i] === ROLE.HOLDER && isAlive(lobby, i) : i === devIdx));
  const share = winners.length ? (pot * 0.95) / winners.length : 0;
  const iWon = winners.includes(myIndex);
  const status = lobby.phase === PHASE.PAID ? "paid out ✓" : lobby.phase === PHASE.SETTLED ? "settling on Solana…" : "committing from the rollup…";
  const text = caught ? `we caught the dev in Rug Pull 🕵️ lobby #${id}` : `I got rugged in Rug Pull 😭 lobby #${id}`;
  const devLook = devIdx >= 0 ? lookOf(lobby, devIdx) : { color: 0, acc: 0 };

  return (
    <section className="relative mt-4 space-y-5 text-center">
      {caught && <CoinRain />}
      <div className={`head outlined spring text-6xl ${caught ? "text-mint" : "text-danger"}`}>{caught ? "DEV CAUGHT!" : "RUGGED!"}</div>

      <div className="relative mx-auto flex h-56 items-end justify-center overflow-hidden">
        <div className="absolute left-1/2 top-0 -translate-x-1/2"><Vault size={150} state={caught ? "open" : "drained"} /></div>
        {caught ? (
          <div className="relative z-10 flex gap-1">
            {winners.map((i: number) => <Degen key={i} {...lookOf(lobby, i)} size={52} mood="happy" delay={i * 0.1} />)}
          </div>
        ) : (
          <div className="absolute bottom-0 left-4 z-10"><DevRunsOff color={devLook.color} acc={devLook.acc} /></div>
        )}
      </div>
      <p className="text-lg">{caught ? "holders survive. diamond hands pay off." : `${label(devIdx)} was the dev and ran off with the bag.`}</p>

      <div className="card space-y-2 text-left">
        {players.map((p, i) => (
          <div key={i} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <Degen {...lookOf(lobby, i)} size={30} bob={false} mood={isAlive(lobby, i) ? "idle" : "dead"} />
              <span className="truncate">{label(i)}</span>
              <span className="text-xs text-white/60">{lobby.roles[i] === ROLE.DEV ? "😈 dev" : "💎 holder"}</span>
            </span>
            <span className={winners.includes(i) ? "head text-lg text-mint" : "text-white/40"}>
              {winners.includes(i) ? (free ? "+100 pts" : `+◎${share.toFixed(3)}`) : "—"}
            </span>
          </div>
        ))}
        <div className="pt-1 text-xs text-white/60">{status}{!free && " · 5% protocol fee"}</div>
      </div>
      {myIndex >= 0 && <div className="head outlined-sm text-4xl">{iWon ? "you won 🎉" : "ngmi 💀"}</div>}

      <div className="grid grid-cols-2 gap-4">
        <a className="btn3d ghost !text-lg" target="_blank" rel="noreferrer" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`}>share on X</a>
        <a className="btn3d ghost !text-lg" target="_blank" rel="noreferrer" href={`https://explorer.solana.com/address/${PROGRAM_ID.toBase58()}${EXPLORER_CLUSTER}`}>explorer</a>
      </div>
      {canReclaim && <button className="btn3d ghost w-full !text-base" onClick={onReclaim}>reclaim rent</button>}
      <button className="btn3d w-full" onClick={onRematch}>rematch 🔁</button>
    </section>
  );
}

// ───────────────────────────── bits ─────────────────────────────

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto min-h-dvh max-w-[430px] px-4 pb-20 pt-4">{children}</main>;
}
function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><span className="text-white/60">{k}</span><span>{v}</span></div>;
}
function Err({ err }: { err: string | null }) {
  return err ? <p className="card mt-4 break-words !border-danger !bg-danger/20 text-sm">{err}</p> : null;
}

/** Live TEE attestation of the ER endpoint. Never shows "verified" unless the SDK check passed. */
function PrivacyStrip({ a }: { a: Attestation | null }) {
  if (!a) return null;
  const tone = a.state === "verified" ? "#8bea3c" : a.state === "failed" ? "#ff3b5c" : "#cfe9ff";
  const text =
    a.state === "verified"
      ? "🔒 secrets run inside a hardware-sealed rollup · Intel TDX attestation checked just now"
      : a.state === "failed"
        ? `⚠️ couldn't verify the private rollup's hardware attestation (${a.error}). Roles are still access-controlled by MagicBlock, but this browser didn't confirm the TEE.`
        : "checking the private rollup's hardware attestation…";
  return (
    <div className="mt-3 rounded-xl px-3 py-2 text-center text-xs font-bold" style={{ color: tone, background: "#12163a" }}>
      {text}
    </div>
  );
}
