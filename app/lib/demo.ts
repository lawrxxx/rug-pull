import { BN } from "@coral-xyz/anchor";
import { Keypair, PublicKey } from "@solana/web3.js";
import { encodeName, Lobby, NONE, PHASE } from "./rugpull";

/** Mock lobby for `?demo=lobby|vote` previews (no chain calls). */
export function demoLobby(kind: string, me: PublicKey): Lobby {
  const names = ["you", "satoshi", "wenmoon", "ngmi", "fren", "anon", "gm"];
  const n = kind === "lobby" ? 5 : 7;
  const players = Array.from({ length: 8 }, (_, i) => (i === 0 ? me : i < n ? Keypair.generate().publicKey : PublicKey.default));
  const now = Math.floor(Date.now() / 1000);
  return {
    lobbyId: new BN(0), host: me, stake: new BN(kind === "lobby" ? 0 : 50_000_000), discussSecs: 60, voteSecs: 15,
    players, n, alive: kind === "lobby" ? 255 : 0b1111011, voted: kind === "lobby" ? 0 : 0b0101010, round: 2,
    phase: kind === "lobby" ? PHASE.LOBBY : PHASE.VOTING,
    voteOpen: new BN(now - 4), voteClose: new BN(now + 11),
    lastVotes: Array(8).fill(NONE), lastEliminated: NONE, roles: Array(8).fill(0), winner: 0,
    looks: [0x13, 0x22, 0x04, 0x45, 0x07, 0x09, 0x1b, 0], names: Array.from({ length: 8 }, (_, i) => Array.from(encodeName(names[i] ?? ""))),
    panic: 0,
    createdAt: new BN(0),
    updatedAt: new BN(0),
  };
}
