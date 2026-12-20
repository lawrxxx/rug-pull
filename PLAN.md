# Rug Pull: plan

## Sources read (2026-12-19)
- docs.magicblock.gg (llms.txt index, PER, VRF, session keys, templates)
- `magicblock-labs/magicblock-engine-examples` (main): `rock-paper-scissor/anchor` (private ER + access control), `roll-dice/anchor` and `rewards-delegated-vrf/anchor` (VRF on ER), `session-keys/anchor`
- `magicblock-labs/magicblock-dev-skill`

## Pinned versions (as used in the official examples)
| piece | version |
|---|---|
| anchor-lang / anchor CLI | 1.0.2 |
| ephemeral-rollups-sdk (rust) | 0.16.2, features `anchor`, `vrf`, `access-control` |
| session-keys (rust) | 3.1.1, `no-entrypoint` |
| magicsvm (local tests) | 0.3.1 |
| @magicblock-labs/ephemeral-rollups-sdk (ts) | 0.14.3 |
| @magicblock-labs/gum-sdk (session keys ts) | ^3.0.10 |
| @coral-xyz/anchor (ts) | 0.32.1 |
| @solana/web3.js | ^1.98 |

## Starting point
Fork the structure of `rock-paper-scissor/anchor`: hidden per-player PDAs on a Private ER, `delegate_pda` + `init_permission`, `UpdateEphemeralPermissionCpi` to flip private→public at reveal, `MagicIntentBundleBuilder::commit_and_undelegate`, then base-layer payout from a never-delegated SOL vault. VRF pattern from `roll-dice-delegated` (`#[vrf]`, `create_request_scoped_randomness_ix`, `#[vrf_callback]`, `DEFAULT_EPHEMERAL_QUEUE`).

## Private ER: usable
Documented (PER section, RPS + sealed-auction templates). Devnet TEE endpoint `https://devnet-tee.magicblock.app`, validator `MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo` (the program refuses any other validator; `MUS3…` is the public devnet-us ER, not the TEE). Clients read private accounts with a TEE auth token (`getAuthToken` in the TS SDK). No custom encryption needed.

Unclear: the docs don't say explicitly that the ephemeral VRF queue serves the TEE validator. I'll verify on devnet early. If it doesn't, fallback = request VRF on base layer for role assignment before delegation, then derive per-round values from `hash(vrf_seed, round)` (still VRF-rooted), and note it in the README.

## Accounts
- `Lobby` PDA `["lobby", id]`: host, stake, players[8], alive[8], n, round, phase, deadline, status, winner_side, votes_revealed[8], roles_revealed[8], eliminated history. Delegated, public permission.
- `Seat` PDA `["seat", id, player]`: role, vote, hint (suspect index + "not dev" flag). Delegated, permission private to that player only.
- `Vault` PDA `["vault", id]`: system-owned SOL escrow, never delegated.

## Instructions
1. `join(id, stake)`: base. First join creates lobby (caller = host). Moves stake to the vault, pre-funds seat permission rent.
2. `start(id)`: base, host. Delegates lobby and seats to the TEE validator (one `delegate_pda` per account, batched by client).
3. `init_permission`: ER (from RPS), sets seat privacy.
4. `begin(id)`: ER. Requests VRF → callback `assign_roles(randomness)`: picks dev, writes roles + first hints, opens round 1.
5. `vote(id, target)`: ER, session-key signer allowed. Writes into the caller's private seat. When the last alive player votes, or after the deadline via `resolve`, it requests VRF → callback `resolve_round(randomness)`: tally, VRF tie-break, eliminate, publish votes, win check, next hints.
6. `settle(id)`: ER. Flip seats public, commit + undelegate all.
7. `payout(id)`: base. 5% fee to treasury wallet; dev takes all or holders split. Free mode (stake 0) = points only.

That's join / vote / settle as the core, plus start/begin, resolve, init_permission and the VRF callbacks. That's more than ~3+1, but each piece maps to a documented SDK step.

## Testing
Local: MagicSVM 0.3.1 Rust tests (the examples' approach; models delegation, permission-gated reads and VRF callbacks). `anchor test` runs it. Full 5-bot game.
Devnet: `scripts/simulate.ts` with 5 generated bot wallets.

## Frontend
Next.js (app router) + Tailwind in `/app`, wallet-adapter (Phantom, Solflare, mobile wallet adapter), gum-sdk session keys, dual connections (base RPC + TEE ER).

## Final implementation notes (hackathon hardening)

- `delegate_pda` takes the lobby account and checks phase `STARTING`, payer ∈ players, seat ∈ players, validator == `TEE_VALIDATOR`.
- `begin` remaining accounts: seats, then each seat's `EphemeralPermission` PDA (owner = permission program, non-empty data).
- `MIN_STAKE` = 0.001 SOL for real-money lobbies.
- Feature `localnet` swaps `TEE_VALIDATOR` for MagicSVM's validator identity (tests only; never deploy it).
- UI attestation: `verifyTeeRpcIntegrity` from `@magicblock-labs/ephemeral-rollups-sdk` 0.14.3 (`app/lib/attest.ts`).
