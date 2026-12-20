import { PublicKey } from "@solana/web3.js";
import idl from "./idl/rug_pull.json";

// Every value can be overridden with env vars (see .env.example).
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
/** Private Ephemeral Rollup (TEE) endpoint. */
export const ER_URL = process.env.NEXT_PUBLIC_ER_URL || "https://devnet-tee.magicblock.app";
export const ER_WS_URL = process.env.NEXT_PUBLIC_ER_WS_URL || ER_URL.replace(/^http/, "ws");
/** Identity of the ER validator the game is delegated to (devnet TEE). */
export const ER_VALIDATOR = new PublicKey(
  process.env.NEXT_PUBLIC_ER_VALIDATOR || "MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo",
);
export const PROGRAM_ID = new PublicKey(process.env.NEXT_PUBLIC_PROGRAM_ID || idl.address);
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://rug-pull-three.vercel.app";
export const CLUSTER = "devnet";

export const DISCUSS_SECS = 60;
export const VOTE_SECS = 15;
export const STAKE_PRESETS_SOL = [0.05, 0.1, 0.25];
