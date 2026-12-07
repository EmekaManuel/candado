//! Prompt 4: recovery (Falcon only, delayed, owner can cancel), owner rotation, Falcon key rotation,
//! demo flag.
mod common;
use common::*;

const EXP: u64 = 10_000;
const DELAY: i64 = 3600;

fn sign_with(key: &FalconKey, vault: &Address, action: u8, nonce: u64, args: &[u8], keys: &[Address]) -> Vec<u8> {
    key.sign(&message(&a(DEVNET_GENESIS), vault, action, nonce, EXP, &args_hash(args, keys)))
}
fn falcon_ix(name: &str, data_args: &[u8], nonce: u64, sig: &[u8], metas: Vec<AccountMeta>) -> Instruction {
    let mut d = disc(name).to_vec();
    d.extend_from_slice(data_args);
    d.extend_from_slice(&nonce.to_le_bytes());
    d.extend_from_slice(&EXP.to_le_bytes());
    d.extend_from_slice(sig);
    Instruction { program_id: pid(), data: d, accounts: metas }
}
fn plain_ix(name: &str, metas: Vec<AccountMeta>) -> Instruction {
    Instruction { program_id: pid(), data: disc(name).to_vec(), accounts: metas }
}
fn funded(e: &mut Env) -> Keypair {
    let k = Keypair::new();
    e.svm.airdrop(&k.pubkey(), 1_000_000_000).unwrap();
    k
}

// ------------------------------------------------------------------------------ recovery

/// args: new_owner (32). keys: [vault]. Fee payer is anyone and is not hashed.
fn init_recovery_ix(vault: Address, payer: &Address, new_owner: &Address, nonce: u64, sig: &[u8]) -> Instruction {
    falcon_ix("init_recovery", new_owner.as_ref(), nonce, sig,
        vec![AccountMeta::new_readonly(*payer, true), AccountMeta::new(vault, false)])
}
fn recovery_sig(e: &Env, key: &FalconKey, new_owner: &Address, nonce: u64) -> Vec<u8> {
    sign_with(key, &e.vault, INIT_RECOVERY, nonce, new_owner.as_ref(), &[e.vault])
}
fn start_recovery(e: &mut Env, new_owner: &Address) -> Keypair {
    let relayer = funded(e);
    let sig = recovery_sig(e, &e.key, new_owner, 1);
    let ix = init_recovery_ix(e.vault, &relayer.pubkey(), new_owner, 1, &sig);
    let s = send(&mut e.svm, &relayer, ix).expect("init_recovery");
    println!("init_recovery: CU={} tx_size={}", s.cu, s.size);
    assert!(s.logs.iter().any(|l| l.starts_with("Program data:")), "RecoveryStarted event emitted");
    relayer
}
fn complete_ix(vault: Address, payer: &Address) -> Instruction {
    plain_ix("complete_recovery", vec![AccountMeta::new_readonly(*payer, true), AccountMeta::new(vault, false)])
}
fn cancel_ix(vault: Address, owner: &Address) -> Instruction {
    plain_ix("cancel_recovery", vec![AccountMeta::new_readonly(*owner, true), AccountMeta::new(vault, false)])
}
/// owner + Falcon transfer_sol from the vault signer, used to show who can act.
fn transfer_sol(e: &mut Env, owner: &Keypair, key: &FalconKey, nonce: u64) -> Result<Sent, String> {
    let vs = signer_pda(&e.vault);
    let to = Address::new_unique();
    let amount = 10_000_000u64;
    let sig = sign_with(key, &e.vault, TRANSFER_SOL, nonce, &amount.to_le_bytes(), &[owner.pubkey(), e.vault, vs, to]);
    let ix = falcon_ix("transfer_sol", &amount.to_le_bytes(), nonce, &sig, vec![
        AccountMeta::new_readonly(owner.pubkey(), true), AccountMeta::new(e.vault, false), AccountMeta::new(vs, false),
        AccountMeta::new(to, false), AccountMeta::new_readonly(Address::default(), false)]);
    send(&mut e.svm, owner, ix)
}

#[test]
fn full_recovery_after_delay() {
    let mut e = active_env();
    let new_owner = Keypair::new();
    let relayer = start_recovery(&mut e, &new_owner.pubkey());
    assert_eq!(vault_status_nonce(&e).1, 2, "init_recovery consumes a nonce");
    advance_clock(&mut e.svm, DELAY);
    let anyone = funded(&mut e);
    let s = send(&mut e.svm, &anyone, complete_ix(e.vault, &anyone.pubkey())).expect("complete after eta");
    println!("complete_recovery: CU={} tx_size={}", s.cu, s.size);
    assert_eq!(vault_owner(&e), new_owner.pubkey());
    assert_eq!(vault_status_nonce(&e).1, 3, "completion retires the previous authorization nonce");
    // pending cleared: completing again fails
    assert_err(send(&mut e.svm, &relayer, complete_ix(e.vault, &relayer.pubkey())), "NoPendingRecovery");
}

#[test]
fn complete_before_eta_fails() {
    let mut e = active_env();
    start_recovery(&mut e, &Address::new_unique());
    let anyone = funded(&mut e);
    assert_err(send(&mut e.svm, &anyone, complete_ix(e.vault, &anyone.pubkey())), "RecoveryNotReady");
    advance_clock(&mut e.svm, DELAY - 1);
    assert_err(send(&mut e.svm, &anyone, complete_ix(e.vault, &anyone.pubkey())), "RecoveryNotReady");
    advance_clock(&mut e.svm, 1);
    let owner = e.owner.insecure_clone();
    assert_err(send(&mut e.svm, &owner, cancel_ix(e.vault, &owner.pubkey())), "RecoveryWindowClosed");
    assert_eq!(vault_status_nonce(&e).1, 2, "failed cancellation leaves the nonce unchanged");
    send(&mut e.svm, &anyone, complete_ix(e.vault, &anyone.pubkey())).expect("exactly at eta");
}

#[test]
fn owner_cancels_recovery() {
    let mut e = active_env();
    let original = e.owner.pubkey();
    start_recovery(&mut e, &Address::new_unique());
    // only the owner can cancel
    let mallory = funded(&mut e);
    assert_err(send(&mut e.svm, &mallory, cancel_ix(e.vault, &mallory.pubkey())), "NotOwner");
    let owner = e.owner.insecure_clone();
    advance_clock(&mut e.svm, DELAY - 1);
    let s = send(&mut e.svm, &owner, cancel_ix(e.vault, &owner.pubkey())).expect("owner cancels");
    println!("cancel_recovery: CU={} tx_size={}", s.cu, s.size);
    assert_eq!(vault_status_nonce(&e).1, 3, "cancellation retires the previous authorization nonce");
    advance_clock(&mut e.svm, DELAY * 2);
    let anyone = funded(&mut e);
    assert_err(send(&mut e.svm, &anyone, complete_ix(e.vault, &anyone.pubkey())), "NoPendingRecovery");
    assert_eq!(vault_owner(&e), original);
    assert_err(send(&mut e.svm, &owner, cancel_ix(e.vault, &owner.pubkey())), "NoPendingRecovery");
}

#[test]
fn recovery_without_the_falcon_key_fails() {
    let mut e = active_env();
    let attacker = funded(&mut e);
    let wrong_key = FalconKey::new();
    let sig = recovery_sig(&e, &wrong_key, &attacker.pubkey(), 1);
    let ix = init_recovery_ix(e.vault, &attacker.pubkey(), &attacker.pubkey(), 1, &sig);
    assert_err(send(&mut e.svm, &attacker, ix), "BadFalconSignature");
    // the owner's Ed25519 key alone (no valid Falcon sig) can't either
    let owner = e.owner.insecure_clone();
    let ix = init_recovery_ix(e.vault, &owner.pubkey(), &owner.pubkey(), 1, &[0x39; 666]);
    assert_err(send(&mut e.svm, &owner, ix), "BadFalconSignature");
    // a valid sig for new_owner A can't be redirected to new_owner B
    let a_owner = Address::new_unique();
    let sig = recovery_sig(&e, &e.key, &a_owner, 1);
    let ix = init_recovery_ix(e.vault, &attacker.pubkey(), &attacker.pubkey(), 1, &sig);
    assert_err(send(&mut e.svm, &attacker, ix), "BadFalconSignature");
}

#[test]
fn recovery_replay_and_double_start_rejected() {
    let mut e = active_env();
    let new_owner = Address::new_unique();
    let relayer = funded(&mut e);
    let sig = recovery_sig(&e, &e.key, &new_owner, 1);
    send(&mut e.svm, &relayer, init_recovery_ix(e.vault, &relayer.pubkey(), &new_owner, 1, &sig)).unwrap();
    // second start while pending, even with a fresh valid signature
    let sig2 = recovery_sig(&e, &e.key, &new_owner, 2);
    assert_err(send(&mut e.svm, &relayer, init_recovery_ix(e.vault, &relayer.pubkey(), &new_owner, 2, &sig2)), "RecoveryAlreadyPending");
    // after the owner cancels, replaying the old signature is a stale nonce
    let owner = e.owner.insecure_clone();
    send(&mut e.svm, &owner, cancel_ix(e.vault, &owner.pubkey())).unwrap();
    assert_err(send(&mut e.svm, &relayer, init_recovery_ix(e.vault, &relayer.pubkey(), &new_owner, 1, &sig)), "StaleNonce");
}

#[test]
fn after_recovery_new_owner_acts_and_old_owner_cannot() {
    let mut e = active_env();
    e.svm.airdrop(&signer_pda(&e.vault), 1_000_000_000).unwrap();
    let new_owner = Keypair::new();
    e.svm.airdrop(&new_owner.pubkey(), 1_000_000_000).unwrap();
    start_recovery(&mut e, &new_owner.pubkey()); // nonce 1 -> 2
    advance_clock(&mut e.svm, DELAY);
    let anyone = funded(&mut e);
    send(&mut e.svm, &anyone, complete_ix(e.vault, &anyone.pubkey())).unwrap();

    let old = e.owner.insecure_clone();
    let key = std::mem::replace(&mut e.key, FalconKey::new());
    assert_err(transfer_sol(&mut e, &old, &key, 3), "NotOwner");
    transfer_sol(&mut e, &new_owner, &key, 3).expect("new owner + same Falcon key");
    assert_eq!(vault_status_nonce(&e).1, 4);
}

#[test]
fn pending_recovery_does_not_block_dual_signed_actions() {
    let mut e = active_env();
    e.svm.airdrop(&signer_pda(&e.vault), 1_000_000_000).unwrap();
    start_recovery(&mut e, &Address::new_unique());
    let owner = e.owner.insecure_clone();
    let key = std::mem::replace(&mut e.key, FalconKey::new());
    transfer_sol(&mut e, &owner, &key, 2).expect("owner still active during recovery window");
}

// ------------------------------------------------------------------------------ rotate_owner

#[test]
fn rotate_owner_with_owner_and_falcon() {
    let mut e = active_env();
    e.svm.airdrop(&signer_pda(&e.vault), 1_000_000_000).unwrap();
    let new_owner = Keypair::new();
    e.svm.airdrop(&new_owner.pubkey(), 1_000_000_000).unwrap();
    let old = e.owner.insecure_clone();
    let metas = vec![AccountMeta::new_readonly(old.pubkey(), true), AccountMeta::new(e.vault, false)];
    // swapped new_owner in data vs signature -> rejected
    let other = Address::new_unique();
    let sig = sign_with(&e.key, &e.vault, ROTATE_OWNER, 1, other.as_ref(), &[old.pubkey(), e.vault]);
    assert_err(send(&mut e.svm, &old, falcon_ix("rotate_owner", new_owner.pubkey().as_ref(), 1, &sig, metas.clone())), "BadFalconSignature");
    let sig = sign_with(&e.key, &e.vault, ROTATE_OWNER, 1, new_owner.pubkey().as_ref(), &[old.pubkey(), e.vault]);
    let s = send(&mut e.svm, &old, falcon_ix("rotate_owner", new_owner.pubkey().as_ref(), 1, &sig, metas)).expect("rotate_owner");
    println!("rotate_owner: CU={} tx_size={}", s.cu, s.size);
    assert_eq!(vault_owner(&e), new_owner.pubkey());
    let key = std::mem::replace(&mut e.key, FalconKey::new());
    assert_err(transfer_sol(&mut e, &old, &key, 2), "NotOwner");
    transfer_sol(&mut e, &new_owner, &key, 2).expect("new owner acts");
}

// ------------------------------------------------------------------------------ key rotation

fn staged_pda(vault: &Address) -> Address { Address::find_program_address(&[b"staged", vault.as_ref()], &pid()).0 }
fn stage_ix(owner: Address, vault: Address, pk: &[u8]) -> Instruction {
    let mut d = disc("stage_falcon_key").to_vec();
    d.extend_from_slice(&(pk.len() as u32).to_le_bytes());
    d.extend_from_slice(pk);
    Instruction { program_id: pid(), data: d, accounts: vec![
        AccountMeta::new(owner, true), AccountMeta::new_readonly(vault, false),
        AccountMeta::new(staged_pda(&vault), false), AccountMeta::new_readonly(Address::default(), false)] }
}
fn rotation_args(new_pk: &[u8], phase: u8) -> Vec<u8> {
    let mut a = sha(&[new_pk]).to_vec();
    a.push(phase);
    a
}
fn rotation_keys(e: &Env) -> [Address; 3] { [e.owner.pubkey(), e.vault, staged_pda(&e.vault)] }
fn rotate_ix(owner: Address, vault: Address, name: &str, nonce: u64, sig: &[u8]) -> Instruction {
    falcon_ix(name, &[], nonce, sig, vec![
        AccountMeta::new(owner, true), AccountMeta::new(vault, false), AccountMeta::new(staged_pda(&vault), false)])
}
fn vault_falcon_hash(e: &Env) -> Vec<u8> { e.svm.get_account(&e.vault).unwrap().data[8 + 32 + 1024..8 + 32 + 1024 + 32].to_vec() }

#[test]
fn key_changes_wait_for_recovery_resolution() {
    let mut e = active_env();
    let owner = e.owner.insecure_clone();
    let replacement = FalconKey::new();
    let new_owner = Keypair::new();
    send(&mut e.svm, &owner, stage_ix(owner.pubkey(), e.vault, &replacement.pk)).unwrap();
    let approval = sign_with(&e.key, &e.vault, ROTATE_FALCON, 1, &rotation_args(&replacement.pk, 0), &rotation_keys(&e));
    send(&mut e.svm, &owner, rotate_ix(owner.pubkey(), e.vault, "rotate_falcon_key", 1, &approval)).unwrap();

    let relayer = funded(&mut e);
    let start = recovery_sig(&e, &e.key, &new_owner.pubkey(), 2);
    send(&mut e.svm, &relayer, init_recovery_ix(e.vault, &relayer.pubkey(), &new_owner.pubkey(), 2, &start)).unwrap();
    let owner_keys = [owner.pubkey(), e.vault];
    let rotate_sig = sign_with(&e.key, &e.vault, ROTATE_OWNER, 3, new_owner.pubkey().as_ref(), &owner_keys);
    let rotate = falcon_ix("rotate_owner", new_owner.pubkey().as_ref(), 3, &rotate_sig, vec![
        AccountMeta::new_readonly(owner.pubkey(), true), AccountMeta::new(e.vault, false),
    ]);
    let possession = sign_with(&replacement, &e.vault, ROTATE_FALCON, 3, &rotation_args(&replacement.pk, 1), &rotation_keys(&e));
    let activate = rotate_ix(owner.pubkey(), e.vault, "activate_rotated_key", 3, &possession);
    assert_err(send(&mut e.svm, &owner, rotate), "RecoveryAlreadyPending");
    assert_err(send(&mut e.svm, &owner, activate), "RecoveryAlreadyPending");
    assert_eq!(vault_owner(&e), owner.pubkey());
    assert_eq!(vault_falcon_hash(&e), sha(&[&e.key.pk]).to_vec());
    assert_eq!(vault_status_nonce(&e).1, 3);
}

#[test]
fn falcon_key_rotation_end_to_end_and_old_key_rejected() {
    let mut e = active_env();
    e.svm.airdrop(&signer_pda(&e.vault), 1_000_000_000).unwrap();
    let owner = e.owner.insecure_clone();
    let new_key = FalconKey::new();

    // 1. stage (owner only, no nonce)
    let s = send(&mut e.svm, &owner, stage_ix(e.owner.pubkey(), e.vault, &new_key.pk)).expect("stage");
    println!("stage_falcon_key: CU={} tx_size={}", s.cu, s.size);
    assert_eq!(vault_status_nonce(&e).1, 1);
    // 2. old key approves the staged hash
    let sig = sign_with(&e.key, &e.vault, ROTATE_FALCON, 1, &rotation_args(&new_key.pk, 0), &rotation_keys(&e));
    let s = send(&mut e.svm, &owner, rotate_ix(e.owner.pubkey(), e.vault, "rotate_falcon_key", 1, &sig)).expect("rotate (old key)");
    println!("rotate_falcon_key: CU={} tx_size={}", s.cu, s.size);
    // 3. new key proves possession
    let sig = sign_with(&new_key, &e.vault, ROTATE_FALCON, 2, &rotation_args(&new_key.pk, 1), &rotation_keys(&e));
    let s = send(&mut e.svm, &owner, rotate_ix(e.owner.pubkey(), e.vault, "activate_rotated_key", 2, &sig)).expect("activate (new key)");
    println!("activate_rotated_key: CU={} tx_size={}", s.cu, s.size);
    assert_eq!(vault_status_nonce(&e).1, 3);
    assert_eq!(vault_falcon_hash(&e), sha(&[&new_key.pk]).to_vec());
    assert!(e.svm.get_account(&staged_pda(&e.vault)).map_or(true, |a| a.lamports == 0), "staged key closed");

    // old Falcon key is now rejected, new one works
    let old_key = std::mem::replace(&mut e.key, FalconKey::new());
    assert_err(transfer_sol(&mut e, &owner, &old_key, 3), "BadFalconSignature");
    transfer_sol(&mut e, &owner, &new_key, 3).expect("new key acts");
    // and the old key can't start a recovery either
    let relayer = funded(&mut e);
    let sig = sign_with(&old_key, &e.vault, INIT_RECOVERY, 4, relayer.pubkey().as_ref(), &[e.vault]);
    assert_err(send(&mut e.svm, &relayer, init_recovery_ix(e.vault, &relayer.pubkey(), &relayer.pubkey(), 4, &sig)), "BadFalconSignature");
}

#[test]
fn rotation_needs_old_key_approval_and_new_key_possession() {
    let mut e = active_env();
    let owner = e.owner.insecure_clone();
    let new_key = FalconKey::new();
    send(&mut e.svm, &owner, stage_ix(e.owner.pubkey(), e.vault, &new_key.pk)).unwrap();

    // activate before approval
    let sig = sign_with(&new_key, &e.vault, ROTATE_FALCON, 1, &rotation_args(&new_key.pk, 1), &rotation_keys(&e));
    assert_err(send(&mut e.svm, &owner, rotate_ix(e.owner.pubkey(), e.vault, "activate_rotated_key", 1, &sig)), "StagedKeyNotAuthorized");
    // approval signed by the NEW key (attacker who only has the new key) -> rejected
    let sig = sign_with(&new_key, &e.vault, ROTATE_FALCON, 1, &rotation_args(&new_key.pk, 0), &rotation_keys(&e));
    assert_err(send(&mut e.svm, &owner, rotate_ix(e.owner.pubkey(), e.vault, "rotate_falcon_key", 1, &sig)), "BadFalconSignature");
    // proper approval by the old key
    let sig = sign_with(&e.key, &e.vault, ROTATE_FALCON, 1, &rotation_args(&new_key.pk, 0), &rotation_keys(&e));
    send(&mut e.svm, &owner, rotate_ix(e.owner.pubkey(), e.vault, "rotate_falcon_key", 1, &sig)).unwrap();
    // possession proof signed by the OLD key -> rejected
    let sig = sign_with(&e.key, &e.vault, ROTATE_FALCON, 2, &rotation_args(&new_key.pk, 1), &rotation_keys(&e));
    assert_err(send(&mut e.svm, &owner, rotate_ix(e.owner.pubkey(), e.vault, "activate_rotated_key", 2, &sig)), "BadFalconSignature");
    // the approval signature replayed as a possession proof (phase byte differs) -> rejected
    let approve = sign_with(&new_key, &e.vault, ROTATE_FALCON, 2, &rotation_args(&new_key.pk, 0), &rotation_keys(&e));
    assert_err(send(&mut e.svm, &owner, rotate_ix(e.owner.pubkey(), e.vault, "activate_rotated_key", 2, &approve)), "BadFalconSignature");
    // re-staging a different key resets approval
    let other = FalconKey::new();
    send(&mut e.svm, &owner, stage_ix(e.owner.pubkey(), e.vault, &other.pk)).unwrap();
    let sig = sign_with(&other, &e.vault, ROTATE_FALCON, 2, &rotation_args(&other.pk, 1), &rotation_keys(&e));
    assert_err(send(&mut e.svm, &owner, rotate_ix(e.owner.pubkey(), e.vault, "activate_rotated_key", 2, &sig)), "StagedKeyNotAuthorized");
    // non-owner can't stage
    let mallory = funded(&mut e);
    let mut ix = stage_ix(e.owner.pubkey(), e.vault, &other.pk);
    ix.accounts[0] = AccountMeta::new(mallory.pubkey(), true);
    assert_err(send(&mut e.svm, &mallory, ix), "NotOwner");
}

// ------------------------------------------------------------------------------ demo flag

#[test]
fn demo_flag_allows_short_delay_only_when_set() {
    let mut e = setup();
    let o = e.owner.pubkey();
    // not demo: 60 s rejected
    assert_err(send(&mut e.svm, &e.owner, create_ix_demo(&o, &e.vault, 1, &e.key.pk, 60, false)), "RecoveryDelayTooShort");
    // demo: 59 s still rejected
    assert_err(send(&mut e.svm, &e.owner, create_ix_demo(&o, &e.vault, 1, &e.key.pk, 59, true)), "RecoveryDelayTooShort");
    // demo: 60 s accepted, flag stored
    let s = send(&mut e.svm, &e.owner, create_ix_demo(&o, &e.vault, 1, &e.key.pk, 60, true)).expect("demo vault");
    println!("create_vault(demo): CU={} tx_size={}", s.cu, s.size);
    let d = e.svm.get_account(&e.vault).unwrap().data;
    // Borsh layout with pending_recovery = None (1 byte): 8 disc | 32 owner | 1024 key | 32 hash | 1 status |
    // 8 nonce | 8 delay | 1 None | 32 label | 8 vault_id | 1 bump | 1 signer_bump | 1 demo  -> demo at 1156.
    // (Fields after the Option shift by 73 bytes while a recovery is pending: clients must Borsh-decode.)
    assert_eq!(d[1113], 0, "no pending recovery");
    assert_eq!(d[1156], 1, "demo flag stored");
    // and the 60 s delay really is the one used
    let sig = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 10_000);
    activate(&mut e, 0, 10_000, &sig).unwrap();
    start_recovery(&mut e, &Address::new_unique());
    advance_clock(&mut e.svm, 60);
    let anyone = funded(&mut e);
    send(&mut e.svm, &anyone, complete_ix(e.vault, &anyone.pubkey())).expect("complete after 60 s on a demo vault");
}
