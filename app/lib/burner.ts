"use client";
import { Keypair } from "@solana/web3.js";

const KEY = "rugpull-burner-v1";

/** Local session keypair. Signs ER votes + TEE auth so the wallet never pops up mid-game. */
export function loadBurner(): Keypair {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
    } catch {}
  }
  const kp = Keypair.generate();
  localStorage.setItem(KEY, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}
