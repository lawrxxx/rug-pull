// Framework-agnostic client for the rug_pull program. Used by the Next.js app
// and by scripts/simulate.ts.
//
// Two keys per player:
//   - wallet: signs base-layer txs that move the player's SOL (join, start)
//   - burner: a local keypair registered on the player's seat at join. It
//     signs every ER tx (votes etc.) and the TEE auth challenge, so there are
//     no wallet popups during the game. It's our "session key".
import { AnchorProvider, BN, BorshAccountsCoder, Program } from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  getAuthToken,
  permissionPdaFromAccount,
  waitUntilPermissionActive,
} from "@magicblock-labs/ephemeral-rollups-sdk";
import nacl from "tweetnacl";
import rawIdl from "./idl/rug_pull.json";
import type { RugPull } from "./idl/rug_pull";

export const PHASE = {
  LOBBY: 0,
  STARTING: 1,
  ASSIGNING: 2,
  VOTING: 3,
  RESOLVING: 4,
  ENDED: 5,
  SETTLED: 6,
  PAID: 7,
} as const;
export const ROLE = { UNKNOWN: 0, HOLDER: 1, DEV: 2 } as const;
export const WINNER = { NONE: 0, HOLDERS: 1, DEV: 2, REFUND: 3 } as const;
// mirror the program's timeouts (seconds)
export const LOBBY_TIMEOUT_SECS = 30 * 60;
export const STUCK_SECS = 10 * 60;
export const CLOSE_GRACE_SECS = 10 * 60;
export const NONE = 255;

export const VRF_PROGRAM_ID = new PublicKey("Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz");
export const DEFAULT_EPHEMERAL_QUEUE = new PublicKey("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc");
export const SLOT_HASHES = new PublicKey("SysvarS1otHashes111111111111111111111111111");
export const PERMISSION_PROGRAM_ID = new PublicKey("ACLseoPoyC3cBqoUtkbjZ4aDrkurZW86v19pXz2XQnp1");
export const EPHEMERAL_VAULT_ID = new PublicKey("MagicVau1t999999999999999999999999999999999");
export const MAGIC_PROGRAM_ID = new PublicKey("Magic11111111111111111111111111111111111111");
export const MAGIC_CONTEXT_ID = new PublicKey("MagicContext1111111111111111111111111111111");

export interface Lobby {
  lobbyId: BN;
  host: PublicKey;
  stake: BN;
  discussSecs: number;
  voteSecs: number;
  players: PublicKey[];
  n: number;
  alive: number;
  voted: number;
  round: number;
  phase: number;
  voteOpen: BN;
  voteClose: BN;
  lastVotes: number[];
  lastEliminated: number;
  roles: number[];
  winner: number;
  looks: number[];
  names: number[][];
  panic: number;
  createdAt: BN;
  updatedAt: BN;
}

export interface Seat {
  lobbyId: BN;
  player: PublicKey;
  burner: PublicKey;
  index: number;
  role: number;
  vote: number;
  hint: number;
  hintRound: number;
}

export const isAlive = (l: Lobby, i: number) => (l.alive & (1 << i)) !== 0;
export const hasVoted = (l: Lobby, i: number) => (l.voted & (1 << i)) !== 0;
export const activePlayers = (l: Lobby) => l.players.slice(0, l.n);
export const hasPanicked = (l: Lobby, i: number) => ((l.panic ?? 0) & (1 << i)) !== 0;
export const lookOf = (l: Lobby, i: number) => ({ color: (l.looks?.[i] ?? i) & 15, acc: (l.looks?.[i] ?? 0) >> 4 });
export const nameOf = (l: Lobby, i: number) => {
  const b = Uint8Array.from(l.names?.[i] ?? []);
  const end = b.indexOf(0);
  return new TextDecoder().decode(end < 0 ? b : b.slice(0, end)).trim();
};
export const encodeName = (name: string) => {
  const bytes = new TextEncoder().encode(name.trim());
  let n = Math.min(12, bytes.length);
  // don't cut a multi-byte character in half
  while (n > 0 && n < bytes.length && (bytes[n] & 0xc0) === 0x80) n--;
  const out = new Array(12).fill(0);
  bytes.slice(0, n).forEach((v, i) => (out[i] = v));
  return out;
};

/** Signs base-layer transactions with the player's wallet. */
export type WalletSigner = {
  publicKey: PublicKey;
  signAllTransactions: <T extends Transaction>(txs: T[]) => Promise<T[]>;
};

export interface ClientConfig {
  rpcUrl: string;
  erUrl: string;
  erWsUrl?: string;
  erValidator: PublicKey;
  programId?: PublicKey;
  /** optional cache for TEE auth tokens (e.g. window.localStorage) */
  storage?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const coder = new BorshAccountsCoder(rawIdl as any);
const camel = (o: any): any =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));

export class RugClient {
  readonly base: Connection;
  readonly program: Program<RugPull>;
  readonly programId: PublicKey;
  private er: Connection | null = null;
  private erExpiry = 0;

  constructor(readonly cfg: ClientConfig, readonly burner: Keypair) {
    this.base = new Connection(cfg.rpcUrl, "confirmed");
    const idl = { ...(rawIdl as any), address: (cfg.programId ?? new PublicKey(rawIdl.address)).toBase58() };
    const provider = new AnchorProvider(this.base, burnerWallet(burner), { commitment: "confirmed" });
    this.program = new Program<RugPull>(idl, provider);
    this.programId = this.program.programId;
  }

  // ───────── PDAs ─────────
  lobbyPda(id: BN) {
    return PublicKey.findProgramAddressSync([Buffer.from("lobby"), id.toArrayLike(Buffer, "le", 8)], this.programId)[0];
  }
  seatPda(id: BN, player: PublicKey) {
    return PublicKey.findProgramAddressSync(
      [Buffer.from("seat"), id.toArrayLike(Buffer, "le", 8), player.toBuffer()],
      this.programId,
    )[0];
  }
  vaultPda(id: BN) {
    return PublicKey.findProgramAddressSync([Buffer.from("vault"), id.toArrayLike(Buffer, "le", 8)], this.programId)[0];
  }
  identityPda() {
    return PublicKey.findProgramAddressSync([Buffer.from("identity")], this.programId)[0];
  }
  seatMetas(l: Lobby) {
    return activePlayers(l).map((p) => ({ pubkey: this.seatPda(l.lobbyId, p), isSigner: false, isWritable: true }));
  }

  // ───────── TEE connection, authenticated as the burner ─────────
  async erConn(): Promise<Connection> {
    if (this.er && Date.now() < this.erExpiry - 60_000) return this.er;
    const key = `rugpull-tee-${this.cfg.erUrl}-${this.burner.publicKey.toBase58()}`;
    let auth: { token: string; expiresAt: number } | null = null;
    try {
      const c = this.cfg.storage?.getItem(key);
      if (c) auth = JSON.parse(c);
    } catch {}
    const expMs = (a: { expiresAt: number }) => (a.expiresAt > 1e12 ? a.expiresAt : a.expiresAt * 1000);
    if (!auth || expMs(auth) - Date.now() < 60_000) {
      auth = await getAuthToken(this.cfg.erUrl, this.burner.publicKey, async (m) =>
        nacl.sign.detached(m, this.burner.secretKey),
      );
      this.cfg.storage?.setItem(key, JSON.stringify(auth));
    }
    const http = this.cfg.erUrl.replace(/\/$/, "");
    const ws = (this.cfg.erWsUrl ?? http.replace(/^http/, "ws")).replace(/\/$/, "");
    this.er = new Connection(`${http}?token=${auth.token}`, {
      wsEndpoint: `${ws}?token=${auth.token}`,
      commitment: "confirmed",
    });
    this.erExpiry = expMs(auth);
    return this.er;
  }

  // ───────── reads ─────────
  decodeLobby(data: Buffer): Lobby {
    return camel(coder.decode("Lobby", data)) as Lobby;
  }

  /** Reads the lobby from the ER while delegated, else from Solana. */
  async fetchLobby(id: BN): Promise<{ lobby: Lobby; onEr: boolean } | null> {
    const pda = this.lobbyPda(id);
    const baseInfo = await this.base.getAccountInfo(pda);
    if (!baseInfo) return null;
    if (baseInfo.owner.equals(this.programId)) {
      return { lobby: this.decodeLobby(baseInfo.data), onEr: false };
    }
    // delegated: owner is the delegation program; live state is on the ER
    try {
      const er = await this.erConn();
      const info = await er.getAccountInfo(pda);
      if (info) return { lobby: this.decodeLobby(info.data), onEr: true };
    } catch {}
    return { lobby: this.decodeLobby(baseInfo.data), onEr: true };
  }

  /** My private seat (role/hint). Only readable by my wallet or burner. */
  async fetchSeat(id: BN, player: PublicKey): Promise<Seat | null> {
    const pda = this.seatPda(id, player);
    const conns = [await this.erConn().catch(() => null), this.base].filter(Boolean) as Connection[];
    for (const c of conns) {
      const info = await c.getAccountInfo(pda).catch(() => null);
      if (info && info.data.length > 8) {
        try {
          return camel(coder.decode("Seat", info.data)) as Seat;
        } catch {}
      }
    }
    return null;
  }

  // ───────── base layer (wallet) ─────────
  async joinTx(wallet: PublicKey, id: BN, stakeLamports: BN, discussSecs: number, voteSecs: number) {
    const ix = await this.program.methods
      .join(id, stakeLamports, discussSecs, voteSecs, this.burner.publicKey)
      .accountsPartial({
        lobby: this.lobbyPda(id),
        seat: this.seatPda(id, wallet),
        vault: this.vaultPda(id),
        burner: this.burner.publicKey,
        player: wallet,
      })
      .instruction();
    return this.tx(this.base, wallet, [ix]);
  }

  /** Free play: the burner itself is the player (no wallet). Needs a little SOL for rent. */
  async joinAsBurner(id: BN, discussSecs: number, voteSecs: number) {
    const tx = await this.joinTx(this.burner.publicKey, id, new BN(0), discussSecs, voteSecs);
    tx.sign(this.burner);
    const sig = await this.base.sendRawTransaction(tx.serialize());
    await this.base.confirmTransaction(sig, "confirmed");
    return sig;
  }

  /** Cosmetic: color + accessory + nickname (base layer, burner signs). */
  async setLook(l: Lobby, me: PublicKey, look: number, name: string) {
    const ix = await this.program.methods
      .setLook(look, encodeName(name))
      .accountsPartial({ lobby: this.lobbyPda(l.lobbyId), seat: this.seatPda(l.lobbyId, me), signer: this.burner.publicKey })
      .instruction();
    return this.sendBurner(this.base, [ix]);
  }

  /** PANIC SELL: vote to end the discussion early (ER, burner signs). */
  async panic(l: Lobby, me: PublicKey) {
    const ix = await this.program.methods
      .panic()
      .accountsPartial({ lobby: this.lobbyPda(l.lobbyId), seat: this.seatPda(l.lobbyId, me), signer: this.burner.publicKey })
      .instruction();
    return this.sendBurner(await this.erConn(), [ix]);
  }

  /** Host: start + delegate the lobby, then delegate every seat (batched). */
  async startTxs(host: PublicKey, l: Lobby): Promise<Transaction[]> {
    const start = await this.program.methods
      .start()
      .accountsPartial({ lobby: this.lobbyPda(l.lobbyId), host })
      .instruction();
    const dl = await this.delegateIx(host, l.lobbyId, this.lobbyPda(l.lobbyId), { lobby: { lobbyId: l.lobbyId } });
    const txs = [await this.tx(this.base, host, [start, dl])];
    const seats = activePlayers(l);
    for (let i = 0; i < seats.length; i += 2) {
      const ixs = [];
      for (const p of seats.slice(i, i + 2)) {
        ixs.push(await this.delegateIx(host, l.lobbyId, this.seatPda(l.lobbyId, p), { seat: { lobbyId: l.lobbyId, player: p } }));
      }
      txs.push(await this.tx(this.base, host, ixs));
    }
    return txs;
  }

  /** The program only accepts its lobby's players as payer and the TEE validator. */
  private delegateIx(payer: PublicKey, lobbyId: BN, pda: PublicKey, accountType: any) {
    return this.program.methods
      .delegatePda(accountType)
      .accountsPartial({ payer, pda, lobby: this.lobbyPda(lobbyId), validator: this.cfg.erValidator })
      .instruction();
  }

  async sendSigned(txs: Transaction[], wallet: WalletSigner) {
    const signed = await wallet.signAllTransactions(txs);
    const sigs: string[] = [];
    for (const t of signed) {
      const sig = await this.base.sendRawTransaction(t.serialize(), { skipPreflight: false });
      await this.base.confirmTransaction(sig, "confirmed");
      sigs.push(sig);
    }
    return sigs;
  }

  /** Burner pays the base fee, so payout needs no wallet popup. */
  async payout(l: Lobby) {
    const ix = await this.program.methods
      .payout()
      .accountsPartial({
        lobby: this.lobbyPda(l.lobbyId),
        vault: this.vaultPda(l.lobbyId),
        payer: this.burner.publicKey,
      })
      .remainingAccounts(activePlayers(l).map((p) => ({ pubkey: p, isSigner: false, isWritable: true })))
      .instruction();
    return this.sendBurner(this.base, [ix]);
  }

  /** Host any time while open, anyone after LOBBY_TIMEOUT_SECS. Then `payout` refunds. */
  async cancel(l: Lobby) {
    const ix = await this.program.methods
      .cancel()
      .accountsPartial({ lobby: this.lobbyPda(l.lobbyId), hostSeat: this.seatPda(l.lobbyId, l.host), signer: this.burner.publicKey })
      .instruction();
    return this.sendBurner(this.base, [ix]);
  }

  /** Reclaim lobby + seat rent after a paid game (lobby → host, seats → players). */
  async closeGame(l: Lobby) {
    const metas = activePlayers(l).flatMap((p) => [
      { pubkey: this.seatPda(l.lobbyId, p), isSigner: false, isWritable: true },
      { pubkey: p, isSigner: false, isWritable: true },
    ]);
    const ix = await this.program.methods
      .closeGame()
      .accountsPartial({ lobby: this.lobbyPda(l.lobbyId), host: l.host, signer: this.burner.publicKey })
      .remainingAccounts(metas)
      .instruction();
    return this.sendBurner(this.base, [ix]);
  }

  // ───────── ephemeral rollup (burner) ─────────
  /** End a stalled game on the ER with a refund (anyone, after STUCK_SECS). */
  async abort(l: Lobby) {
    const ix = await this.program.methods
      .abort()
      .accountsPartial({ lobby: this.lobbyPda(l.lobbyId), signer: this.burner.publicKey })
      .instruction();
    return this.sendBurner(await this.erConn(), [ix]);
  }

  /** Wait until every delegated account is visible on the ER. */
  async waitDelegated(l: Lobby, timeoutMs = 60_000) {
    const er = await this.erConn();
    const pdas = [this.lobbyPda(l.lobbyId), ...activePlayers(l).map((p) => this.seatPda(l.lobbyId, p))];
    const end = Date.now() + timeoutMs;
    for (const pda of pdas) {
      while (Date.now() < end) {
        const info = await er.getAccountInfo(pda).catch(() => null);
        if (info) break;
        await sleep(700);
      }
    }
  }

  /** Lobby: public. Each seat: private to its player + burner. Idempotent. */
  async initPermissions(l: Lobby) {
    const er = await this.erConn();
    const targets: [PublicKey, any][] = [
      [this.lobbyPda(l.lobbyId), { lobby: { lobbyId: l.lobbyId } }],
      ...activePlayers(l).map((p) => [this.seatPda(l.lobbyId, p), { seat: { lobbyId: l.lobbyId, player: p } }] as [PublicKey, any]),
    ];
    const ixs: TransactionInstruction[] = [];
    for (const [acct, accountType] of targets) {
      const permission = permissionPdaFromAccount(acct);
      if (await er.getAccountInfo(permission).catch(() => null)) continue;
      ixs.push(
        await this.program.methods
          .initPermission(accountType)
          .accountsPartial({
            permissionedAccount: acct,
            permission,
            payer: this.burner.publicKey,
            permissionProgram: PERMISSION_PROGRAM_ID,
            ephemeralVault: EPHEMERAL_VAULT_ID,
            magicProgram: MAGIC_PROGRAM_ID,
          })
          .instruction(),
      );
    }
    for (let i = 0; i < ixs.length; i += 3) await this.sendBurner(er, ixs.slice(i, i + 3));
    for (const [acct] of targets) await waitUntilPermissionActive(this.cfg.erUrl, acct, 20_000).catch(() => false);
  }

  private vrfAccounts(l: Lobby) {
    return {
      payer: this.burner.publicKey,
      lobby: this.lobbyPda(l.lobbyId),
      oracleQueue: DEFAULT_EPHEMERAL_QUEUE,
      programIdentity: this.identityPda(),
      vrfProgram: VRF_PROGRAM_ID,
      slotHashes: SLOT_HASHES,
      systemProgram: SystemProgram.programId,
    };
  }

  async begin(l: Lobby) {
    const ix = await this.program.methods
      .begin(Math.floor(Math.random() * 256))
      .accountsPartial(this.vrfAccounts(l))
      // seats, then each seat's permission: roles are only dealt into private seats
      .remainingAccounts([
        ...this.seatMetas(l),
        ...activePlayers(l).map((p) => ({
          pubkey: permissionPdaFromAccount(this.seatPda(l.lobbyId, p)),
          isSigner: false,
          isWritable: false,
        })),
      ])
      .instruction();
    return this.sendBurner(await this.erConn(), [ix]);
  }

  async vote(l: Lobby, me: PublicKey, target: number) {
    const ix = await this.program.methods
      .vote(target)
      .accountsPartial({
        vrf: this.vrfAccounts(l),
        signer: this.burner.publicKey,
        seat: this.seatPda(l.lobbyId, me),
      } as any)
      .remainingAccounts(this.seatMetas(l))
      .instruction();
    return this.sendBurner(await this.erConn(), [ix]);
  }

  async resolve(l: Lobby) {
    const ix = await this.program.methods
      .resolve(Math.floor(Math.random() * 256))
      .accountsPartial(this.vrfAccounts(l))
      .remainingAccounts(this.seatMetas(l))
      .instruction();
    return this.sendBurner(await this.erConn(), [ix]);
  }

  async settle(l: Lobby) {
    const ix = await this.program.methods
      .settle()
      .accountsPartial({
        payer: this.burner.publicKey,
        lobby: this.lobbyPda(l.lobbyId),
        magicProgram: MAGIC_PROGRAM_ID,
        magicContext: MAGIC_CONTEXT_ID,
      })
      .remainingAccounts(this.seatMetas(l))
      .instruction();
    return this.sendBurner(await this.erConn(), [ix]);
  }

  // ───────── tx helpers ─────────
  private async tx(conn: Connection, feePayer: PublicKey, ixs: TransactionInstruction[]) {
    const t = new Transaction().add(...ixs);
    t.feePayer = feePayer;
    t.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
    return t;
  }

  async sendBurner(conn: Connection, ixs: TransactionInstruction[]) {
    const t = await this.tx(conn, this.burner.publicKey, ixs);
    t.sign(this.burner);
    const sig = await conn.sendRawTransaction(t.serialize(), { skipPreflight: true });
    const res = await conn.confirmTransaction(sig, "confirmed");
    if (res.value.err) {
      const logs = (await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0 }).catch(() => null))?.meta?.logMessages;
      throw new Error(`tx ${sig} failed: ${JSON.stringify(res.value.err)}\n${(logs ?? []).join("\n")}`);
    }
    return sig;
  }
}

function burnerWallet(kp: Keypair) {
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction>(t: T) => {
      t.partialSign(kp);
      return t;
    },
    signAllTransactions: async <T extends Transaction>(ts: T[]) => {
      ts.forEach((t) => t.partialSign(kp));
      return ts;
    },
  } as any;
}

export const shortKey = (k: PublicKey | string) => {
  const s = typeof k === "string" ? k : k.toBase58();
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
};
/** Seconds until `abort`/`cancel` may be called on a stalled game, or null if not applicable. */
export function stuckIn(l: Lobby, now: number): number | null {
  const t = (b: BN | undefined) => (b ? b.toNumber() : 0);
  switch (l.phase) {
    case PHASE.LOBBY:
    case PHASE.STARTING:
      return t(l.updatedAt) + LOBBY_TIMEOUT_SECS - now;
    case PHASE.ASSIGNING:
    case PHASE.RESOLVING:
      return t(l.updatedAt) + STUCK_SECS - now;
    case PHASE.VOTING:
      return t(l.voteClose) + STUCK_SECS - now;
    default:
      return null;
  }
}

export const lamportsToSol = (l: BN | number) => Number(l.toString()) / 1e9;
