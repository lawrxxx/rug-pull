// Free play helper: tops up a player's local session key with a little devnet
// SOL so they can join without a wallet. Needs FAUCET_SECRET_KEY (a funded
// devnet keypair, JSON array or base58) set as a server-only env var on Vercel.
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { NextResponse } from "next/server";

const AMOUNT = 0.02 * LAMPORTS_PER_SOL;
const recent = new Map<string, number>();

function loadKey(): Keypair | null {
  const raw = process.env.FAUCET_SECRET_KEY;
  if (!raw) return null;
  try {
    if (raw.trim().startsWith("[")) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
    const bs58 = require("bs58");
    return Keypair.fromSecretKey((bs58.default ?? bs58).decode(raw.trim()));
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  // Never hand out real SOL.
  if (process.env.NEXT_PUBLIC_CLUSTER === "mainnet-beta") return NextResponse.json({ error: "faucet disabled on mainnet" }, { status: 404 });
  const key = loadKey();
  if (!key) return NextResponse.json({ error: "faucet not configured" }, { status: 501 });
  let to: PublicKey;
  try {
    to = new PublicKey((await req.json()).address);
  } catch {
    return NextResponse.json({ error: "bad address" }, { status: 400 });
  }
  const last = recent.get(to.toBase58()) ?? 0;
  if (Date.now() - last < 10 * 60_000) return NextResponse.json({ ok: true, skipped: "recently funded" });
  const conn = new Connection(process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com", "confirmed");
  if ((await conn.getBalance(to)) >= AMOUNT / 2) return NextResponse.json({ ok: true, skipped: "has funds" });
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: to, lamports: AMOUNT }));
  const sig = await sendAndConfirmTransaction(conn, tx, [key]);
  recent.set(to.toBase58(), Date.now());
  return NextResponse.json({ ok: true, sig });
}
