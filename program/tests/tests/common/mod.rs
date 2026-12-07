//! Shared test helpers. The message builder is an INDEPENDENT implementation of
//! docs/MESSAGE_FORMAT.md, so tests also check the program against the spec.
#![allow(dead_code)]
use litesvm::LiteSVM;
use pqcrypto_falcon::falcon512;
use pqcrypto_traits::sign::{DetachedSignature, PublicKey};
use sha2::{Digest, Sha256};
pub use solana_address::Address;
pub use solana_instruction::{AccountMeta, Instruction};
pub use solana_keypair::Keypair;
use solana_message::Message;
pub use solana_signer::Signer;
use solana_transaction::Transaction;
pub use std::str::FromStr;

pub const PROGRAM_ID: &str = "Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd";
pub const DEVNET_GENESIS: &str = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
pub const SO: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/candado.so");
pub const BEACON_V1: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../demo/beacon/out/beacon_v1.so");
pub const BEACON_V2: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../demo/beacon/out/beacon_v2.so");
pub const LOADER: &str = "BPFLoaderUpgradeab1e11111111111111111111111";
pub const TOKEN: &str = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
pub const TOKEN_2022: &str = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
pub const RENT: &str = "SysvarRent111111111111111111111111111111111";
pub const CLOCK: &str = "SysvarC1ock11111111111111111111111111111111";

// Action bytes (MESSAGE_FORMAT.md)
pub const INIT: u8 = 0;
pub const UPGRADE: u8 = 1;
pub const SET_PROGRAM_AUTHORITY: u8 = 2;
pub const MINT_TO: u8 = 3;
pub const SET_MINT_AUTHORITY: u8 = 4;
pub const TRANSFER_SOL: u8 = 5;
pub const TRANSFER_TOKEN: u8 = 6;
pub const ROTATE_FALCON: u8 = 7;
pub const ROTATE_OWNER: u8 = 8;
pub const INIT_RECOVERY: u8 = 9;

pub fn a(s: &str) -> Address { Address::from_str(s).unwrap() }
pub fn pid() -> Address { a(PROGRAM_ID) }
pub fn disc(name: &str) -> [u8; 8] { Sha256::digest(format!("global:{name}"))[..8].try_into().unwrap() }
pub fn sha(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    for p in parts { h.update(p); }
    h.finalize().into()
}
pub fn args_hash(args: &[u8], keys: &[Address]) -> [u8; 32] {
    let mut parts: Vec<&[u8]> = vec![args];
    for k in keys { parts.push(k.as_ref()); }
    sha(&parts)
}

pub fn message(genesis: &Address, vault: &Address, action: u8, nonce: u64, expiry: u64, args_hash: &[u8; 32]) -> Vec<u8> {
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

pub struct FalconKey { pub pk: Vec<u8>, pub sk: falcon512::SecretKey }
impl FalconKey {
    pub fn new() -> Self { let (pk, sk) = falcon512::keypair(); Self { pk: pk.as_bytes().to_vec(), sk } }
    /// Compressed Falcon-512 sigs are variable length; the verifier wants 666 bytes, zero padded.
    pub fn sign(&self, msg: &[u8]) -> Vec<u8> {
        let s = falcon512::detached_sign(msg, &self.sk);
        let mut out = vec![0u8; 666];
        out[..s.as_bytes().len()].copy_from_slice(s.as_bytes());
        out
    }
}

pub struct Env { pub svm: LiteSVM, pub owner: Keypair, pub vault: Address, pub key: FalconKey }

pub fn vault_pda(owner: &Address, id: u64) -> Address {
    Address::find_program_address(&[b"vault", owner.as_ref(), &id.to_le_bytes()], &pid()).0
}
pub fn signer_pda(vault: &Address) -> Address { Address::find_program_address(&[b"signer", vault.as_ref()], &pid()).0 }
pub fn programdata_of(program: &Address) -> Address { Address::find_program_address(&[program.as_ref()], &a(LOADER)).0 }

fn cu_ix() -> Instruction {
    let mut d = vec![2u8];
    d.extend_from_slice(&450_000u32.to_le_bytes());
    Instruction { program_id: a("ComputeBudget111111111111111111111111111111"), accounts: vec![], data: d }
}

/// Legacy transaction size limit. litesvm does not enforce it, so we assert it ourselves.
pub const MAX_TX: usize = 1232;
pub struct Sent { pub cu: u64, pub size: usize, pub logs: Vec<String> }

pub fn send_as(svm: &mut LiteSVM, payer: &Keypair, signers: &[&Keypair], ix: Instruction) -> Result<Sent, String> {
    // create_vault carries a 897-byte key and fits only WITHOUT a compute-budget ix (~101k CU, under
    // the 200k default). Falcon-verifying instructions raise the limit.
    // Same for stage_falcon_key (~98k CU).
    let no_budget = ix.data.starts_with(&disc("create_vault")) || ix.data.starts_with(&disc("stage_falcon_key"));
    let ixs = if no_budget { vec![ix] } else { vec![cu_ix(), ix] };
    svm.expire_blockhash();
    let msg = Message::new(&ixs, Some(&payer.pubkey()));
    let size = 1 + 64 * msg.header.num_required_signatures as usize + msg.serialize().len();
    assert!(size <= MAX_TX, "transaction is {size} bytes, over the {MAX_TX} legacy limit");
    let mut all: Vec<&Keypair> = vec![payer];
    all.extend(signers.iter().filter(|k| k.pubkey() != payer.pubkey()));
    let tx = Transaction::new(&all, msg, svm.latest_blockhash());
    match svm.send_transaction(tx) {
        Ok(m) => Ok(Sent { cu: m.compute_units_consumed, size, logs: m.logs }),
        Err(e) => Err(format!("{:?}\n{}", e.err, e.meta.logs.join("\n"))),
    }
}
pub fn send(svm: &mut LiteSVM, payer: &Keypair, ix: Instruction) -> Result<Sent, String> { send_as(svm, payer, &[], ix) }

pub fn create_ix(owner: &Address, vault: &Address, id: u64, pk: &[u8], delay: i64) -> Instruction {
    create_ix_demo(owner, vault, id, pk, delay, false)
}
pub fn create_ix_demo(owner: &Address, vault: &Address, id: u64, pk: &[u8], delay: i64, demo: bool) -> Instruction {
    let mut d = disc("create_vault").to_vec();
    d.extend_from_slice(&id.to_le_bytes());
    d.extend_from_slice(&(pk.len() as u32).to_le_bytes());
    d.extend_from_slice(pk);
    d.extend_from_slice(&delay.to_le_bytes());
    d.extend_from_slice(&[7u8; 32]);
    d.push(demo as u8);
    Instruction {
        program_id: pid(),
        data: d,
        accounts: vec![AccountMeta::new(*owner, true), AccountMeta::new(*vault, false), AccountMeta::new_readonly(Address::default(), false)],
    }
}
pub fn activate_ix(owner: &Address, vault: &Address, nonce: u64, expiry: u64, sig: &[u8]) -> Instruction {
    let mut d = disc("activate_vault").to_vec();
    d.extend_from_slice(&nonce.to_le_bytes());
    d.extend_from_slice(&expiry.to_le_bytes());
    d.extend_from_slice(sig);
    Instruction { program_id: pid(), data: d, accounts: vec![AccountMeta::new_readonly(*owner, true), AccountMeta::new(*vault, false)] }
}
/// args_hash for INIT = sha256(empty args || owner || vault)
pub fn init_args_hash(owner: &Address, vault: &Address) -> [u8; 32] { args_hash(&[], &[*owner, *vault]) }

pub fn setup() -> Env {
    let mut svm = LiteSVM::new();
    svm.add_program_from_file(pid(), SO).expect("build the program first (cargo build-sbf --arch v3)");
    svm.warp_to_slot(100);
    let owner = Keypair::new();
    svm.airdrop(&owner.pubkey(), 10_000_000_000).unwrap();
    let key = FalconKey::new();
    let vault = vault_pda(&owner.pubkey(), 1);
    Env { svm, owner, vault, key }
}
pub fn create(e: &mut Env) -> u64 {
    let ix = create_ix(&e.owner.pubkey(), &e.vault, 1, &e.key.pk, 3600);
    send(&mut e.svm, &e.owner, ix).expect("create_vault").cu
}
pub fn init_sig(e: &Env, genesis: &str, vault: &Address, nonce: u64, expiry: u64) -> Vec<u8> {
    let ah = init_args_hash(&e.owner.pubkey(), &e.vault);
    e.key.sign(&message(&a(genesis), vault, INIT, nonce, expiry, &ah))
}
pub fn activate(e: &mut Env, nonce: u64, expiry: u64, sig: &[u8]) -> Result<u64, String> {
    let ix = activate_ix(&e.owner.pubkey(), &e.vault, nonce, expiry, sig);
    send(&mut e.svm, &e.owner, ix).map(|s| s.cu)
}
/// Created + activated vault (nonce 1).
pub fn active_env() -> Env {
    let mut e = setup();
    create(&mut e);
    let sig = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 10_000);
    activate(&mut e, 0, 10_000, &sig).expect("activate");
    e
}
/// Vault account layout: 8 disc | owner 32 | prepared 1024 | hash 32 | status 1 | nonce 8 | ...
pub fn vault_status_nonce(e: &Env) -> (u8, u64) {
    let d = e.svm.get_account(&e.vault).unwrap().data;
    let o = 8 + 32 + 1024 + 32;
    (d[o], u64::from_le_bytes(d[o + 1..o + 9].try_into().unwrap()))
}
pub fn assert_err<T>(r: Result<T, String>, name: &str) {
    let e = r.err().unwrap_or_else(|| panic!("expected {name}, but tx succeeded"));
    assert!(e.contains(&format!("Error Code: {name}")) || e.contains(name), "expected {name}, got:\n{e}");
}

// ------------------------------------------------------------------ fixtures: accounts on chain

pub fn put(svm: &mut LiteSVM, addr: Address, owner: Address, data: Vec<u8>, executable: bool) {
    let lamports = svm.minimum_balance_for_rent_exemption(data.len()).max(1);
    svm.set_account(addr, solana_account::Account { lamports, data, owner, executable, rent_epoch: 0 }).unwrap();
}

/// Upgradeable program with the given authority (beacon v1).
pub fn deploy_beacon(svm: &mut LiteSVM, authority: Option<Address>) -> Address {
    let program = Address::new_unique();
    svm.add_program(program, &std::fs::read(BEACON_V1).expect("run demo/beacon/build.sh first")).unwrap();
    set_programdata_authority(svm, &program, authority);
    // The loader refuses to upgrade a program in the slot it was deployed in.
    let slot = svm.get_sysvar::<solana_clock::Clock>().slot;
    svm.warp_to_slot(slot + 1);
    program
}
pub fn set_programdata_authority(svm: &mut LiteSVM, program: &Address, authority: Option<Address>) {
    let pd = programdata_of(program);
    let mut acc = svm.get_account(&pd).unwrap();
    match authority {
        Some(k) => { acc.data[12] = 1; acc.data[13..45].copy_from_slice(k.as_ref()); }
        None => { acc.data[12] = 0; acc.data[13..45].fill(0); }
    }
    svm.set_account(pd, acc).unwrap();
}
pub fn programdata_authority(svm: &LiteSVM, program: &Address) -> Option<Address> {
    let d = svm.get_account(&programdata_of(program)).unwrap().data;
    (d[12] == 1).then(|| Address::try_from(&d[13..45]).unwrap())
}
/// Loader v3 buffer: u32 tag 1 || Option<authority> || ELF.
pub fn put_buffer(svm: &mut LiteSVM, authority: &Address, elf: &[u8]) -> Address {
    let b = Address::new_unique();
    let mut d = vec![1, 0, 0, 0, 1];
    d.extend_from_slice(authority.as_ref());
    d.extend_from_slice(elf);
    put(svm, b, a(LOADER), d, false);
    b
}
pub fn ping(svm: &mut LiteSVM, payer: &Keypair, program: &Address) -> Vec<String> {
    let ix = Instruction { program_id: *program, accounts: vec![], data: vec![] };
    send(svm, payer, ix).expect("ping").logs
}

fn coption(k: Option<&Address>) -> Vec<u8> {
    match k {
        Some(k) => { let mut v = vec![1, 0, 0, 0]; v.extend_from_slice(k.as_ref()); v }
        None => vec![0; 36],
    }
}
/// SPL mint (82 bytes, same base layout for Token-2022 without extensions).
pub fn put_mint(svm: &mut LiteSVM, token_program: &str, mint_auth: Option<&Address>, freeze: Option<&Address>, supply: u64) -> Address {
    let m = Address::new_unique();
    let mut d = coption(mint_auth);
    d.extend_from_slice(&supply.to_le_bytes());
    d.push(6); // decimals
    d.push(1); // initialized
    d.extend(coption(freeze));
    assert_eq!(d.len(), 82);
    put(svm, m, a(token_program), d, false);
    m
}
/// SPL token account (165 bytes).
pub fn put_token_account(svm: &mut LiteSVM, token_program: &str, mint: &Address, owner: &Address, amount: u64) -> Address {
    let t = Address::new_unique();
    let mut d = Vec::with_capacity(165);
    d.extend_from_slice(mint.as_ref());
    d.extend_from_slice(owner.as_ref());
    d.extend_from_slice(&amount.to_le_bytes());
    d.extend(vec![0; 36]); // delegate
    d.push(1); // state = initialized
    d.extend(vec![0; 12]); // is_native
    d.extend(vec![0; 8]); // delegated_amount
    d.extend(vec![0; 36]); // close_authority
    assert_eq!(d.len(), 165);
    put(svm, t, a(token_program), d, false);
    t
}
pub fn token_amount(svm: &LiteSVM, t: &Address) -> u64 { u64::from_le_bytes(svm.get_account(t).unwrap().data[64..72].try_into().unwrap()) }
pub fn mint_authority(svm: &LiteSVM, m: &Address, freeze: bool) -> Option<Address> {
    let d = svm.get_account(m).unwrap().data;
    let o = if freeze { 46 } else { 0 };
    (d[o] == 1).then(|| Address::try_from(&d[o + 4..o + 36]).unwrap())
}

pub fn vault_owner(e: &Env) -> Address { Address::try_from(&e.svm.get_account(&e.vault).unwrap().data[8..40]).unwrap() }
pub fn advance_clock(svm: &mut LiteSVM, secs: i64) {
    let mut c = svm.get_sysvar::<solana_clock::Clock>();
    c.unix_timestamp += secs;
    c.slot += 1;
    svm.set_sysvar(&c);
}
