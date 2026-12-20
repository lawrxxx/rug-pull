//! Full Rug Pull games with 5 bots on MagicSVM (base layer + private ER + VRF).

use {
    anchor_lang::{prelude::*, system_program, AccountDeserialize, InstructionData, ToAccountMetas},
    ephemeral_rollups_sdk::{
        access_control::structs::EphemeralPermission,
        consts::{EPHEMERAL_VAULT_ID, MAGIC_CONTEXT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID},
        vrf::consts::{DEFAULT_EPHEMERAL_QUEUE, VRF_PROGRAM_ID},
    },
    magicsvm::{MagicSVM, TransactionTarget},
    rug_pull::{accounts, instruction, phase, role, winner, AccountType, Lobby, Seat, CLOSE_GRACE_SECS, FEE_WALLET, LOBBY_SEED, LOBBY_TIMEOUT_SECS, MAX_ROUNDS, SEAT_SEED, STUCK_SECS, VAULT_SEED},
    solana_instruction::Instruction,
    solana_keypair::Keypair,
    solana_native_token::LAMPORTS_PER_SOL,
    solana_signer::Signer,
    test_utils::{
        as_address, as_pubkey, client_ix, delegate_buffer_pda_from_delegated_account_and_owner_program,
        delegation_metadata_pda_from_delegated_account, delegation_record_pda_from_delegated_account,
        send_ixs, sign_tx, DelegationProgram, MagicProgram,
    },
};

const STAKE: u64 = LAMPORTS_PER_SOL / 10;
const SLOT_HASHES: Pubkey = pubkey!("SysvarS1otHashes111111111111111111111111111");

struct Bot {
    wallet: Keypair,
    burner: Keypair,
}
impl Bot {
    fn key(&self) -> Pubkey {
        as_pubkey(&self.wallet.pubkey())
    }
    fn burner_key(&self) -> Pubkey {
        as_pubkey(&self.burner.pubkey())
    }
}

struct Game {
    svm: MagicSVM,
    id: u64,
    bots: Vec<Bot>,
    validator: Pubkey,
    seed: u8,
}

fn pid() -> Pubkey {
    rug_pull::ID
}
fn ix(data: impl InstructionData, accs: impl ToAccountMetas) -> Instruction {
    client_ix(as_address(pid()), data, accs)
}
fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &pid()).0
}

impl Game {
    fn new(id: u64, n: usize, stake: u64) -> Self {
        let mut svm = MagicSVM::new();
        let so = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/rug_pull.so");
        svm.add_program_from_file(as_address(pid()), so).expect("load program");
        let validator = as_pubkey(&svm.validator_identity());
        let bots: Vec<Bot> = (0..n).map(|_| Bot { wallet: Keypair::new(), burner: Keypair::new() }).collect();
        for b in &bots {
            svm.airdrop(&b.wallet.pubkey(), 2 * LAMPORTS_PER_SOL).unwrap();
        }
        svm.airdrop(&as_address(FEE_WALLET), LAMPORTS_PER_SOL).unwrap();
        let mut g = Game { svm, id, bots, validator, seed: 0 };
        for i in 0..n {
            g.join(i, stake);
        }
        g
    }

    fn lobby(&self) -> Pubkey {
        pda(&[LOBBY_SEED, &self.id.to_le_bytes()])
    }
    fn vault(&self) -> Pubkey {
        pda(&[VAULT_SEED, &self.id.to_le_bytes()])
    }
    fn seat(&self, i: usize) -> Pubkey {
        pda(&[SEAT_SEED, &self.id.to_le_bytes(), self.bots[i].key().as_ref()])
    }
    fn seat_metas(&self) -> Vec<AccountMeta> {
        (0..self.bots.len()).map(|i| AccountMeta::new(self.seat(i), false)).collect()
    }

    /// Like `send` but returns whether it succeeded (for negative tests).
    fn try_send(&mut self, target: TransactionTarget, signers: &[&Keypair], ixs: Vec<Instruction>) -> bool {
        let tx = sign_tx(signers, &ixs, self.svm.latest_blockhash_for(target));
        let res = self.svm.send_transaction_to(target, tx);
        if let Err(f) = &res {
            println!("tx failed: {:?}\n{:#?}", f.err, f.meta.logs);
        }
        let ok = res.is_ok();
        self.svm.expire_blockhash_for(target);
        ok
    }

    fn add_bot(&mut self) -> usize {
        let b = Bot { wallet: Keypair::new(), burner: Keypair::new() };
        self.svm.airdrop(&b.wallet.pubkey(), 2 * LAMPORTS_PER_SOL).unwrap();
        self.bots.push(b);
        self.bots.len() - 1
    }

    fn join_ix(&self, i: usize, stake: u64) -> Instruction {
        let b = &self.bots[i];
        ix(
            instruction::Join { lobby_id: self.id, stake, discuss_secs: 5, vote_secs: 5, burner_key: b.burner_key() },
            accounts::Join {
                lobby: self.lobby(),
                seat: self.seat(i),
                vault: self.vault(),
                burner: b.burner_key(),
                player: b.key(),
                system_program: system_program::ID,
            },
        )
    }

    /// `cancel` signed by bot `by`'s burner. Returns success.
    fn cancel(&mut self, by: usize) -> bool {
        let burner = self.bots[by].burner.insecure_clone();
        let c = ix(
            instruction::Cancel {},
            accounts::Cancel { lobby: self.lobby(), host_seat: self.seat(0), signer: self.bots[by].burner_key() },
        );
        self.try_send(TransactionTarget::Base, &[&burner], vec![c])
    }

    fn abort(&mut self, by: usize) -> bool {
        let burner = self.bots[by].burner.insecure_clone();
        let a = ix(instruction::Abort {}, accounts::Abort { lobby: self.lobby(), signer: self.bots[by].burner_key() });
        self.try_send(TransactionTarget::Ephemeral, &[&burner], vec![a])
    }

    fn resolve(&mut self) {
        self.seed = self.seed.wrapping_add(1);
        let burner = self.bots[0].burner.insecure_clone();
        let metas = [self.vrf_accounts(self.bots[0].burner_key()).to_account_metas(None), self.seat_metas()].concat();
        let r = client_ix(as_address(pid()), instruction::Resolve { client_seed: self.seed }, RawMetas(metas));
        self.send(TransactionTarget::Ephemeral, &[&burner], vec![r], "resolve");
        self.fulfill();
    }

    fn payout(&mut self) -> Vec<i64> {
        let before: Vec<u64> = self.bots.iter().map(|b| self.svm.get_account(&b.wallet.pubkey()).map_or(0, |a| a.lamports)).collect();
        let w = self.bots[1].wallet.insecure_clone();
        let players: Vec<AccountMeta> = self.bots.iter().map(|b| AccountMeta::new(b.key(), false)).collect();
        let payout = client_ix(
            as_address(pid()),
            instruction::Payout {},
            RawMetas(
                [
                    accounts::Payout {
                        lobby: self.lobby(),
                        vault: self.vault(),
                        fee_wallet: FEE_WALLET,
                        payer: self.bots[1].key(),
                        system_program: system_program::ID,
                    }
                    .to_account_metas(None),
                    players,
                ]
                .concat(),
            ),
        );
        self.send(TransactionTarget::Base, &[&w], vec![payout], "payout");
        assert_eq!(self.read_lobby(TransactionTarget::Base).phase, phase::PAID);
        self.bots
            .iter()
            .enumerate()
            .map(|(i, b)| self.svm.get_account(&b.wallet.pubkey()).map_or(0, |a| a.lamports) as i64 - before[i] as i64)
            .collect()
    }

    fn close_game(&mut self) -> bool {
        let burner = self.bots[2].burner.insecure_clone();
        let pairs: Vec<AccountMeta> = (0..self.bots.len())
            .flat_map(|i| [AccountMeta::new(self.seat(i), false), AccountMeta::new(self.bots[i].key(), false)])
            .collect();
        let c = client_ix(
            as_address(pid()),
            instruction::CloseGame {},
            RawMetas(
                [
                    accounts::CloseGame { lobby: self.lobby(), host: self.bots[0].key(), signer: self.bots[2].burner_key() }
                        .to_account_metas(None),
                    pairs,
                ]
                .concat(),
            ),
        );
        self.try_send(TransactionTarget::Base, &[&burner], vec![c])
    }

    fn send(&mut self, target: TransactionTarget, signers: &[&Keypair], ixs: Vec<Instruction>, label: &str) {
        send_ixs(&mut self.svm, target, signers, &ixs, label);
    }

    fn read_lobby(&self, target: TransactionTarget) -> Lobby {
        let acc = self.svm.get_account_for(target, &as_address(self.lobby())).expect("lobby");
        Lobby::try_deserialize(&mut &acc.data[..]).unwrap()
    }

    /// Read a seat as `viewer` (None = anonymous). Returns None if hidden.
    fn read_seat(&mut self, i: usize, viewer: Option<Pubkey>) -> Option<Seat> {
        self.svm.set_authorized_user(viewer.map(as_address));
        let acc = self.svm.get_account_for(TransactionTarget::Ephemeral, &as_address(self.seat(i)));
        self.svm.set_authorized_user(None);
        acc.map(|a| Seat::try_deserialize(&mut &a.data[..]).unwrap())
    }

    fn join(&mut self, i: usize, stake: u64) {
        let join = self.join_ix(i, stake);
        let w = self.bots[i].wallet.insecure_clone();
        self.send(TransactionTarget::Base, &[&w], vec![join], "join");
    }

    fn delegate_ix(&self, pda_addr: Pubkey, payer: Pubkey, account_type: AccountType) -> Instruction {
        self.delegate_ix_to(pda_addr, payer, account_type, self.validator)
    }

    fn delegate_ix_to(&self, pda_addr: Pubkey, payer: Pubkey, account_type: AccountType, validator: Pubkey) -> Instruction {
        ix(
            instruction::DelegatePda { account_type },
            accounts::DelegatePda {
                buffer_pda: delegate_buffer_pda_from_delegated_account_and_owner_program(&pda_addr, &pid()),
                delegation_record_pda: delegation_record_pda_from_delegated_account(&pda_addr),
                delegation_metadata_pda: delegation_metadata_pda_from_delegated_account(&pda_addr),
                pda: pda_addr,
                lobby: self.lobby(),
                payer,
                validator: Some(validator),
                owner_program: pid(),
                delegation_program: DelegationProgram::id(),
                system_program: system_program::ID,
            },
        )
    }

    fn permission_ix(&self, account: Pubkey, payer: Pubkey, account_type: AccountType) -> Instruction {
        ix(
            instruction::InitPermission { account_type },
            accounts::InitPermission {
                permissioned_account: account,
                permission: EphemeralPermission::find_pda(&account).0,
                payer,
                permission_program: PERMISSION_PROGRAM_ID,
                ephemeral_vault: EPHEMERAL_VAULT_ID,
                magic_program: MAGIC_PROGRAM_ID,
            },
        )
    }

    fn vrf_accounts(&self, payer: Pubkey) -> accounts::RequestVrf {
        accounts::RequestVrf {
            payer,
            lobby: self.lobby(),
            oracle_queue: DEFAULT_EPHEMERAL_QUEUE,
            program_identity: pda(&[b"identity"]),
            vrf_program: VRF_PROGRAM_ID,
            slot_hashes: SLOT_HASHES,
            system_program: system_program::ID,
        }
    }

    fn perm_metas(&self) -> Vec<AccountMeta> {
        (0..self.bots.len()).map(|i| AccountMeta::new_readonly(EphemeralPermission::find_pda(&self.seat(i)).0, false)).collect()
    }

    fn begin_ix(&self, by: usize, with_perms: bool) -> Instruction {
        let mut metas = [self.vrf_accounts(self.bots[by].burner_key()).to_account_metas(None), self.seat_metas()].concat();
        if with_perms {
            metas.extend(self.perm_metas());
        }
        client_ix(as_address(pid()), instruction::Begin { client_seed: 7 }, RawMetas(metas))
    }

    /// Host starts and delegates lobby + every seat (no permissions yet).
    fn start_and_delegate(&mut self) {
        let host = self.bots[0].wallet.insecure_clone();
        let hk = self.bots[0].key();
        let start = ix(instruction::Start {}, accounts::Start { lobby: self.lobby(), host: hk });
        let dl = self.delegate_ix(self.lobby(), hk, AccountType::Lobby { lobby_id: self.id });
        self.send(TransactionTarget::Base, &[&host], vec![start, dl], "start + delegate lobby");
        for i in 0..self.bots.len() {
            let ds = self.delegate_ix(self.seat(i), hk, AccountType::Seat { lobby_id: self.id, player: self.bots[i].key() });
            self.send(TransactionTarget::Base, &[&host], vec![ds], "delegate seat");
        }
    }

    /// Host starts, everything is delegated, permissions are set, VRF assigns roles.
    fn start(&mut self) {
        let host = self.bots[0].wallet.insecure_clone();
        let hk = self.bots[0].key();
        let start = ix(instruction::Start {}, accounts::Start { lobby: self.lobby(), host: hk });
        let dl = self.delegate_ix(self.lobby(), hk, AccountType::Lobby { lobby_id: self.id });
        self.send(TransactionTarget::Base, &[&host], vec![start, dl], "start + delegate lobby");
        for i in 0..self.bots.len() {
            let ds = self.delegate_ix(self.seat(i), hk, AccountType::Seat { lobby_id: self.id, player: self.bots[i].key() });
            self.send(TransactionTarget::Base, &[&host], vec![ds], "delegate seat");
        }
        let mut perms = vec![self.permission_ix(self.lobby(), hk, AccountType::Lobby { lobby_id: self.id })];
        for i in 0..self.bots.len() {
            perms.push(self.permission_ix(self.seat(i), hk, AccountType::Seat { lobby_id: self.id, player: self.bots[i].key() }));
        }
        self.send(TransactionTarget::Ephemeral, &[&host], perms, "init permissions");

        let burner = self.bots[0].burner.insecure_clone();
        let begin = self.begin_ix(0, true);
        self.send(TransactionTarget::Ephemeral, &[&burner], vec![begin], "begin (VRF request)");
        self.fulfill();
        assert_eq!(self.read_lobby(TransactionTarget::Ephemeral).phase, phase::VOTING);
    }

    fn fulfill(&mut self) {
        let slot = self.svm.get_sysvar::<Clock>().slot;
        for r in self.svm.warp_to_slot(slot + 1) {
            if let Err(f) = r {
                panic!("vrf callback failed: {:?}\n{:#?}", f.err, f.meta.logs);
            }
        }
    }

    fn advance_secs(&mut self, secs: i64) {
        let mut clock = self.svm.get_sysvar::<Clock>();
        clock.unix_timestamp += secs;
        self.svm.set_sysvar(&clock);
    }

    fn vote(&mut self, voter: usize, target: u8) {
        self.seed = self.seed.wrapping_add(1);
        let burner = self.bots[voter].burner.insecure_clone();
        let bk = self.bots[voter].burner_key();
        let metas: Vec<AccountMeta> = [
            accounts::Vote { vrf: self.vrf_accounts(bk), signer: bk, seat: self.seat(voter) }.to_account_metas(None),
            self.seat_metas(),
        ]
        .concat();
        let v = client_ix(as_address(pid()), instruction::Vote { target }, RawMetas(metas));
        self.send(TransactionTarget::Ephemeral, &[&burner], vec![v], "vote");
    }

    /// Every alive bot votes for `pick(voter)`; returns the eliminated seat.
    fn round(&mut self, pick: impl Fn(usize) -> u8) -> u8 {
        let lobby = self.read_lobby(TransactionTarget::Ephemeral);
        self.advance_secs(lobby.discuss_secs as i64 + 1);
        for i in 0..self.bots.len() {
            if lobby.is_alive(i as u8) {
                self.vote(i, pick(i));
            }
        }
        self.fulfill();
        let after = self.read_lobby(TransactionTarget::Ephemeral);
        println!("round {} -> eliminated seat {} (role {})", lobby.round, after.last_eliminated, after.roles[after.last_eliminated as usize]);
        after.last_eliminated
    }

    fn dev(&mut self) -> usize {
        (0..self.bots.len())
            .find(|&i| {
                let viewer = Some(self.bots[i].key());
                self.read_seat(i, viewer).unwrap().role == role::DEV
            })
            .unwrap()
    }

    fn settle_and_pay(&mut self) -> Vec<i64> {
        let payer = self.bots[1].burner.insecure_clone();
        let settle = client_ix(
            as_address(pid()),
            instruction::Settle {},
            RawMetas(
                [
                    accounts::Settle {
                        payer: self.bots[1].burner_key(),
                        lobby: self.lobby(),
                        magic_program: MagicProgram::id(),
                        magic_context: MAGIC_CONTEXT_ID,
                    }
                    .to_account_metas(None),
                    self.seat_metas(),
                ]
                .concat(),
            ),
        );
        self.send(TransactionTarget::Ephemeral, &[&payer], vec![settle], "settle");
        // MagicSVM keeps delegation metadata after undelegating (the real
        // delegation program closes it), so a later base write would
        // re-delegate the account. Drop it, as the chain would.
        let pdas: Vec<Pubkey> = [self.lobby()].into_iter().chain((0..self.bots.len()).map(|i| self.seat(i))).collect();
        for a in pdas {
            let m = delegation_metadata_pda_from_delegated_account(&a);
            self.svm.set_account(as_address(m), Default::default()).unwrap();
        }
        let base = self.read_lobby(TransactionTarget::Base);
        assert_eq!(base.phase, phase::SETTLED, "lobby committed back to base");

        self.payout()
    }
}

/// Lets us pass a pre-built AccountMeta list to `client_ix`.
struct RawMetas(Vec<AccountMeta>);
impl ToAccountMetas for RawMetas {
    fn to_account_metas(&self, _: Option<bool>) -> Vec<AccountMeta> {
        self.0.clone()
    }
}

#[test]
fn holders_catch_the_dev() {
    let mut g = Game::new(42, 5, STAKE);
    g.start();

    // Roles are private: nobody anonymous can read a seat; each player reads only their own.
    assert!(g.read_seat(0, None).is_none(), "seat must be hidden from anonymous readers");
    let k1 = Some(g.bots[1].key());
    assert!(g.read_seat(0, k1).is_none(), "seat 0 must be hidden from player 1");
    let dev = g.dev();
    println!("dev is seat {dev}");
    let hinted: Vec<usize> = (0..5).filter(|&i| { let v = Some(g.bots[i].key()); g.read_seat(i, v).unwrap().hint != 255 }).collect();
    assert_eq!(hinted.len(), 2, "one holder + the dev get a hint");

    // Round 1: everybody piles on one holder (that holder votes the dev).
    let scapegoat = ((dev + 1) % 5) as u8;
    let out = g.round(|i| if i as u8 == scapegoat { dev as u8 } else { scapegoat });
    assert_eq!(out, scapegoat);
    assert_eq!(g.read_lobby(TransactionTarget::Ephemeral).roles[out as usize], role::HOLDER);

    // Round 2: everyone votes the dev (dev votes someone else).
    let other = ((dev + 2) % 5) as u8;
    let out = g.round(|i| if i == dev { other } else { dev as u8 });
    assert_eq!(out as usize, dev);
    let lobby = g.read_lobby(TransactionTarget::Ephemeral);
    assert_eq!(lobby.winner, winner::HOLDERS);
    assert_eq!(lobby.phase, phase::ENDED);

    let delta = g.settle_and_pay();
    let pot = STAKE * 5;
    let share = (pot - pot * 5 / 100) / 3;
    for i in 0..5 {
        let expected = if i == dev || i as u8 == scapegoat { 0 } else { share as i64 };
        // payer (bot 1) also paid the tx fee
        assert!((delta[i] - expected).abs() < 20_000, "seat {i}: got {} want {}", delta[i], expected);
    }
}

#[test]
fn dev_rugs_the_table() {
    let mut g = Game::new(7, 5, STAKE);
    g.start();
    let dev = g.dev();
    // Holders keep voting each other out until only the dev + 1 holder remain.
    for _ in 0..3 {
        let lobby = g.read_lobby(TransactionTarget::Ephemeral);
        let victim = (0..5u8).find(|&i| lobby.is_alive(i) && i as usize != dev).unwrap();
        let alt = (0..5u8).find(|&i| lobby.is_alive(i) && i != victim).unwrap();
        g.round(|i| if i as u8 == victim { alt } else { victim });
    }
    let lobby = g.read_lobby(TransactionTarget::Ephemeral);
    assert_eq!(lobby.winner, winner::DEV);
    let delta = g.settle_and_pay();
    let pot = STAKE * 5;
    assert!((delta[dev] - (pot - pot * 5 / 100) as i64).abs() < 20_000);
}

#[test]
fn free_mode_pays_nothing() {
    let mut g = Game::new(9, 5, 0);
    g.start();
    let dev = g.dev();
    let out = g.round(|i| if i == dev { ((dev + 1) % 5) as u8 } else { dev as u8 });
    assert_eq!(out as usize, dev);
    let delta = g.settle_and_pay();
    assert!(delta.iter().all(|d| d.abs() < 20_000));
}

#[test]
fn joiner_cannot_be_charged_a_different_stake() {
    let mut g = Game::new(11, 5, STAKE);
    let i = g.add_bot();
    let w = g.bots[i].wallet.insecure_clone();
    let cheap = g.join_ix(i, STAKE / 2);
    assert!(!g.try_send(TransactionTarget::Base, &[&w], vec![cheap]), "join with a different stake must fail");
    let ok = g.join_ix(i, STAKE);
    assert!(g.try_send(TransactionTarget::Base, &[&w], vec![ok]), "join with the lobby's stake works");
}

#[test]
fn host_cancels_open_lobby_and_everyone_is_refunded() {
    let mut g = Game::new(12, 3, STAKE);
    assert!(!g.cancel(1), "non-host cannot cancel before the timeout");
    assert!(g.cancel(0), "host's burner may cancel an open lobby");
    let l = g.read_lobby(TransactionTarget::Base);
    assert_eq!((l.phase, l.winner), (phase::SETTLED, winner::REFUND));
    let delta = g.payout();
    for (i, d) in delta.iter().enumerate() {
        assert!((d - STAKE as i64).abs() < 20_000, "seat {i} refunded: got {d}");
    }
    let i = g.add_bot();
    let w = g.bots[i].wallet.insecure_clone();
    let late = g.join_ix(i, STAKE);
    assert!(!g.try_send(TransactionTarget::Base, &[&w], vec![late]), "cannot join a cancelled lobby");
}

#[test]
fn anyone_cancels_after_lobby_timeout() {
    let mut g = Game::new(13, 4, STAKE);
    g.advance_secs(LOBBY_TIMEOUT_SECS + 1);
    assert!(g.cancel(2));
    let delta = g.payout();
    assert!(delta.iter().all(|d| (d - STAKE as i64).abs() < 20_000));
}

#[test]
fn stalled_game_aborts_with_refund() {
    let mut g = Game::new(14, 5, STAKE);
    g.start();
    assert!(!g.abort(3), "cannot abort a live round");
    let l = g.read_lobby(TransactionTarget::Ephemeral);
    let wait = l.vote_close - g.svm.get_sysvar::<Clock>().unix_timestamp + STUCK_SECS + 1;
    g.advance_secs(wait);
    assert!(g.abort(3), "anyone may abort once nobody resolved for STUCK_SECS");
    let l = g.read_lobby(TransactionTarget::Ephemeral);
    assert_eq!((l.phase, l.winner), (phase::ENDED, winner::REFUND));
    let delta = g.settle_and_pay();
    assert!(delta.iter().all(|d| (d - STAKE as i64).abs() < 20_000), "{delta:?}");
}

#[test]
fn endless_game_ends_in_refund_at_round_cap() {
    let mut g = Game::new(15, 5, STAKE);
    g.start();
    for _ in 0..MAX_ROUNDS {
        let l = g.read_lobby(TransactionTarget::Ephemeral);
        if l.phase != phase::VOTING {
            break;
        }
        g.advance_secs(l.discuss_secs as i64 + l.vote_secs as i64 + 1);
        g.resolve(); // nobody votes: nobody is eliminated
    }
    let l = g.read_lobby(TransactionTarget::Ephemeral);
    assert_eq!((l.phase, l.winner), (phase::ENDED, winner::REFUND));
    let delta = g.settle_and_pay();
    assert!(delta.iter().all(|d| (d - STAKE as i64).abs() < 20_000));
}

#[test]
fn close_game_returns_rent_after_grace() {
    let mut g = Game::new(16, 5, STAKE);
    g.start();
    let dev = g.dev();
    g.round(|i| if i == dev { ((dev + 1) % 5) as u8 } else { dev as u8 });
    g.settle_and_pay();
    assert!(!g.close_game(), "must wait out the grace period");
    g.advance_secs(CLOSE_GRACE_SECS + 1);
    let host_before = g.svm.get_account(&g.bots[0].wallet.pubkey()).unwrap().lamports;
    assert!(g.close_game());
    assert!(g.svm.get_account(&as_address(g.lobby())).map_or(true, |a| a.lamports == 0), "lobby closed");
    assert!(g.svm.get_account(&as_address(g.seat(3))).map_or(true, |a| a.lamports == 0), "seat closed");
    assert!(g.svm.get_account(&g.bots[0].wallet.pubkey()).unwrap().lamports > host_before, "host got rent back");
}


// ───────────────────────── adversarial: delegation & privacy ─────────────────────────

#[test]
fn outsider_cannot_delegate_an_open_lobby() {
    let mut g = Game::new(9001, 5, STAKE);
    let x = g.add_bot();
    let w = g.bots[x].wallet.insecure_clone();
    let d = g.delegate_ix(g.lobby(), g.bots[x].key(), AccountType::Lobby { lobby_id: g.id });
    assert!(!g.try_send(TransactionTarget::Base, &[&w], vec![d]), "griefer froze an open lobby");
    let h = g.bots[0].wallet.insecure_clone();
    let d = g.delegate_ix(g.lobby(), g.bots[0].key(), AccountType::Lobby { lobby_id: g.id });
    assert!(!g.try_send(TransactionTarget::Base, &[&h], vec![d]), "even the host cannot delegate before start");
    g.join(x, STAKE); // lobby still open
    assert_eq!(g.read_lobby(TransactionTarget::Base).n, 6);
}

#[test]
fn outsider_cannot_delegate_a_started_game() {
    let mut g = Game::new(9003, 5, STAKE);
    let host = g.bots[0].wallet.insecure_clone();
    let start = ix(instruction::Start {}, accounts::Start { lobby: g.lobby(), host: g.bots[0].key() });
    g.send(TransactionTarget::Base, &[&host], vec![start], "start");
    let x = g.add_bot();
    let w = g.bots[x].wallet.insecure_clone();
    let d = g.delegate_ix(g.seat(2), g.bots[x].key(), AccountType::Seat { lobby_id: g.id, player: g.bots[2].key() });
    assert!(!g.try_send(TransactionTarget::Base, &[&w], vec![d]), "non-player delegated someone's seat");
}

#[test]
fn game_cannot_be_delegated_to_a_public_validator() {
    let mut g = Game::new(9004, 5, STAKE);
    let host = g.bots[0].wallet.insecure_clone();
    let hk = g.bots[0].key();
    let start = ix(instruction::Start {}, accounts::Start { lobby: g.lobby(), host: hk });
    g.send(TransactionTarget::Base, &[&host], vec![start], "start");
    let public_us = pubkey!("MUS3hc9TCw4cGC12vHNoYcCGzJG1txjgQLZWVoeNHNd");
    for (addr, t) in [
        (g.lobby(), AccountType::Lobby { lobby_id: g.id }),
        (g.seat(1), AccountType::Seat { lobby_id: g.id, player: g.bots[1].key() }),
    ] {
        let d = g.delegate_ix_to(addr, hk, t, public_us);
        assert!(!g.try_send(TransactionTarget::Base, &[&host], vec![d]), "delegated to a non-TEE validator");
    }
}

#[test]
fn roles_are_never_dealt_into_public_seats() {
    let mut g = Game::new(9002, 5, STAKE);
    g.start_and_delegate();
    let b = g.bots[1].burner.insecure_clone();
    let no_perms = g.begin_ix(1, false);
    assert!(!g.try_send(TransactionTarget::Ephemeral, &[&b], vec![no_perms]), "begin without permission accounts");
    // pass the permission PDAs before they exist: still rejected
    let early = g.begin_ix(1, true);
    assert!(!g.try_send(TransactionTarget::Ephemeral, &[&b], vec![early]), "begin before permissions were created");
    assert_eq!(g.read_lobby(TransactionTarget::Ephemeral).phase, phase::STARTING);
    assert!((0..5).all(|i| g.read_seat(i, None).map_or(true, |s| s.role == role::UNKNOWN)), "no role was dealt");
}

/// Every private read, with the reason it must pass or fail.
#[test]
fn privacy_matrix() {
    let mut g = Game::new(9010, 5, STAKE);
    g.start();
    let keys: Vec<Pubkey> = g.bots.iter().map(|b| b.key()).collect();
    let burners: Vec<Pubkey> = g.bots.iter().map(|b| b.burner_key()).collect();
    println!("privacy: who can read which seat on the ER");
    for i in 0..5 {
        assert!(g.read_seat(i, Some(keys[i])).is_some(), "player {i} must read own seat");
        assert!(g.read_seat(i, Some(burners[i])).is_some(), "player {i}'s session key must read own seat");
        assert!(g.read_seat(i, None).is_none(), "anonymous read of seat {i}");
        for j in 0..5 {
            if i != j {
                assert!(g.read_seat(i, Some(keys[j])).is_none(), "player {j} read seat {i}");
                assert!(g.read_seat(i, Some(burners[j])).is_none(), "player {j}'s session key read seat {i}");
            }
        }
        println!("  seat {i}: owner+session key READ ok | 4 other players DENIED | anonymous DENIED");
    }
    // the lobby (public state) never contains an unrevealed role
    let l = g.read_lobby(TransactionTarget::Ephemeral);
    assert!(l.roles.iter().all(|&r| r == role::UNKNOWN), "public lobby leaks roles: {:?}", l.roles);

    // sealed votes: cast 3 of 5, nobody else can see them, the lobby shows only who voted
    g.advance_secs(l.discuss_secs as i64 + 1);
    for v in 0..3 {
        g.vote(v, ((v + 1) % 5) as u8);
    }
    let l = g.read_lobby(TransactionTarget::Ephemeral);
    assert_eq!(l.voted, 0b111, "lobby tracks who voted");
    assert!(l.last_votes.iter().all(|&t| t == 255), "no vote target is public before the reveal");
    assert_eq!(g.read_seat(0, Some(keys[0])).unwrap().vote, 1, "voter sees own vote");
    assert!(g.read_seat(0, Some(keys[1])).is_none(), "the target cannot see who voted for them");
    println!("  sealed votes: 3 cast, targets hidden in public state, voter-only read");

    // reveal: remaining votes flip all at once
    g.vote(3, 4);
    g.vote(4, 3);
    g.fulfill();
    let l = g.read_lobby(TransactionTarget::Ephemeral);
    assert!(l.last_votes[..5].iter().all(|&t| t != 255), "all votes revealed together: {:?}", l.last_votes);
    let out = l.last_eliminated as usize;
    assert_ne!(l.roles[out], role::UNKNOWN, "eliminated player's role is revealed");
    println!("  reveal: votes {:?} public at once, seat {out} out as role {}", &l.last_votes[..5], l.roles[out]);
}

#[test]
fn hints_reach_only_their_recipient() {
    let mut g = Game::new(9011, 5, STAKE);
    g.start();
    let keys: Vec<Pubkey> = g.bots.iter().map(|b| b.key()).collect();
    let dev = g.dev();
    let mut holder_hints = 0;
    for i in 0..5 {
        let s = g.read_seat(i, Some(keys[i])).unwrap();
        if s.hint == 255 {
            continue;
        }
        assert_ne!(s.hint as usize, i, "hint never names yourself");
        if i != dev {
            holder_hints += 1;
            assert_ne!(s.hint as usize, dev, "a holder's hint is always true");
        }
        for j in (0..5).filter(|&j| j != i) {
            assert!(g.read_seat(i, Some(keys[j])).is_none(), "player {j} read player {i}'s hint");
        }
    }
    assert_eq!(holder_hints, 1, "exactly one holder gets a true hint per round");
}

#[test]
fn eliminated_player_cannot_vote_and_votes_need_open_window() {
    let mut g = Game::new(9012, 5, STAKE);
    g.start();
    // before the discussion ends
    let b = g.bots[0].burner.insecure_clone();
    let bk = g.bots[0].burner_key();
    let mk = |g: &Game, voter: usize, signer: Pubkey, target: u8| {
        let metas = [
            accounts::Vote { vrf: g.vrf_accounts(signer), signer, seat: g.seat(voter) }.to_account_metas(None),
            g.seat_metas(),
        ]
        .concat();
        client_ix(as_address(pid()), instruction::Vote { target }, RawMetas(metas))
    };
    let early = mk(&g, 0, bk, 1);
    assert!(!g.try_send(TransactionTarget::Ephemeral, &[&b], vec![early]), "voted during discussion");
    let l = g.read_lobby(TransactionTarget::Ephemeral);
    g.advance_secs(l.discuss_secs as i64 + 1);
    // someone else's session key cannot cast my vote
    let b1 = g.bots[1].burner.insecure_clone();
    let forged = mk(&g, 0, g.bots[1].burner_key(), 2);
    assert!(!g.try_send(TransactionTarget::Ephemeral, &[&b1], vec![forged]), "voted with someone else's seat");
    let selfv = mk(&g, 0, bk, 0);
    assert!(!g.try_send(TransactionTarget::Ephemeral, &[&b], vec![selfv]), "voted for self");
    let out = g.round(|v| if v == 0 { 1 } else { 0 }) as usize;
    assert_eq!(out, 0);
    let l = g.read_lobby(TransactionTarget::Ephemeral);
    g.advance_secs(l.discuss_secs as i64 + 1);
    let ghost = mk(&g, 0, bk, 1);
    assert!(!g.try_send(TransactionTarget::Ephemeral, &[&b], vec![ghost]), "eliminated player voted");
}

#[test]
fn payout_cannot_run_twice_or_before_settlement() {
    let mut g = Game::new(9013, 5, STAKE);
    g.start();
    let dev = g.dev();
    let w = g.bots[1].wallet.insecure_clone();
    let players: Vec<AccountMeta> = g.bots.iter().map(|b| AccountMeta::new(b.key(), false)).collect();
    let p = |g: &Game, players: Vec<AccountMeta>| client_ix(
        as_address(pid()),
        instruction::Payout {},
        RawMetas([accounts::Payout { lobby: g.lobby(), vault: g.vault(), fee_wallet: FEE_WALLET, payer: g.bots[1].key(), system_program: system_program::ID }.to_account_metas(None), players].concat()),
    );
    // lobby is delegated: payout on base must fail
    let early = p(&g, players.clone());
    assert!(!g.try_send(TransactionTarget::Base, &[&w], vec![early]), "payout while game is live");
    let _ = g.round(move |v| if v == dev { ((dev + 1) % 5) as u8 } else { dev as u8 });
    let _ = g.settle_and_pay();
    let l = g.read_lobby(TransactionTarget::Base);
    assert!(l.roles[..5].iter().all(|&r| r != role::UNKNOWN), "all roles public after settlement: {:?}", l.roles);
    let again = p(&g, players.clone());
    assert!(!g.try_send(TransactionTarget::Base, &[&w], vec![again]), "paid twice");
    // a refund cannot be redirected: wrong player accounts
    let mut g2 = Game::new(9014, 5, STAKE);
    assert!(g2.cancel(0));
    let x = g2.add_bot();
    let mut wrong: Vec<AccountMeta> = g2.bots[..5].iter().map(|b| AccountMeta::new(b.key(), false)).collect();
    wrong[4] = AccountMeta::new(g2.bots[x].key(), false);
    let w2 = g2.bots[1].wallet.insecure_clone();
    let stolen = p(&g2, wrong);
    assert!(!g2.try_send(TransactionTarget::Base, &[&w2], vec![stolen]), "refund paid to a non-player");
}

#[test]
fn dust_stakes_are_rejected() {
    // a 0.0005 SOL lobby could be bricked by a player who empties their wallet
    let mut g = Game::new(9020, 0, 0);
    let a = g.add_bot();
    let w = g.bots[a].wallet.insecure_clone();
    let tiny = g.join_ix(a, 500_000);
    assert!(!g.try_send(TransactionTarget::Base, &[&w], vec![tiny]), "dust stake accepted");
    let ok = g.join_ix(a, 1_000_000);
    assert!(g.try_send(TransactionTarget::Base, &[&w], vec![ok]), "minimum stake works");
}

#[test]
fn payout_survives_a_player_who_emptied_their_wallet() {
    let mut g = Game::new(9021, 5, 1_000_000);
    // player 3 drains their wallet completely (account disappears)
    let w3 = g.bots[3].wallet.insecure_clone();
    let bal = g.svm.get_account(&w3.pubkey()).unwrap().lamports;
    let drain = solana_instruction::Instruction::new_with_bincode(
        as_address(system_program::ID),
        &(2u32, bal - 5000), // SystemInstruction::Transfer
        vec![
            solana_instruction::AccountMeta::new(w3.pubkey(), true),
            solana_instruction::AccountMeta::new(as_address(FEE_WALLET), false),
        ],
    );
    g.send(TransactionTarget::Base, &[&w3], vec![drain], "drain wallet");
    assert!(g.svm.get_account(&w3.pubkey()).map_or(true, |a| a.lamports == 0));
    assert!(g.cancel(0));
    let delta = g.payout();
    assert!(delta.iter().all(|d| (d - 1_000_000).abs() < 20_000), "everyone refunded: {delta:?}");
}
