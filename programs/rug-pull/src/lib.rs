//! Rug Pull: a social deduction game on MagicBlock Ephemeral Rollups.
//!
//! Flow
//!   base:  join (xN) -> start (+ delegate_pda for lobby and every seat)
//!   ER:    init_permission (lobby public, each seat private to its player+burner)
//!          begin -> VRF -> assign_roles
//!          vote (xN) -> VRF -> resolve_round   (or `resolve` after the deadline)
//!          ... until the dev is caught or reaches the final 2
//!          settle (reveal roles + commit & undelegate)
//!   base:  payout
//!
//! Secrets (role, vote, hint) live in per-player `Seat` PDAs on a Private
//! Ephemeral Rollup (TEE). Each seat's ephemeral permission lists only that
//! player's wallet and their burner key, so nobody else (including the RPC)
//! can read it until the game is committed back to Solana.

use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};
use ephemeral_rollups_sdk::access_control::instructions::CreateEphemeralPermissionCpi;
use ephemeral_rollups_sdk::access_control::structs::{
    EphemeralMembersArgs, EphemeralPermission, Member, AUTHORITY_FLAG, TX_LOGS_FLAG,
};
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral, vrf, vrf_callback};
use ephemeral_rollups_sdk::consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID};
use ephemeral_rollups_sdk::cpi::{DelegateConfig, DELEGATION_PROGRAM_ID};
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;
use ephemeral_rollups_sdk::vrf::instructions::{
    create_request_scoped_randomness_ix, RequestRandomnessParams,
};
use ephemeral_rollups_sdk::vrf::types::SerializableAccountMeta;

declare_id!("3NiD5LsLeB21vVoybNVsmRTsGrWBbiDsEY6SWp7pCQ84");

/// The only ER validator games may be delegated to: MagicBlock's TEE
/// (Intel TDX) validator behind devnet-tee / mainnet-tee.magicblock.app.
/// Any other validator is a public ER where every seat would be readable.
#[cfg(not(feature = "localnet"))]
pub const TEE_VALIDATOR: Pubkey = pubkey!("MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo");
/// Local tests only (MagicSVM / local QFS validator identity).
#[cfg(feature = "localnet")]
pub const TEE_VALIDATOR: Pubkey = pubkey!("mAGicPQYBMvcYveUZA5F5UNNwyHvfYh5xkLS2Fr1mev");

pub const LOBBY_SEED: &[u8] = b"lobby";
pub const SEAT_SEED: &[u8] = b"seat";
pub const VAULT_SEED: &[u8] = b"vault";

pub const MAX_PLAYERS: usize = 8;
pub const MIN_PLAYERS: u8 = 5;
pub const NONE: u8 = 255;
/// Smallest real-money stake (0.001 SOL). Every payout/refund transfer is then
/// at least 0.95 * MIN_STAKE, above the rent-exempt minimum of an empty wallet,
/// so a player who drains their wallet after joining cannot make the payout
/// transaction fail and lock everyone's funds.
pub const MIN_STAKE: u64 = 1_000_000;
/// 5% protocol fee, in basis points.
pub const FEE_BPS: u64 = 500;
/// Lamports moved to each player's burner (session) key at join, so it can pay
/// ER transaction fees / VRF requests without wallet popups.
pub const BURNER_TOPUP: u64 = 10_000_000;
/// Protocol fee recipient (devnet).
#[cfg(not(feature = "mainnet"))]
pub const FEE_WALLET: Pubkey = pubkey!("9J8Yin3GWWxfGpUDGJPBkFGTJ6VAxPgAfw2p3MDeuiri");
// Set your mainnet fee wallet here, then delete the compile_error! line.
#[cfg(feature = "mainnet")]
compile_error!("set the mainnet FEE_WALLET in programs/rug-pull/src/lib.rs before building with --features mainnet");
#[cfg(feature = "mainnet")]
pub const FEE_WALLET: Pubkey = pubkey!("11111111111111111111111111111111");

/// Anyone may cancel a lobby that has not started (or whose delegation never
/// went through) after this long. The host may cancel an open lobby any time.
pub const LOBBY_TIMEOUT_SECS: i64 = 30 * 60;
/// Anyone may abort a game on the ER that made no progress for this long
/// (stuck VRF, nobody resolving). Everyone gets their stake back.
pub const STUCK_SECS: i64 = 10 * 60;
/// Rounds without a winner before the game ends in a refund.
pub const MAX_ROUNDS: u8 = 20;
/// Finished games stay readable this long before anyone may close them.
pub const CLOSE_GRACE_SECS: i64 = 10 * 60;

pub mod phase {
    pub const LOBBY: u8 = 0;
    pub const STARTING: u8 = 1; // delegated, waiting for `begin`
    pub const ASSIGNING: u8 = 2; // VRF for roles in flight
    pub const VOTING: u8 = 3;
    pub const RESOLVING: u8 = 4; // VRF for the round in flight
    pub const ENDED: u8 = 5; // winner known, still on the ER
    pub const SETTLED: u8 = 6; // committed back to Solana
    pub const PAID: u8 = 7;
}

pub mod role {
    pub const UNKNOWN: u8 = 0;
    pub const HOLDER: u8 = 1;
    pub const DEV: u8 = 2;
}

pub mod winner {
    pub const NONE: u8 = 0;
    pub const HOLDERS: u8 = 1;
    pub const DEV: u8 = 2;
    /// Game was cancelled or aborted: every player gets their stake back.
    pub const REFUND: u8 = 3;
}

#[ephemeral]
#[program]
pub mod rug_pull {
    use super::*;

    // ───────────────────────────── base layer ─────────────────────────────

    /// Join a lobby. The first join creates it and makes the caller host.
    /// `stake` is only read on creation (0 = free mode); later joiners match it.
    pub fn join(
        ctx: Context<Join>,
        lobby_id: u64,
        stake: u64,
        discuss_secs: u16,
        vote_secs: u16,
        burner_key: Pubkey,
    ) -> Result<()> {
        let burner = burner_key;
        let player = ctx.accounts.player.key();
        let now = Clock::get()?.unix_timestamp;
        let lobby = &mut ctx.accounts.lobby;

        if lobby.host == Pubkey::default() {
            require!(stake == 0 || stake >= MIN_STAKE, RugError::StakeTooSmall);
            lobby.created_at = now;
            lobby.updated_at = now;
            lobby.lobby_id = lobby_id;
            lobby.host = player;
            lobby.stake = stake;
            lobby.discuss_secs = discuss_secs.clamp(5, 600);
            lobby.vote_secs = vote_secs.clamp(5, 120);
            lobby.players = [Pubkey::default(); MAX_PLAYERS];
            lobby.last_votes = [NONE; MAX_PLAYERS];
            lobby.roles = [role::UNKNOWN; MAX_PLAYERS];
            lobby.last_eliminated = NONE;
            lobby.phase = phase::LOBBY;
            lobby.looks = [0; MAX_PLAYERS];
            lobby.names = [[0; 12]; MAX_PLAYERS];
            // rent for the lobby's (public, 0-member) ephemeral permission
            pay(
                &ctx.accounts.player,
                &lobby.to_account_info(),
                &ctx.accounts.system_program,
                ephemeral_rollups_sdk::ephemeral_accounts::rent(EphemeralPermission::size_of(0) as u32),
            )?;
        }

        require!(lobby.phase == phase::LOBBY, RugError::WrongPhase);
        // joiners name the stake they agreed to; never charge more than that
        require!(stake == lobby.stake, RugError::StakeMismatch);
        require!((lobby.n as usize) < MAX_PLAYERS, RugError::LobbyFull);
        require!(
            !lobby.players[..lobby.n as usize].contains(&player),
            RugError::AlreadyJoined
        );

        let idx = lobby.n;
        lobby.players[idx as usize] = player;
        lobby.alive |= 1 << idx;
        lobby.n += 1;
        lobby.looks[idx as usize] = idx % 12;

        let seat = &mut ctx.accounts.seat;
        seat.lobby_id = lobby_id;
        seat.player = player;
        seat.burner = burner;
        seat.index = idx;
        seat.role = role::UNKNOWN;
        seat.vote = NONE;
        seat.hint = NONE;
        seat.hint_round = 0;

        // rent for the seat's private ephemeral permission (player + burner)
        pay(
            &ctx.accounts.player,
            &seat.to_account_info(),
            &ctx.accounts.system_program,
            ephemeral_rollups_sdk::ephemeral_accounts::rent(EphemeralPermission::size_of(2) as u32),
        )?;
        if lobby.stake > 0 {
            pay(
                &ctx.accounts.player,
                &ctx.accounts.vault.to_account_info(),
                &ctx.accounts.system_program,
                lobby.stake,
            )?;
        }
        if burner != player && ctx.accounts.burner.lamports() < BURNER_TOPUP {
            pay(
                &ctx.accounts.player,
                &ctx.accounts.burner.to_account_info(),
                &ctx.accounts.system_program,
                BURNER_TOPUP,
            )?;
        }
        emit!(Joined { lobby_id, player, index: idx });
        Ok(())
    }

    /// Host locks the lobby. The client sends `delegate_pda` for the lobby and
    /// every seat right after (same or following transactions).
    pub fn start(ctx: Context<Start>) -> Result<()> {
        let lobby = &mut ctx.accounts.lobby;
        require!(lobby.phase == phase::LOBBY, RugError::WrongPhase);
        require_keys_eq!(ctx.accounts.host.key(), lobby.host, RugError::NotHost);
        require!(lobby.n >= MIN_PLAYERS, RugError::NotEnoughPlayers);
        lobby.phase = phase::STARTING;
        lobby.updated_at = Clock::get()?.unix_timestamp;
        Ok(())
    }

    /// Base layer: call off a game that never got going. The host may cancel
    /// an open lobby at any time; anyone may after LOBBY_TIMEOUT_SECS, also
    /// when it was started but never delegated. Follow with `payout`, which
    /// refunds every stake.
    pub fn cancel(ctx: Context<Cancel>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let lobby = &mut ctx.accounts.lobby;
        let signer = ctx.accounts.signer.key();
        let host_seat = &ctx.accounts.host_seat;
        let by_host = (signer == lobby.host || signer == host_seat.burner) && lobby.phase == phase::LOBBY;
        let timed_out = now >= lobby.updated_at + LOBBY_TIMEOUT_SECS;
        require!(lobby.phase == phase::LOBBY || lobby.phase == phase::STARTING, RugError::WrongPhase);
        require!(by_host || timed_out, RugError::TooEarly);
        lobby.winner = winner::REFUND;
        lobby.phase = phase::SETTLED;
        lobby.updated_at = now;
        Ok(())
    }

    /// Delegate the lobby or a seat to the private (TEE) ER validator.
    /// Only for a started game, only by one of its players, only to the TEE.
    pub fn delegate_pda(ctx: Context<DelegatePda>, account_type: AccountType) -> Result<()> {
        let validator = ctx.accounts.validator.as_ref().map(|v| v.key());
        require!(validator == Some(TEE_VALIDATOR), RugError::BadValidator);
        let (lobby_id, seat_player) = match &account_type {
            AccountType::Lobby { lobby_id } => (*lobby_id, None),
            AccountType::Seat { lobby_id, player } => (*lobby_id, Some(*player)),
        };
        let lobby_info = &ctx.accounts.lobby;
        let (lobby_key, _) = Pubkey::find_program_address(&[LOBBY_SEED, &lobby_id.to_le_bytes()], &crate::ID);
        require_keys_eq!(lobby_info.key(), lobby_key, RugError::BadSeeds);
        // the lobby may already be delegated (its data stays readable on base)
        require!(
            *lobby_info.owner == crate::ID || *lobby_info.owner == DELEGATION_PROGRAM_ID,
            RugError::BadSeeds
        );
        let lobby = {
            let data = lobby_info.try_borrow_data()?;
            Lobby::try_deserialize(&mut &data[..])?
        };
        require!(lobby.phase == phase::STARTING, RugError::WrongPhase);
        let players = &lobby.players[..lobby.n as usize];
        require!(players.contains(&ctx.accounts.payer.key()), RugError::NotAPlayer);
        if let Some(p) = seat_player {
            require!(players.contains(&p), RugError::NotAPlayer);
        }
        let seeds = account_type.seeds();
        let refs: Vec<&[u8]> = seeds.iter().map(|s| s.as_slice()).collect();
        ctx.accounts.delegate_pda(
            &ctx.accounts.payer,
            &refs,
            DelegateConfig { validator, ..Default::default() },
        )?;
        Ok(())
    }

    /// Pay out once the game is back on Solana. Remaining accounts: every
    /// player wallet, in seat order. 5% fee to FEE_WALLET; dev takes the rest,
    /// or surviving holders split it. Free mode just marks the game paid.
    pub fn payout<'info>(ctx: Context<'info, Payout<'info>>) -> Result<()> {
        let lobby = &mut ctx.accounts.lobby;
        require!(lobby.phase == phase::SETTLED, RugError::WrongPhase);
        let n = lobby.n as usize;
        require!(ctx.remaining_accounts.len() == n, RugError::WrongPlayerAccounts);
        for (i, acc) in ctx.remaining_accounts.iter().enumerate() {
            require_keys_eq!(acc.key(), lobby.players[i], RugError::WrongPlayerAccounts);
        }
        lobby.phase = phase::PAID;
        lobby.updated_at = Clock::get()?.unix_timestamp;
        let id = lobby.lobby_id.to_le_bytes();
        let seeds: &[&[&[u8]]] = &[&[VAULT_SEED, &id, &[ctx.bumps.vault]]];
        if lobby.winner == winner::REFUND {
            for acc in ctx.remaining_accounts {
                vault_pay(&ctx.accounts.vault, acc, &ctx.accounts.system_program, seeds, lobby.stake)?;
            }
            emit!(PaidOut { lobby_id: lobby.lobby_id, share: lobby.stake, winners: lobby.n, fee: 0 });
            return Ok(());
        }
        let winners: Vec<usize> = (0..n).filter(|&i| lobby.is_winner(i)).collect();
        let pot = lobby.stake.checked_mul(lobby.n as u64).ok_or(RugError::Overflow)?;
        if pot == 0 || winners.is_empty() {
            return Ok(());
        }
        let fee = pot / 10_000 * FEE_BPS + pot % 10_000 * FEE_BPS / 10_000;
        let share = (pot - fee) / winners.len() as u64;
        let dust = pot - fee - share * winners.len() as u64;

        for &i in &winners {
            vault_pay(&ctx.accounts.vault, &ctx.remaining_accounts[i], &ctx.accounts.system_program, seeds, share)?;
        }
        vault_pay(&ctx.accounts.vault, &ctx.accounts.fee_wallet, &ctx.accounts.system_program, seeds, fee + dust)?;
        emit!(PaidOut { lobby_id: lobby.lobby_id, share, winners: winners.len() as u8, fee: fee + dust });
        Ok(())
    }

    /// Base layer: reclaim rent once a game is paid and the grace period is
    /// over. Lobby rent goes to the host, each seat's to its player.
    /// Remaining accounts: (seat, player wallet) pairs, in seat order.
    pub fn close_game<'info>(ctx: Context<'info, CloseGame<'info>>) -> Result<()> {
        let lobby = &ctx.accounts.lobby;
        require!(lobby.phase == phase::PAID, RugError::WrongPhase);
        require!(
            Clock::get()?.unix_timestamp >= lobby.updated_at + CLOSE_GRACE_SECS,
            RugError::TooEarly
        );
        let n = lobby.n as usize;
        require!(ctx.remaining_accounts.len() == 2 * n, RugError::WrongSeatAccounts);
        for i in 0..n {
            let seat = &ctx.remaining_accounts[2 * i];
            let player = &ctx.remaining_accounts[2 * i + 1];
            require_keys_eq!(seat.key(), seat_pda(lobby.lobby_id, &lobby.players[i]), RugError::WrongSeatAccounts);
            require_keys_eq!(*seat.owner, crate::ID, RugError::WrongSeatAccounts);
            require_keys_eq!(player.key(), lobby.players[i], RugError::WrongPlayerAccounts);
            close_raw(seat, player)?;
        }
        Ok(())
    }

    // ───────────────────────────── ephemeral rollup ─────────────────────────────

    /// Create the ephemeral permission for a delegated account. Members are
    /// derived on-chain, never passed in: the lobby is public, a seat is
    /// readable only by its player wallet and burner key.
    pub fn init_permission(ctx: Context<InitPermission>, account_type: AccountType) -> Result<()> {
        if ctx.accounts.permission.lamports() > 0 {
            return Ok(());
        }
        let (is_private, members) = match account_type {
            AccountType::Lobby { .. } => (false, vec![]),
            AccountType::Seat { .. } => {
                let data = ctx.accounts.permissioned_account.try_borrow_data()?;
                let seat = Seat::try_deserialize(&mut &data[..])?;
                let m = |pubkey| Member { flags: AUTHORITY_FLAG | TX_LOGS_FLAG, pubkey };
                let mut v = vec![m(seat.player)];
                if seat.burner != seat.player {
                    v.push(m(seat.burner));
                }
                (true, v)
            }
        };
        let mut seeds = account_type.seeds();
        let (expected, bump) = Pubkey::find_program_address(
            &seeds.iter().map(|s| s.as_slice()).collect::<Vec<_>>(),
            &crate::ID,
        );
        require_keys_eq!(expected, ctx.accounts.permissioned_account.key(), RugError::BadSeeds);
        seeds.push(vec![bump]);
        let refs: Vec<&[u8]> = seeds.iter().map(|s| s.as_slice()).collect();
        CreateEphemeralPermissionCpi {
            payer: ctx.accounts.permissioned_account.to_account_info(),
            permissioned_account: ctx.accounts.permissioned_account.to_account_info(),
            permission: ctx.accounts.permission.to_account_info(),
            vault: ctx.accounts.ephemeral_vault.to_account_info(),
            magic_program: ctx.accounts.magic_program.to_account_info(),
            permission_program: ctx.accounts.permission_program.to_account_info(),
            args: EphemeralMembersArgs { is_private, members },
        }
        .invoke_signed(&[refs.as_slice()])?;
        Ok(())
    }

    /// Kick off the game on the ER: request VRF for role assignment.
    /// Remaining accounts: every seat in order, then every seat's ephemeral
    /// permission in the same order. Roles are only dealt once every seat is
    /// private, so nobody can deal them into publicly readable accounts.
    pub fn begin<'info>(ctx: Context<'info, RequestVrf<'info>>, client_seed: u8) -> Result<()> {
        let n = ctx.accounts.lobby.n as usize;
        require!(ctx.remaining_accounts.len() == 2 * n, RugError::WrongSeatAccounts);
        let (seats, perms) = ctx.remaining_accounts.split_at(n);
        {
            let lobby = &mut ctx.accounts.lobby;
            require!(lobby.phase == phase::STARTING, RugError::WrongPhase);
            lobby.require_player(&ctx.accounts.payer.key(), seats)?;
            for (seat, perm) in seats.iter().zip(perms) {
                require_keys_eq!(perm.key(), EphemeralPermission::find_pda(&seat.key()).0, RugError::PermissionMissing);
                require!(
                    // ephemeral accounts hold 0 lamports; owner + data prove it exists
                    *perm.owner == PERMISSION_PROGRAM_ID && !perm.data_is_empty(),
                    RugError::PermissionMissing
                );
            }
            lobby.phase = phase::ASSIGNING;
            lobby.updated_at = Clock::get()?.unix_timestamp;
        }
        let disc = instruction::AssignRoles::DISCRIMINATOR.to_vec();
        request_vrf_parts(ctx.accounts, seats, disc, client_seed)
    }

    /// Cast (or change) a sealed vote. Signer may be the player wallet or its
    /// burner key. When the last alive player votes, the round resolves via VRF.
    /// Remaining accounts: every seat, in order (needed for the VRF callback).
    pub fn vote<'info>(mut ctx: Context<'info, Vote<'info>>, target: u8) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let signer = ctx.accounts.signer.key();
        let accs = &mut ctx.accounts;
        let lobby = &mut accs.vrf.lobby;
        let seat = &mut accs.seat;
        require!(lobby.phase == phase::VOTING, RugError::WrongPhase);
        require!(signer == seat.player || signer == seat.burner, RugError::NotYourSeat);
        require!(seat.lobby_id == lobby.lobby_id, RugError::NotYourSeat);
        require!(now >= lobby.vote_open, RugError::VotingNotOpen);
        require!(lobby.is_alive(seat.index), RugError::Eliminated);
        require!(target < lobby.n && lobby.is_alive(target) && target != seat.index, RugError::BadTarget);
        seat.vote = target;
        lobby.voted |= 1 << seat.index;
        seat.exit(&crate::ID)?;
        let seed = seat.index ^ lobby.round;
        let all_in = lobby.voted & lobby.alive == lobby.alive;
        if all_in {
            lobby.phase = phase::RESOLVING;
            lobby.updated_at = now;
            let disc = instruction::ResolveRound::DISCRIMINATOR.to_vec();
            return request_vrf_parts(&accs.vrf, ctx.remaining_accounts, disc, seed);
        }
        Ok(())
    }

    /// Anyone in the game can force resolution after the vote deadline.
    pub fn resolve<'info>(ctx: Context<'info, RequestVrf<'info>>, client_seed: u8) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        {
            let lobby = &mut ctx.accounts.lobby;
            require!(lobby.phase == phase::VOTING, RugError::WrongPhase);
            require!(now >= lobby.vote_close, RugError::TooEarly);
            lobby.require_player(&ctx.accounts.payer.key(), ctx.remaining_accounts)?;
            lobby.phase = phase::RESOLVING;
            lobby.updated_at = now;
        }
        let disc = instruction::ResolveRound::DISCRIMINATOR.to_vec();
        request_vrf(&ctx, disc, client_seed)
    }

    /// VRF callback: pick the dev and hand out the first hints.
    pub fn assign_roles<'info>(
        ctx: Context<'info, VrfCallback<'info>>,
        randomness: [u8; 32],
    ) -> Result<()> {
        let lobby = &mut ctx.accounts.lobby;
        require!(lobby.phase == phase::ASSIGNING, RugError::WrongPhase);
        let mut seats = load_seats(lobby, ctx.remaining_accounts)?;
        let mut rng = Rng::new(randomness);
        let dev = rng.below(lobby.n as u64) as usize;
        for (i, s) in seats.iter_mut().enumerate() {
            s.role = if i == dev { role::DEV } else { role::HOLDER };
        }
        lobby.round = 1;
        give_hints(lobby, &mut seats, &mut rng);
        open_round(lobby)?;
        store_seats(&seats, ctx.remaining_accounts)?;
        emit!(RolesAssigned { lobby_id: lobby.lobby_id });
        Ok(())
    }

    /// VRF callback: tally, break ties, eliminate, check win, next hints.
    pub fn resolve_round<'info>(
        ctx: Context<'info, VrfCallback<'info>>,
        randomness: [u8; 32],
    ) -> Result<()> {
        let lobby = &mut ctx.accounts.lobby;
        require!(lobby.phase == phase::RESOLVING, RugError::WrongPhase);
        let mut seats = load_seats(lobby, ctx.remaining_accounts)?;
        let mut rng = Rng::new(randomness);
        let n = lobby.n as usize;

        let mut tally = [0u8; MAX_PLAYERS];
        lobby.last_votes = [NONE; MAX_PLAYERS];
        for (i, s) in seats.iter_mut().enumerate() {
            if lobby.is_alive(i as u8) && s.vote != NONE && lobby.is_alive(s.vote) {
                tally[s.vote as usize] += 1;
                lobby.last_votes[i] = s.vote;
            }
            s.vote = NONE;
        }
        let top = *tally[..n].iter().max().unwrap_or(&0);
        lobby.last_eliminated = NONE;
        if top > 0 {
            let tied: Vec<usize> = (0..n).filter(|&i| tally[i] == top).collect();
            let out = tied[rng.below(tied.len() as u64) as usize];
            lobby.alive &= !(1 << out);
            lobby.last_eliminated = out as u8;
            lobby.roles[out] = seats[out].role;
        }
        lobby.voted = 0;

        let dev = seats.iter().position(|s| s.role == role::DEV).unwrap();
        if !lobby.is_alive(dev as u8) {
            finish(lobby, &seats, winner::HOLDERS);
        } else if lobby.alive.count_ones() <= 2 {
            finish(lobby, &seats, winner::DEV);
        } else if lobby.round >= MAX_ROUNDS {
            finish(lobby, &seats, winner::REFUND);
        } else {
            lobby.round += 1;
            give_hints(lobby, &mut seats, &mut rng);
            open_round(lobby)?;
        }
        store_seats(&seats, ctx.remaining_accounts)?;
        emit!(RoundResolved {
            lobby_id: lobby.lobby_id,
            eliminated: lobby.last_eliminated,
            winner: lobby.winner
        });
        Ok(())
    }

    /// Cosmetic: pick your degen's color (low 4 bits), accessory (high 4 bits)
    /// and a nickname. Base layer, lobby phase only. Wallet or burner may sign.
    pub fn set_look(ctx: Context<SetLook>, look: u8, name: [u8; 12]) -> Result<()> {
        let signer = ctx.accounts.signer.key();
        let seat = &ctx.accounts.seat;
        let lobby = &mut ctx.accounts.lobby;
        require!(lobby.phase == phase::LOBBY, RugError::WrongPhase);
        require!(signer == seat.player || signer == seat.burner, RugError::NotYourSeat);
        require!(seat.lobby_id == lobby.lobby_id, RugError::NotYourSeat);
        lobby.looks[seat.index as usize] = look;
        lobby.names[seat.index as usize] = name;
        Ok(())
    }

    /// PANIC SELL: vote to end discussion early. Once more than half of the
    /// alive players have panicked, voting opens immediately.
    pub fn panic(ctx: Context<Panic>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let signer = ctx.accounts.signer.key();
        let seat = &ctx.accounts.seat;
        let lobby = &mut ctx.accounts.lobby;
        require!(lobby.phase == phase::VOTING, RugError::WrongPhase);
        require!(signer == seat.player || signer == seat.burner, RugError::NotYourSeat);
        require!(seat.lobby_id == lobby.lobby_id, RugError::NotYourSeat);
        require!(lobby.is_alive(seat.index), RugError::Eliminated);
        if now >= lobby.vote_open {
            return Ok(());
        }
        lobby.panic |= 1 << seat.index;
        if (lobby.panic & lobby.alive).count_ones() * 2 > lobby.alive.count_ones() {
            lobby.vote_open = now;
            lobby.vote_close = now + lobby.vote_secs as i64;
        }
        Ok(())
    }

    /// ER: end a stalled game with a refund. Anyone may call it once the game
    /// has made no progress for STUCK_SECS (VRF never answered, or nobody
    /// resolved the vote). Follow with `settle` and `payout`.
    pub fn abort(ctx: Context<Abort>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let lobby = &mut ctx.accounts.lobby;
        let since = match lobby.phase {
            phase::STARTING | phase::ASSIGNING | phase::RESOLVING => lobby.updated_at,
            phase::VOTING => lobby.vote_close,
            _ => return err!(RugError::WrongPhase),
        };
        require!(now >= since + STUCK_SECS, RugError::TooEarly);
        lobby.winner = winner::REFUND;
        lobby.phase = phase::ENDED;
        lobby.updated_at = now;
        Ok(())
    }

    /// Commit the finished game and every seat back to Solana and undelegate.
    /// Remaining accounts: every seat, in order (writable).
    pub fn settle<'info>(ctx: Context<'info, Settle<'info>>) -> Result<()> {
        let lobby = &mut ctx.accounts.lobby;
        require!(lobby.phase == phase::ENDED, RugError::WrongPhase);
        require!(ctx.remaining_accounts.len() == lobby.n as usize, RugError::WrongSeatAccounts);
        for (i, acc) in ctx.remaining_accounts.iter().enumerate() {
            require_keys_eq!(acc.key(), seat_pda(lobby.lobby_id, &lobby.players[i]), RugError::WrongSeatAccounts);
        }
        lobby.phase = phase::SETTLED;
        lobby.updated_at = Clock::get()?.unix_timestamp;
        lobby.exit(&crate::ID)?;
        let mut accounts = vec![lobby.to_account_info()];
        accounts.extend(ctx.remaining_accounts.iter().cloned());
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&accounts)
        .build_and_invoke()?;
        Ok(())
    }
}

// ───────────────────────────── helpers ─────────────────────────────

fn pay<'info>(
    from: &Signer<'info>,
    to: &AccountInfo<'info>,
    system_program: &Program<'info, System>,
    amount: u64,
) -> Result<()> {
    transfer(
        CpiContext::new(
            system_program.key(),
            Transfer { from: from.to_account_info(), to: to.clone() },
        ),
        amount,
    )
}

fn vault_pay<'info>(
    vault: &SystemAccount<'info>,
    to: &AccountInfo<'info>,
    system_program: &Program<'info, System>,
    seeds: &[&[&[u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    transfer(
        CpiContext::new_with_signer(
            system_program.key(),
            Transfer { from: vault.to_account_info(), to: to.clone() },
            seeds,
        ),
        amount,
    )
}

/// Close a program-owned account, sending its lamports to `to`.
fn close_raw<'info>(acc: &AccountInfo<'info>, to: &AccountInfo<'info>) -> Result<()> {
    let lamports = acc.lamports();
    **to.try_borrow_mut_lamports()? += lamports;
    **acc.try_borrow_mut_lamports()? = 0;
    acc.assign(&anchor_lang::system_program::ID);
    acc.resize(0)?;
    Ok(())
}

pub fn seat_pda(lobby_id: u64, player: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[SEAT_SEED, &lobby_id.to_le_bytes(), player.as_ref()], &crate::ID).0
}

fn request_vrf<'info>(
    ctx: &Context<'info, RequestVrf<'info>>,
    disc: Vec<u8>,
    client_seed: u8,
) -> Result<()> {
    request_vrf_parts(ctx.accounts, ctx.remaining_accounts, disc, client_seed)
}

fn request_vrf_parts<'info>(
    accs: &RequestVrf<'info>,
    seats: &[AccountInfo<'info>],
    disc: Vec<u8>,
    client_seed: u8,
) -> Result<()> {
    let lobby = &accs.lobby;
    require!(seats.len() == lobby.n as usize, RugError::WrongSeatAccounts);
    let mut metas = vec![SerializableAccountMeta {
        pubkey: lobby.key(),
        is_signer: false,
        is_writable: true,
    }];
    for (i, s) in seats.iter().enumerate() {
        require_keys_eq!(s.key(), seat_pda(lobby.lobby_id, &lobby.players[i]), RugError::WrongSeatAccounts);
        metas.push(SerializableAccountMeta { pubkey: s.key(), is_signer: false, is_writable: true });
    }
    let mut seed = [client_seed; 32];
    seed[..8].copy_from_slice(&lobby.lobby_id.to_le_bytes());
    seed[8] = lobby.round;
    let ix = create_request_scoped_randomness_ix(RequestRandomnessParams {
        payer: accs.payer.key(),
        oracle_queue: accs.oracle_queue.key(),
        callback_program_id: crate::ID,
        callback_discriminator: disc,
        caller_seed: seed,
        accounts_metas: Some(metas),
        ..Default::default()
    });
    accs.invoke_signed_vrf(&accs.payer.to_account_info(), &ix)?;
    Ok(())
}

fn load_seats<'info>(lobby: &Lobby, accs: &[AccountInfo<'info>]) -> Result<Vec<Seat>> {
    require!(accs.len() == lobby.n as usize, RugError::WrongSeatAccounts);
    accs.iter()
        .enumerate()
        .map(|(i, a)| {
            require_keys_eq!(a.key(), seat_pda(lobby.lobby_id, &lobby.players[i]), RugError::WrongSeatAccounts);
            require_keys_eq!(*a.owner, crate::ID, RugError::WrongSeatAccounts);
            let data = a.try_borrow_data()?;
            Ok(Seat::try_deserialize(&mut &data[..])?)
        })
        .collect()
}

fn store_seats<'info>(seats: &[Seat], accs: &[AccountInfo<'info>]) -> Result<()> {
    for (s, a) in seats.iter().zip(accs) {
        let mut data = a.try_borrow_mut_data()?;
        let mut w: &mut [u8] = &mut data[..];
        s.try_serialize(&mut w)?;
    }
    Ok(())
}

fn open_round(lobby: &mut Lobby) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    lobby.phase = phase::VOTING;
    lobby.updated_at = now;
    lobby.voted = 0;
    lobby.panic = 0;
    lobby.vote_open = now + lobby.discuss_secs as i64;
    lobby.vote_close = lobby.vote_open + lobby.vote_secs as i64;
    Ok(())
}

fn finish(lobby: &mut Lobby, seats: &[Seat], w: u8) {
    lobby.winner = w;
    if let Ok(c) = Clock::get() {
        lobby.updated_at = c.unix_timestamp;
    }
    lobby.phase = phase::ENDED;
    for (i, s) in seats.iter().enumerate() {
        lobby.roles[i] = s.role;
    }
}

/// One random alive holder learns "X is NOT the dev" (X alive, not the dev,
/// not themselves). The dev gets a fake hint of the same shape.
fn give_hints(lobby: &Lobby, seats: &mut [Seat], rng: &mut Rng) {
    let n = lobby.n as usize;
    for s in seats.iter_mut() {
        s.hint = NONE;
    }
    let dev = seats.iter().position(|s| s.role == role::DEV).unwrap();
    let holders: Vec<usize> = (0..n).filter(|&i| i != dev && lobby.is_alive(i as u8)).collect();
    if holders.is_empty() {
        return;
    }
    let r = holders[rng.below(holders.len() as u64) as usize];
    let pool: Vec<usize> = holders.iter().copied().filter(|&i| i != r).collect();
    if !pool.is_empty() {
        seats[r].hint = pool[rng.below(pool.len() as u64) as usize] as u8;
        seats[r].hint_round = lobby.round;
    }
    seats[dev].hint = holders[rng.below(holders.len() as u64) as usize] as u8;
    seats[dev].hint_round = lobby.round;
}

/// Deterministic stream over the 32 VRF bytes (splitmix64 over 4 lanes).
struct Rng {
    state: u64,
}
impl Rng {
    fn new(seed: [u8; 32]) -> Self {
        let mut state = 0u64;
        for c in seed.chunks(8) {
            state ^= u64::from_le_bytes(c.try_into().unwrap());
            state = state.rotate_left(17).wrapping_mul(0x9E37_79B9_7F4A_7C15);
        }
        Self { state }
    }
    fn below(&mut self, n: u64) -> u64 {
        self.state = self.state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        (z ^ (z >> 31)) % n.max(1)
    }
}

// ───────────────────────────── accounts ─────────────────────────────

#[derive(Accounts)]
#[instruction(lobby_id: u64, stake: u64, discuss_secs: u16, vote_secs: u16, burner_key: Pubkey)]
pub struct Join<'info> {
    #[account(
        init_if_needed,
        payer = player,
        space = 8 + Lobby::INIT_SPACE,
        seeds = [LOBBY_SEED, &lobby_id.to_le_bytes()],
        bump
    )]
    pub lobby: Account<'info, Lobby>,
    #[account(
        init,
        payer = player,
        space = 8 + Seat::INIT_SPACE,
        seeds = [SEAT_SEED, &lobby_id.to_le_bytes(), player.key().as_ref()],
        bump
    )]
    pub seat: Account<'info, Seat>,
    #[account(mut, seeds = [VAULT_SEED, &lobby_id.to_le_bytes()], bump)]
    pub vault: SystemAccount<'info>,
    /// CHECK: the player's burner (session) key, topped up for ER fees.
    #[account(mut, address = burner_key)]
    pub burner: UncheckedAccount<'info>,
    #[account(mut)]
    pub player: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Cancel<'info> {
    #[account(mut, seeds = [LOBBY_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub lobby: Account<'info, Lobby>,
    /// The host's seat, so the host's burner key may cancel too.
    #[account(seeds = [SEAT_SEED, &lobby.lobby_id.to_le_bytes(), lobby.host.as_ref()], bump)]
    pub host_seat: Account<'info, Seat>,
    pub signer: Signer<'info>,
}

#[derive(Accounts)]
pub struct Abort<'info> {
    #[account(mut, seeds = [LOBBY_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub lobby: Account<'info, Lobby>,
    pub signer: Signer<'info>,
}

#[derive(Accounts)]
pub struct CloseGame<'info> {
    #[account(mut, close = host, seeds = [LOBBY_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub lobby: Account<'info, Lobby>,
    /// CHECK: receives the lobby rent; must be the host
    #[account(mut, address = lobby.host)]
    pub host: UncheckedAccount<'info>,
    pub signer: Signer<'info>,
}

#[derive(Accounts)]
pub struct Start<'info> {
    #[account(mut, seeds = [LOBBY_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub lobby: Account<'info, Lobby>,
    pub host: Signer<'info>,
}

#[delegate]
#[derive(Accounts)]
pub struct DelegatePda<'info> {
    /// CHECK: the lobby or seat PDA to delegate (seeds from `account_type`)
    #[account(mut, del)]
    pub pda: UncheckedAccount<'info>,
    /// CHECK: the game's lobby PDA (same as `pda` when delegating the lobby);
    /// key, owner and discriminator are checked in the handler
    pub lobby: UncheckedAccount<'info>,
    pub payer: Signer<'info>,
    /// CHECK: the ER validator to delegate to
    pub validator: Option<UncheckedAccount<'info>>,
}

#[derive(Accounts)]
pub struct InitPermission<'info> {
    /// CHECK: delegated lobby/seat PDA, verified against `account_type` seeds
    #[account(mut)]
    pub permissioned_account: UncheckedAccount<'info>,
    /// CHECK: verified by the permission program
    #[account(mut)]
    pub permission: UncheckedAccount<'info>,
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: permission program
    #[account(address = PERMISSION_PROGRAM_ID)]
    pub permission_program: UncheckedAccount<'info>,
    /// CHECK: ephemeral vault
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub ephemeral_vault: UncheckedAccount<'info>,
    /// CHECK: magic program
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
}

#[vrf]
#[derive(Accounts)]
pub struct RequestVrf<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [LOBBY_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub lobby: Account<'info, Lobby>,
    /// CHECK: validated by the VRF program
    #[account(mut)]
    pub oracle_queue: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Vote<'info> {
    pub vrf: RequestVrf<'info>,
    /// The wallet or its burner key.
    pub signer: Signer<'info>,
    #[account(mut, seeds = [SEAT_SEED, &vrf.lobby.lobby_id.to_le_bytes(), seat.player.as_ref()], bump)]
    pub seat: Account<'info, Seat>,
}

#[derive(Accounts)]
pub struct SetLook<'info> {
    #[account(mut, seeds = [LOBBY_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub lobby: Account<'info, Lobby>,
    #[account(seeds = [SEAT_SEED, &lobby.lobby_id.to_le_bytes(), seat.player.as_ref()], bump)]
    pub seat: Account<'info, Seat>,
    pub signer: Signer<'info>,
}

#[derive(Accounts)]
pub struct Panic<'info> {
    #[account(mut, seeds = [LOBBY_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub lobby: Account<'info, Lobby>,
    #[account(seeds = [SEAT_SEED, &lobby.lobby_id.to_le_bytes(), seat.player.as_ref()], bump)]
    pub seat: Account<'info, Seat>,
    pub signer: Signer<'info>,
}

#[vrf_callback]
#[derive(Accounts)]
pub struct VrfCallback<'info> {
    #[account(mut)]
    pub lobby: Account<'info, Lobby>,
}

#[commit]
#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [LOBBY_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub lobby: Account<'info, Lobby>,
}

#[derive(Accounts)]
pub struct Payout<'info> {
    #[account(mut, seeds = [LOBBY_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub lobby: Account<'info, Lobby>,
    #[account(mut, seeds = [VAULT_SEED, &lobby.lobby_id.to_le_bytes()], bump)]
    pub vault: SystemAccount<'info>,
    /// CHECK: fixed fee recipient
    #[account(mut, address = FEE_WALLET)]
    pub fee_wallet: UncheckedAccount<'info>,
    pub payer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

// ───────────────────────────── state ─────────────────────────────

#[account]
#[derive(InitSpace)]
pub struct Lobby {
    pub lobby_id: u64,
    pub host: Pubkey,
    pub stake: u64,
    pub discuss_secs: u16,
    pub vote_secs: u16,
    pub players: [Pubkey; MAX_PLAYERS],
    pub n: u8,
    /// bitmask of alive seats
    pub alive: u8,
    /// bitmask of seats that voted this round (who, never whom)
    pub voted: u8,
    pub round: u8,
    pub phase: u8,
    pub vote_open: i64,
    pub vote_close: i64,
    /// votes of the last resolved round, revealed all at once
    pub last_votes: [u8; MAX_PLAYERS],
    pub last_eliminated: u8,
    /// revealed roles: eliminated players as they go, everyone at the end
    pub roles: [u8; MAX_PLAYERS],
    pub winner: u8,
    /// cosmetic: color (low 4 bits) + accessory (high 4 bits) per seat
    pub looks: [u8; MAX_PLAYERS],
    /// cosmetic: utf-8 nickname per seat (zero padded)
    pub names: [[u8; 12]; MAX_PLAYERS],
    /// bitmask of alive seats that hit PANIC SELL this round
    pub panic: u8,
    pub created_at: i64,
    /// last phase change; drives cancel/abort/close timeouts
    pub updated_at: i64,
}

impl Lobby {
    pub fn is_alive(&self, i: u8) -> bool {
        i < 8 && self.alive & (1 << i) != 0
    }
    fn is_winner(&self, i: usize) -> bool {
        match self.winner {
            winner::DEV => self.roles[i] == role::DEV,
            winner::HOLDERS => self.roles[i] == role::HOLDER && self.is_alive(i as u8),
            _ => false,
        }
    }
    fn require_player(&self, who: &Pubkey, seats: &[AccountInfo]) -> Result<()> {
        if self.players[..self.n as usize].contains(who) {
            return Ok(());
        }
        // burner keys count too; only real seats of this lobby
        for (i, a) in seats.iter().enumerate().take(self.n as usize) {
            if a.key() != seat_pda(self.lobby_id, &self.players[i]) || *a.owner != crate::ID {
                continue;
            }
            let data = a.try_borrow_data()?;
            if let Ok(s) = Seat::try_deserialize(&mut &data[..]) {
                if s.burner == *who {
                    return Ok(());
                }
            }
        }
        err!(RugError::NotAPlayer)
    }
}

#[account]
#[derive(InitSpace)]
pub struct Seat {
    pub lobby_id: u64,
    pub player: Pubkey,
    pub burner: Pubkey,
    pub index: u8,
    pub role: u8,
    pub vote: u8,
    /// "player <hint> is NOT the dev" (the dev's hint is fake)
    pub hint: u8,
    pub hint_round: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub enum AccountType {
    Lobby { lobby_id: u64 },
    Seat { lobby_id: u64, player: Pubkey },
}
impl AccountType {
    fn seeds(&self) -> Vec<Vec<u8>> {
        match self {
            AccountType::Lobby { lobby_id } => vec![LOBBY_SEED.to_vec(), lobby_id.to_le_bytes().to_vec()],
            AccountType::Seat { lobby_id, player } => vec![
                SEAT_SEED.to_vec(),
                lobby_id.to_le_bytes().to_vec(),
                player.to_bytes().to_vec(),
            ],
        }
    }
}

#[event]
pub struct Joined {
    pub lobby_id: u64,
    pub player: Pubkey,
    pub index: u8,
}
#[event]
pub struct RolesAssigned {
    pub lobby_id: u64,
}
#[event]
pub struct RoundResolved {
    pub lobby_id: u64,
    pub eliminated: u8,
    pub winner: u8,
}
#[event]
pub struct PaidOut {
    pub lobby_id: u64,
    pub share: u64,
    pub winners: u8,
    pub fee: u64,
}

#[error_code]
pub enum RugError {
    #[msg("Wrong game phase for this action")]
    WrongPhase,
    #[msg("Lobby is full")]
    LobbyFull,
    #[msg("Already in this lobby")]
    AlreadyJoined,
    #[msg("Only the host can do this")]
    NotHost,
    #[msg("Need at least 5 players")]
    NotEnoughPlayers,
    #[msg("Not a player in this lobby")]
    NotAPlayer,
    #[msg("Not your seat")]
    NotYourSeat,
    #[msg("Voting has not opened yet")]
    VotingNotOpen,
    #[msg("You were eliminated")]
    Eliminated,
    #[msg("Invalid vote target")]
    BadTarget,
    #[msg("Vote deadline has not passed")]
    TooEarly,
    #[msg("Seat accounts missing or out of order")]
    WrongSeatAccounts,
    #[msg("Player accounts missing or out of order")]
    WrongPlayerAccounts,
    #[msg("Account does not match seeds")]
    BadSeeds,
    #[msg("Stake does not match the lobby's stake")]
    StakeMismatch,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Stake must be 0 (free) or at least 0.001 SOL")]
    StakeTooSmall,
    #[msg("Games may only be delegated to the MagicBlock TEE validator")]
    BadValidator,
    #[msg("Every seat needs its private permission before roles are dealt")]
    PermissionMissing,
}
