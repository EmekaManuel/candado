//! Vault core tests. Run against the compiled SBF program with real Falcon-512 signatures
//! (pqcrypto-falcon). The message builder below is an INDEPENDENT implementation of
//! docs/MESSAGE_FORMAT.md, so these tests also check the program against the spec.
//!
//! Build first:  cd program && cargo build-sbf --arch v3 --tools-version v1.56
//! Then:         cd program/tests && cargo test
use litesvm::LiteSVM;
use pqcrypto_falcon::falcon512;
use pqcrypto_traits::sign::{DetachedSignature, PublicKey};
use sha2::{Digest, Sha256};
use solana_address::Address;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;
use std::str::FromStr;

const PROGRAM_ID: &str = "Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd";
const DEVNET_GENESIS: &str = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const SO: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/candado.so");
const INIT: u8 = 0;

fn pid() -> Address { Address::from_str(PROGRAM_ID).unwrap() }
fn disc(name: &str) -> [u8; 8] { Sha256::digest(format!("global:{name}"))[..8].try_into().unwrap() }
fn sha(parts: &[&[u8]]) -> [u8; 32] { let mut h = Sha256::new(); for p in parts { h.update(p); } h.finalize().into() }

/// docs/MESSAGE_FORMAT.md v1, written independently of the program.
fn message(genesis: &Address, vault: &Address, action: u8, nonce: u64, expiry: u64, args_hash: &[u8; 32]) -> Vec<u8> {
    let mut m = Vec::new();
    m.extend_from_slice(b"Candado_V1\0\0");
    m.extend_from_slice(genesis.as_ref());
    m.extend_from_slice(pid().as_ref());
    m.extend_from_slice(vault.as_ref());
    m.push(action);
    m.extend_from_slice(&nonce.to_le_bytes());
    m.extend_from_slice(&expiry.to_le_bytes());
    m.extend_from_slice(args_hash);
    assert_eq!(m.len(), 157);
    m
}

struct FalconKey { pk: Vec<u8>, sk: falcon512::SecretKey }
impl FalconKey {
    fn new() -> Self { let (pk, sk) = falcon512::keypair(); Self { pk: pk.as_bytes().to_vec(), sk } }
    /// Compressed Falcon-512 sigs are variable length; the verifier wants 666 bytes, zero padded.
    fn sign(&self, msg: &[u8]) -> Vec<u8> {
        let s = falcon512::detached_sign(msg, &self.sk);
        let mut out = vec![0u8; 666];
        out[..s.as_bytes().len()].copy_from_slice(s.as_bytes());
        out
    }
}

struct Env { svm: LiteSVM, owner: Keypair, vault: Address, key: FalconKey }

fn vault_pda(owner: &Address, id: u64) -> Address {
    Address::find_program_address(&[b"vault", owner.as_ref(), &id.to_le_bytes()], &pid()).0
}
fn cu_ix() -> Instruction {
    let mut d = vec![2u8]; d.extend_from_slice(&600_000u32.to_le_bytes());
    Instruction { program_id: Address::from_str("ComputeBudget111111111111111111111111111111").unwrap(), accounts: vec![], data: d }
}
/// Legacy transaction size limit. litesvm does not enforce it, so we assert it ourselves.
const MAX_TX: usize = 1232;
fn send(svm: &mut LiteSVM, payer: &Keypair, ix: Instruction) -> Result<u64, String> {
    // create_vault carries a 897-byte key and fits only WITHOUT a compute-budget ix (it needs ~100k CU,
    // under the 200k default). Falcon-verifying instructions raise the limit.
    let is_create = ix.data.starts_with(&disc("create_vault"));
    let ixs = if is_create { vec![ix] } else { vec![cu_ix(), ix] };
    svm.expire_blockhash();
    let msg = Message::new(&ixs, Some(&payer.pubkey()));
    let size = 1 + 64 + msg.serialize().len();
    assert!(size <= MAX_TX, "transaction is {size} bytes, over the {MAX_TX} legacy limit");
    println!("tx size {size}");
    let tx = Transaction::new(&[payer], msg, svm.latest_blockhash());
    match svm.send_transaction(tx) {
        Ok(m) => Ok(m.compute_units_consumed),
        Err(e) => Err(format!("{:?}\n{}", e.err, e.meta.logs.join("\n"))),
    }
}
fn create_ix(owner: &Address, vault: &Address, id: u64, pk: &[u8], delay: i64) -> Instruction {
    let mut d = disc("create_vault").to_vec();
    d.extend_from_slice(&id.to_le_bytes());
    d.extend_from_slice(&(pk.len() as u32).to_le_bytes());
    d.extend_from_slice(pk);
    d.extend_from_slice(&delay.to_le_bytes());
    d.extend_from_slice(&[7u8; 32]);
    Instruction { program_id: pid(), data: d, accounts: vec![
        AccountMeta::new(*owner, true), AccountMeta::new(*vault, false),
        AccountMeta::new_readonly(Address::default(), false)] }
}
fn activate_ix(owner: &Address, vault: &Address, nonce: u64, expiry: u64, sig: &[u8]) -> Instruction {
    let mut d = disc("activate_vault").to_vec();
    d.extend_from_slice(&nonce.to_le_bytes());
    d.extend_from_slice(&expiry.to_le_bytes());
    d.extend_from_slice(sig);
    Instruction { program_id: pid(), data: d, accounts: vec![AccountMeta::new_readonly(*owner, true), AccountMeta::new(*vault, false)] }
}
/// args_hash for INIT = sha256(empty args || owner || vault)
fn init_args_hash(owner: &Address, vault: &Address) -> [u8; 32] { sha(&[&[], owner.as_ref(), vault.as_ref()]) }

fn setup() -> Env {
    let mut svm = LiteSVM::new();
    svm.add_program_from_file(pid(), SO).expect("build the program first (cargo build-sbf --arch v3)");
    svm.warp_to_slot(100);
    let owner = Keypair::new();
    svm.airdrop(&owner.pubkey(), 10_000_000_000).unwrap();
    let key = FalconKey::new();
    let vault = vault_pda(&owner.pubkey(), 1);
    Env { svm, owner, vault, key }
}
fn create(e: &mut Env) -> u64 {
    let ix = create_ix(&e.owner.pubkey(), &e.vault, 1, &e.key.pk, 3600);
    send(&mut e.svm, &e.owner, ix).expect("create_vault")
}
fn init_sig(e: &Env, genesis: &str, vault: &Address, nonce: u64, expiry: u64) -> Vec<u8> {
    let ah = init_args_hash(&e.owner.pubkey(), &e.vault);
    e.key.sign(&message(&Address::from_str(genesis).unwrap(), vault, INIT, nonce, expiry, &ah))
}
fn activate(e: &mut Env, nonce: u64, expiry: u64, sig: &[u8]) -> Result<u64, String> {
    let ix = activate_ix(&e.owner.pubkey(), &e.vault, nonce, expiry, sig);
    send(&mut e.svm, &e.owner, ix)
}
/// Vault account layout: 8 disc | owner 32 | prepared 1024 | hash 32 | status 1 | nonce 8 | ...
fn vault_status_nonce(e: &Env) -> (u8, u64) {
    let d = e.svm.get_account(&e.vault).unwrap().data;
    let o = 8 + 32 + 1024 + 32;
    (d[o], u64::from_le_bytes(d[o + 1..o + 9].try_into().unwrap()))
}
fn assert_err(r: Result<u64, String>, name: &str) {
    let e = r.expect_err(&format!("expected {name}, but tx succeeded"));
    assert!(e.contains(&format!("Error Code: {name}")), "expected {name}, got:\n{e}");
}

#[test]
fn create_and_activate_happy_path() {
    let mut e = setup();
    let create_cu = create(&mut e);
    assert_eq!(vault_status_nonce(&e), (0, 0), "Pending, nonce 0");
    let sig = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 1000);
    let act_cu = activate(&mut e, 0, 1000, &sig).expect("activate");
    assert_eq!(vault_status_nonce(&e), (1, 1), "Active, nonce 1");
    println!("CU create_vault={create_cu} activate_vault={act_cu}");
}

#[test]
fn activate_with_other_falcon_key_is_rejected() {
    let mut e = setup();
    create(&mut e);
    let other = FalconKey::new();
    let ah = init_args_hash(&e.owner.pubkey(), &e.vault);
    let sig = other.sign(&message(&Address::from_str(DEVNET_GENESIS).unwrap(), &e.vault, INIT, 0, 1000, &ah));
    assert_err(activate(&mut e, 0, 1000, &sig), "BadFalconSignature");
    assert_eq!(vault_status_nonce(&e), (0, 0));
}

#[test]
fn activate_twice_is_rejected() {
    let mut e = setup();
    create(&mut e);
    let s0 = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 1000);
    activate(&mut e, 0, 1000, &s0).unwrap();
    // A fresh, correctly signed INIT for the new nonce still fails: vault is already Active.
    let s1 = init_sig(&e, DEVNET_GENESIS, &e.vault, 1, 1000);
    assert_err(activate(&mut e, 1, 1000, &s1), "AlreadyActive");
}

#[test]
fn replay_of_init_signature_after_activation_is_stale_nonce() {
    let mut e = setup();
    create(&mut e);
    let s0 = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 1000);
    activate(&mut e, 0, 1000, &s0).unwrap();
    assert_err(activate(&mut e, 0, 1000, &s0), "StaleNonce");
    assert_eq!(vault_status_nonce(&e), (1, 1), "state unchanged by the replay");
}

#[test]
fn expired_signature_is_rejected() {
    let mut e = setup(); // slot 100
    create(&mut e);
    let sig = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 99);
    assert_err(activate(&mut e, 0, 99, &sig), "Expired");
    // boundary: expiry == current slot is still valid
    let sig = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 100);
    activate(&mut e, 0, 100, &sig).expect("expiry == slot is valid");
}

#[test]
fn wrong_cluster_hash_is_rejected() {
    let mut e = setup();
    create(&mut e);
    // mainnet-beta genesis hash
    let sig = init_sig(&e, "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d", &e.vault, 0, 1000);
    assert_err(activate(&mut e, 0, 1000, &sig), "BadFalconSignature");
}

#[test]
fn wrong_vault_in_message_is_rejected() {
    let mut e = setup();
    create(&mut e);
    let other_vault = vault_pda(&e.owner.pubkey(), 2);
    let sig = init_sig(&e, DEVNET_GENESIS, &other_vault, 0, 1000);
    assert_err(activate(&mut e, 0, 1000, &sig), "BadFalconSignature");
}

#[test]
fn flipped_bit_is_rejected() {
    let mut e = setup();
    create(&mut e);
    let mut sig = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 1000);
    sig[100] ^= 1;
    assert_err(activate(&mut e, 0, 1000, &sig), "BadFalconSignature");
}

#[test]
fn non_owner_cannot_activate() {
    let mut e = setup();
    create(&mut e);
    let sig = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 1000);
    let mallory = Keypair::new();
    e.svm.airdrop(&mallory.pubkey(), 1_000_000_000).unwrap();
    let ix = activate_ix(&mallory.pubkey(), &e.vault, 0, 1000, &sig);
    assert_err(send(&mut e.svm, &mallory, ix), "NotOwner");
}

#[test]
fn short_recovery_delay_and_bad_pubkey_are_rejected() {
    let mut e = setup();
    let ix = create_ix(&e.owner.pubkey(), &e.vault, 1, &e.key.pk, 60);
    assert_err(send(&mut e.svm, &e.owner, ix), "RecoveryDelayTooShort");
    let ix = create_ix(&e.owner.pubkey(), &e.vault, 1, &vec![0u8; 897], 3600);
    assert_err(send(&mut e.svm, &e.owner, ix), "BadFalconPubkey");
    let ix = create_ix(&e.owner.pubkey(), &e.vault, 1, &e.key.pk[..500], 3600);
    assert_err(send(&mut e.svm, &e.owner, ix), "BadFalconPubkey");
}
