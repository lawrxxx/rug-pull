# RUG PULL

> one of your friends is the dev. find them before they rug you.

**Rug Pull is a multiplayer social deduction game where hidden information, verifiable randomness and real on-chain stakes collide.** MagicBlock keeps roles, hints and sealed votes private inside a TEE-backed Ephemeral Rollup. Solana holds the stakes and settles the payout.

Among Us for crypto friends: a social deduction game on Solana, running inside a **MagicBlock Private Ephemeral Rollup** with **MagicBlock VRF**. Built for the MagicBlock Solana Blitz v11 hackathon.

- 5–8 players join a lobby and each stake the same amount of devnet SOL into a shared treasury.
- VRF secretly makes one player the **dev**. Everyone else is a **holder**.
- Each round: 60s of discussion on your own call or group chat, then a 15s sealed vote. All votes flip at once, the most-voted player is out and their role is shown. VRF breaks ties.
- Each round VRF picks one alive holder and privately tells them "player X is NOT the dev". The dev gets a fake hint of the same shape to bluff with.
- Dev eliminated → surviving holders split the treasury. Dev reaches the final 2 → the dev takes it all. 5% protocol fee.
- Free mode: stake 0, points only, for demos.

**Devnet program id:** `CEuTbCFuYJM8fzguhaEH4G3mh8oT6ppKxX4E4cka4fdw` ([explorer](https://explorer.solana.com/address/CEuTbCFuYJM8fzguhaEH4G3mh8oT6ppKxX4E4cka4fdw?cluster=devnet))

Verified on devnet with `npm run simulate` against the hardened program (then deployed at `HzSBhUXaWxYLybj284tsjXobTAxyrWRgvcj3G28b5jJB`; the current deployment is the same code with a new fee wallet and upgrade authority): 5 bots joined lobby #3437231849, the game was delegated to the MagicBlock TEE, VRF assigned roles, bot1 could not read bot0's seat, 3 rounds ran on the ER (the dev was caught in round 3), settle committed back to Solana, and the 2 surviving holders were paid 0.02375 SOL each (0.05 pot − 5% fee, split). [start + delegate tx](https://explorer.solana.com/tx/2iZG7VPaJAJo8Piqqkpo8LD7cPa6SEnX6fL5KCdDh73JBmo8sbaXtn7VDBHFyzvQhVXANK4xdoy3b3t19TJKQNQ3?cluster=devnet) · [payout tx](https://explorer.solana.com/tx/4xkf44MKPcyDM9HkxeWnindv1CJHBaku11bNzPRSvE35tm9zjbFPTweZY3hV9eZ8ih22oVbA6BDPFsGWKspwNFRL?cluster=devnet)

## Repo layout

```
programs/rug-pull   Anchor program (Rust)
tests/magicsvm      local end-to-end tests (MagicSVM: base layer + ER + VRF + permissions)
tests/test-utils    helpers copied from magicblock-engine-examples (MIT)
app/                Next.js + Tailwind frontend (deploys to Vercel, root dir = app)
app/lib/rugpull.ts  typed client shared by the app and the simulate script
scripts/simulate.ts full 5-bot game on devnet
PLAN.md             SDK versions, the example we started from, design notes
```

## Run it

Prereqs: Rust, Solana CLI 3.x, Anchor 1.0.2, Node 22.

```bash
# program + local tests (MagicSVM: base layer + private ER + VRF + permissions)
# tests need the `localnet` build, which trusts MagicSVM's validator identity as the TEE
cargo-build-sbf --manifest-path programs/rug-pull/Cargo.toml --arch v3 --features localnet
cargo test --manifest-path tests/magicsvm/Cargo.toml -- --nocapture   # 19 tests

# check MagicBlock's TEE attestation yourself (same check the game UI runs)
cd app && npm run verify-tee

# frontend
cd app
cp .env.example .env.local
npm install
npm run dev        # http://localhost:3000
npm run build      # must pass before deploying

# full game on devnet with 5 bots (needs ~0.4 devnet SOL in the funder keypair)
FUNDER_KEYPAIR=~/.config/solana/id.json STAKE_SOL=0.01 npm run simulate
```

Deploying the program yourself: devnet has SIMD-0500 active, which rejects new sBPF v0/v1/v2 programs, so build for **sBPF v3** and deploy with a 4.x CLI:

```bash
cargo-build-sbf --manifest-path programs/rug-pull/Cargo.toml --arch v3   # from Solana CLI 3.1.x
solana program deploy target/deploy/rug_pull.so --program-id target/deploy/rug_pull-keypair.json --url devnet --use-rpc   # Solana CLI 4.5
```
 Then put the new id in `declare_id!`, `Anchor.toml`, `app/lib/idl/rug_pull.json` (copy from `target/idl`) and `NEXT_PUBLIC_PROGRAM_ID`.

## Deploy (Vercel)

1. Import this repo in Vercel and set **Root Directory = `app`**. Framework, install and build commands are picked up from `app/vercel.json`.
2. Add these environment variables (Production + Preview):

| var | devnet value |
|---|---|
| `NEXT_PUBLIC_RPC_URL` | `https://api.devnet.solana.com` (or your Helius/Triton devnet URL) |
| `NEXT_PUBLIC_ER_URL` | `https://devnet-tee.magicblock.app` |
| `NEXT_PUBLIC_ER_WS_URL` | `wss://devnet-tee.magicblock.app` (optional) |
| `NEXT_PUBLIC_ER_VALIDATOR` | `MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo` (optional) |
| `NEXT_PUBLIC_PROGRAM_ID` | `CEuTbCFuYJM8fzguhaEH4G3mh8oT6ppKxX4E4cka4fdw` |
| `NEXT_PUBLIC_SITE_URL` | optional: `https://rug-pull-three.vercel.app` (defaults to the Vercel production domain) |

3. Deploy. `/lobby/<id>` links open straight into a lobby, and the Open Graph and Twitter preview images are generated at `/opengraph-image`.

Mobile: Phantom and Solflare register through Wallet Standard inside their in-app browsers. Android Chrome gets the Solana Mobile Wallet Adapter automatically. On a mobile browser with no wallet installed, the join screen shows "open in Phantom" and "open in Solflare" deep links that reopen the lobby inside the wallet's browser.

## Architecture

```
          Solana devnet (base layer)                     MagicBlock Private ER (TEE, devnet)
 ┌─────────────────────────────────────────┐      ┌───────────────────────────────────────────┐
 │ join ×N   → Lobby PDA, Seat PDAs,       │      │ init_permission  lobby: public            │
 │             stake → Vault PDA (never    │      │                  seat:  {player, burner}  │
 │             delegated), burner top-up   │      │ begin  ──VRF──▶ assign_roles(randomness)  │
 │ start     → delegate Lobby + Seats ─────┼─────▶│ vote ×alive ──VRF──▶ resolve_round(rand)  │
 │                                         │      │   (or resolve after the deadline)         │
 │ payout   ◀── fee 5% + winners ◀─────────┼──────│ settle → reveal roles, commit+undelegate  │
 └─────────────────────────────────────────┘      └───────────────────────────────────────────┘
```

Accounts:
- `Lobby` `["lobby", id]`: host, stake, players[8], alive bitmask, voted bitmask (who voted, never whom), round, phase, vote deadlines, last round's revealed votes, revealed roles, winner. Public.
- `Seat` `["seat", id, player]`: role, sealed vote, private hint, burner key. Private to the player.
- `Vault` `["vault", id]`: system-owned SOL escrow. Stays on the base layer, so the pot never leaves Solana.

Instructions: `join`, `start`, `delegate_pda`, `init_permission`, `begin`, `vote`, `resolve`, `assign_roles` (VRF callback), `resolve_round` (VRF callback), `settle`, `payout`. That's more than the ~3 core instructions in the brief, because each MagicBlock step (delegate, permission, VRF request vs. callback, commit vs. base-layer payout) is its own documented instruction. The game logic itself still lives in `join`, `vote` and `settle`.

Round resolution is automatic: the vote that completes the table requests VRF itself, and the VRF callback tallies, breaks ties, eliminates, checks the win and deals the next hints. If someone goes AFK, any player's client calls `resolve` after the deadline. The frontend runs these "crank" steps (deal roles, resolve on timeout, settle, payout) from whichever player's client is first: the lowest alive seat acts immediately, the others step in after a staggered delay.

## MagicBlock integration

Versions are pinned to the current official examples (see PLAN.md): `ephemeral-rollups-sdk` 0.16.2 (Rust, features `anchor`, `vrf`, `access-control`), `@magicblock-labs/ephemeral-rollups-sdk` 0.14.3, Anchor 1.0.2, MagicSVM 0.3.1. The program is built from `rock-paper-scissor/anchor` (private ER) and `roll-dice-delegated` (VRF on ER).

- **Ephemeral Rollups:** `#[ephemeral]` program. `delegate_pda` (`#[delegate]`) moves the lobby and seats to the ER validator on `start`. Every round runs gasless on the ER. `settle` uses `MagicIntentBundleBuilder::commit_and_undelegate` to bring everything back, and `payout` runs on Solana.
- **Private ER (TEE):** usable and used. Each seat gets an ephemeral permission (`CreateEphemeralPermissionCpi`) whose members are derived on-chain: only that player's wallet and burner key. The lobby's permission is public. Clients read through `getAuthToken` on `devnet-tee.magicblock.app`. Nobody else, including the RPC, can read a role, a vote or a hint while the game runs. Roles and votes become public only when the program copies them into the lobby: votes at the round reveal, the eliminated player's role at elimination, everyone's role at the end.
- **VRF:** `create_request_scoped_randomness_ix` on `DEFAULT_EPHEMERAL_QUEUE`, with callbacks gated by `#[vrf_callback]` (scoped program identity). It's used for role assignment, the hint recipient and content, the dev's fake hint, and tie-breaks. Every random choice comes from a VRF output, which is why roles are provably assigned by VRF.
- **Session keys:** each browser generates a local burner keypair. `join` registers it on the seat and tops it up with 0.01 SOL. The program accepts votes signed by the wallet or the burner, and the burner also signs the TEE auth challenge. Result: the wallet pops up only for `join` (and for the host, one batched `start`). Votes, settle and payout need no popup.
  - Tradeoff: this is a minimal burner, not MagicBlock's `gum` session-token program. It's scoped to one seat and can only vote. Using `gum` would mean the ER reading a non-delegated session-token account, which I couldn't confirm in the docs for a TEE validator. Losing browser storage loses the burner, though the wallet itself can still vote.

### Privacy model and tradeoffs
- Private ER is the primary path, so no custom encryption is needed. Trust assumption: the TEE (Intel TDX) operator.
- **Attestation is checked live.** The game screen calls the SDK's `verifyTeeRpcIntegrity` on the ER endpoint and shows the result: verified, failed (with the reason), or checking. It never shows "verified" unless the check passed. `npm run verify-tee` runs the same check from a terminal; it passes against `devnet-tee.magicblock.app`. What a pass proves: a fresh Intel-signed TDX quote over our random 64-byte challenge. What it doesn't prove: which code runs inside, because MagicBlock publishes no reference measurements (MRTD/RTMR) to pin.
- "Who has voted" (not "for whom") is public, so the table knows who is still thinking.
- The base-layer copies of seats are stale snapshots from join time (role unassigned) until `settle` commits the final state back.

## Security model

Every guard below has a test in `tests/magicsvm/tests/game.rs`.

| Threat | Guard |
|---|---|
| Delegating a game to a public (non-TEE) validator, so every seat is readable | `delegate_pda` only accepts `TEE_VALIDATOR` (`MTEW…`, MagicBlock's TDX validator) |
| An outsider delegating an open lobby to freeze it, or someone else's seat | `delegate_pda` requires a `STARTING` lobby, a payer who is one of its players, and a seat that belongs to it |
| Dealing roles before seats are private (anyone could read who the dev is) | `begin` takes every seat's ephemeral permission and refuses VRF until all exist |
| Reading another player's role, hint or vote | per-seat ephemeral permission with members derived on-chain (wallet + session key only) |
| Forged or replayed randomness | `#[vrf_callback]` requires the VRF program's scoped identity signer; callbacks are phase-gated, so each runs once |
| Voting for someone else, for yourself, while eliminated, or outside the window | `vote` checks signer ↔ seat, target, alive mask and `vote_open` |
| Double payout, early payout, paying a non-player | `payout` needs `SETTLED`, flips to `PAID` first, and checks every wallet against `lobby.players` |
| Funds stuck in an unfilled lobby | `cancel`: host any time, anyone after 30 min; `payout` then refunds every stake |
| Funds stuck in a stalled game (AFK, VRF never answered) | `abort` after 10 min without progress, `MAX_ROUNDS` cap; both end in a full refund |
| A player emptying their wallet so the payout transfer fails and locks everyone | stakes are 0 or ≥ 0.001 SOL, so every transfer clears the rent-exempt minimum |

Two of these were real bugs in the first deployed program, both reproduced with probe tests before the fix: roles could be dealt into public seats, and anyone could delegate any lobby to any validator.

## 3-minute demo script

1. **(0:00) Pitch.** Open the site on a phone. "One of your friends is the dev." Show the landing page and how-to-play.
2. **(0:20) Lobby.** Tap *create lobby* (◎0.05). Approve one wallet popup. Hit *share invite link* and send it to the group chat. Four friends (or `npm run simulate` in a terminal) join from the link. The treasury counter goes up.
3. **(0:50) Start.** Host taps *start*: one batched approval, and the lobby and seats are delegated to the MagicBlock private rollup. "Rolling VRF" screen.
4. **(1:10) Role reveal.** Everyone holds the card to peek: 💎 HOLDER or 😈 THE DEV. Point out that nobody else, not even the RPC, can read your seat. One holder gets "🔍 X is NOT the dev". So does the dev, but theirs is fake.
5. **(1:30) Round.** 60s countdown, argue on the call. Voting opens: tap a player. No wallet popup, because the vote is signed by the session key on the ER.
6. **(2:00) Reveal.** All votes flip at once. The most-voted player is out and their role is shown.
7. **(2:20) Result.** "DEV CAUGHT" or "RUGGED" with the treasury drain. The game commits back to Solana and payouts land minus the 5% fee. Open the explorer link.
8. **(2:45) Under the hood.** Show the `simulate` output in a terminal: VRF tx, ER rounds, commit, payout signatures.

## Known limits
- The hardened program is deployed at a new address (`HzSB…jJB`). The original `9bnJ…KrqZ` deployment predates the security fixes and is no longer used.
- Privacy tests run on MagicSVM, which emulates the permission layer. The devnet TEE enforces the same permissions, and `npm run simulate` checks an unreadable seat on the real TEE (passed against the hardened program).
- Attestation proves genuine TDX hardware, not the exact code inside (no published measurements).
- The session key is a minimal burner, not MagicBlock's `gum` session-token program.
- Short addresses instead of .sol names. Devnet only.

## Rug Station redesign

Original cartoon art, all of it drawn as inline SVG (`app/components/Degen.tsx`, `Scenes.tsx`). The headline font is Lilita One and the body font is Nunito.

- **PANIC SELL**: during discussion, once more than half of the alive degens hit it, the vote opens early (`panic` instruction, runs on the ER).
- **Customize**: in the lobby, tap your degen to pick 1 of 12 colors, an accessory and a nickname (`set_look`, base layer).
- **Free play**: nickname only, no wallet. The burner session key is the player. `/api/faucet` funds its rent if the optional server env var `FAUCET_SECRET_KEY` (a devnet keypair, JSON or base58) is set. Otherwise the UI shows the burner address so you can fund it from faucet.solana.com.
- **Preview without a table**: `/lobby/1?demo=lobby` or `?demo=vote` (mock data, no chain calls).

Screenshots: `docs/landing.png`, `docs/lobby.png`, `docs/voting.png`.
