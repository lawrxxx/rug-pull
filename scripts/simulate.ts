/**
 * Full Rug Pull game on devnet with 5 bot wallets.
 *
 *   cd app && npm run simulate
 *
 * Env:
 *   FUNDER_KEYPAIR  path to a funded devnet keypair (default ~/.config/solana/id.json)
 *   STAKE_SOL       stake per player (default 0.01; 0 = free mode)
 *   NEXT_PUBLIC_*   same endpoints as the app (see app/.env.example)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BN, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction,
  RugClient, PHASE, ROLE, WINNER, NONE, isAlive, activePlayers, shortKey,
  RPC_URL, ER_URL, ER_WS_URL, ER_VALIDATOR, PROGRAM_ID, type Lobby,
} from "../app/lib/node";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const N = 5;
const STAKE = Math.round(Number(process.env.STAKE_SOL ?? "0.01") * LAMPORTS_PER_SOL);
const DISCUSS = 5;
const VOTE = 10;
const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

const funderPath = process.env.FUNDER_KEYPAIR ?? path.join(os.homedir(), ".config/solana/id.json");
const funder = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(funderPath, "utf8"))));

type Bot = { name: string; wallet: Keypair; client: RugClient };
const cfg = { rpcUrl: RPC_URL, erUrl: ER_URL, erWsUrl: ER_WS_URL, erValidator: ER_VALIDATOR, programId: PROGRAM_ID };
const signerOf = (kp: Keypair) => ({
  publicKey: kp.publicKey,
  signAllTransactions: async <T extends Transaction>(txs: T[]) => {
    txs.forEach((t) => t.partialSign(kp));
    return txs;
  },
});

async function waitFor(bot: Bot, id: BN, pred: (l: Lobby, onEr: boolean) => boolean, label: string, timeoutMs = 120_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const r = await bot.client.fetchLobby(id).catch(() => null);
    if (r && pred(r.lobby, r.onEr)) return r.lobby;
    await sleep(1500);
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function main() {
  const bots: Bot[] = Array.from({ length: N }, (_, i) => ({
    name: `bot${i}`,
    wallet: Keypair.generate(),
    client: new RugClient(cfg, Keypair.generate()),
  }));
  const conn = bots[0].client.base;
  console.log(`program ${PROGRAM_ID.toBase58()} | ER ${ER_URL} | stake ${STAKE / LAMPORTS_PER_SOL} SOL`);

  // fund bots: stake + rent/fees + burner top-up
  const each = STAKE + 0.06 * LAMPORTS_PER_SOL;
  const fund = new Transaction();
  bots.forEach((b) => fund.add(SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: b.wallet.publicKey, lamports: each })));
  console.log("funding bots:", explorer(await sendAndConfirmTransaction(conn, fund, [funder])));

  const id = new BN(Math.floor(Math.random() * 4e9) + 1);
  console.log(`\nlobby #${id.toString()}`);
  for (const b of bots) {
    const tx = await b.client.joinTx(b.wallet.publicKey, id, new BN(STAKE), DISCUSS, VOTE);
    const [sig] = await b.client.sendSigned([tx], signerOf(b.wallet));
    console.log(`  ${b.name} joined ${shortKey(b.wallet.publicKey)}  ${explorer(sig)}`);
  }

  const host = bots[0];
  let lobby = (await host.client.fetchLobby(id))!.lobby;
  const startSigs = await host.client.sendSigned(await host.client.startTxs(host.wallet.publicKey, lobby), signerOf(host.wallet));
  console.log("started + delegated to the private ER:", startSigs.map(explorer).join(" "));

  await host.client.waitDelegated(lobby);
  await host.client.initPermissions(lobby);
  console.log("permissions set (lobby public, seats private)");
  console.log("begin -> VRF:", await host.client.begin(lobby));
  lobby = await waitFor(host, id, (l) => l.phase === PHASE.VOTING, "roles");

  // privacy check: bot1 must not be able to read bot0's seat
  const peek = await bots[1].client.fetchSeat(id, bots[0].wallet.publicKey);
  console.log(`privacy: bot1 reading bot0's seat -> ${peek && peek.role !== ROLE.UNKNOWN ? "LEAKED!" : "hidden ✓"}`);

  const seats = await Promise.all(bots.map((b) => b.client.fetchSeat(id, b.wallet.publicKey)));
  const dev = seats.findIndex((s) => s?.role === ROLE.DEV);
  console.log(`VRF picked the dev: ${bots[dev]?.name} (each bot only sees its own seat)`);

  while (lobby.phase === PHASE.VOTING) {
    console.log(`\nround ${lobby.round}`);
    for (let i = 0; i < N; i++) {
      const s = await bots[i].client.fetchSeat(id, bots[i].wallet.publicKey);
      if (s && s.hint !== NONE && s.hintRound === lobby.round) console.log(`  ${bots[i].name} hint: bot${s.hint} is NOT the dev${s.role === ROLE.DEV ? " (fake)" : ""}`);
    }
    const waitMs = (lobby.voteOpen.toNumber() - Date.now() / 1000 + 2) * 1000;
    if (waitMs > 0) await sleep(waitMs);
    const alive = activePlayers(lobby).map((_, i) => i).filter((i) => isAlive(lobby, i));
    // holders vote a random alive suspect; the dev votes a random holder
    for (const i of alive) {
      const choices = alive.filter((j) => j !== i);
      const target = choices[Math.floor(Math.random() * choices.length)];
      try {
        await bots[i].client.vote(lobby, bots[i].wallet.publicKey, target);
        console.log(`  ${bots[i].name} sealed a vote`);
      } catch (e: any) {
        console.log(`  ${bots[i].name} vote failed: ${String(e.message).split("\n")[0]}`);
      }
    }
    const r = lobby.round;
    lobby = await waitFor(host, id, (l) => l.round !== r || l.phase >= PHASE.ENDED, "round resolution", 60_000).catch(async () => {
      console.log("  forcing resolve after deadline");
      await host.client.resolve(lobby);
      return waitFor(host, id, (l) => l.round !== r || l.phase >= PHASE.ENDED, "round resolution");
    });
    const votes = activePlayers(lobby).map((_, i) => (lobby.lastVotes[i] === NONE ? null : `bot${i}->bot${lobby.lastVotes[i]}`)).filter(Boolean);
    console.log(`  revealed: ${votes.join(", ")}`);
    if (lobby.lastEliminated !== NONE)
      console.log(`  eliminated bot${lobby.lastEliminated} (${lobby.roles[lobby.lastEliminated] === ROLE.DEV ? "THE DEV" : "holder"})`);
  }

  console.log(`\n${lobby.winner === WINNER.HOLDERS ? "DEV CAUGHT: holders win" : "RUGGED: the dev wins"}`);
  console.log("settle (commit + undelegate):", await host.client.settle(lobby));
  lobby = await waitFor(host, id, (l, onEr) => !onEr && l.phase === PHASE.SETTLED, "settlement on Solana", 180_000);
  const before = await Promise.all(bots.map((b) => conn.getBalance(b.wallet.publicKey)));
  console.log("payout:", explorer(await host.client.payout(lobby)));
  const after = await Promise.all(bots.map((b) => conn.getBalance(b.wallet.publicKey)));
  bots.forEach((b, i) => console.log(`  ${b.name} ${lobby.roles[i] === ROLE.DEV ? "dev   " : "holder"} ${((after[i] - before[i]) / LAMPORTS_PER_SOL).toFixed(4)} SOL`));

  // sweep leftovers back to the funder
  for (const b of bots) {
    const bal = await conn.getBalance(b.wallet.publicKey);
    if (bal > 10_000) {
      const t = new Transaction().add(SystemProgram.transfer({ fromPubkey: b.wallet.publicKey, toPubkey: funder.publicKey, lamports: bal - 5_000 }));
      await sendAndConfirmTransaction(conn, t, [b.wallet]).catch(() => {});
    }
  }
  console.log("\ndone ✓");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
