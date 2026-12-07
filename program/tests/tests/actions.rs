//! Prompt 3: register_authority and the Falcon + owner actions.
//! Every action runs the same matrix: happy path; missing owner signature; bad Falcon signature;
//! Falcon signature for a different action; same action with a swapped account (args_hash differs);
//! replayed signature (StaleNonce).
mod common;
use common::*;

const EXP: u64 = 10_000;

#[derive(Clone)]
struct Case {
    name: &'static str,
    action: u8,
    /// canonical args hashed into args_hash
    args: Vec<u8>,
    /// account keys hashed into args_hash, in order
    keys: Vec<Address>,
    /// borsh args placed before (nonce, expiry, sig) in instruction data
    data_args: Vec<u8>,
    metas: Vec<AccountMeta>,
}
impl Case {
    fn ix(&self, nonce: u64, expiry: u64, sig: &[u8]) -> Instruction {
        let mut d = disc(self.name).to_vec();
        d.extend_from_slice(&self.data_args);
        d.extend_from_slice(&nonce.to_le_bytes());
        d.extend_from_slice(&expiry.to_le_bytes());
        d.extend_from_slice(sig);
        Instruction { program_id: pid(), accounts: self.metas.clone(), data: d }
    }
}
fn sign(e: &Env, c: &Case, action: u8, nonce: u64) -> Vec<u8> {
    e.key.sign(&message(&a(DEVNET_GENESIS), &e.vault, action, nonce, EXP, &args_hash(&c.args, &c.keys)))
}

struct Fx {
    e: Env,
    /// the case that gets signed
    a: Case,
    /// same action, one account swapped
    b: Case,
    check: fn(&mut Env, &Case),
}

fn ro(k: Address) -> AccountMeta { AccountMeta::new_readonly(k, false) }
fn w(k: Address) -> AccountMeta { AccountMeta::new(k, false) }
fn owner_meta(k: Address) -> AccountMeta { AccountMeta::new_readonly(k, true) }

// ----------------------------------------------------------------------------------- matrix

fn t_happy(mk: fn() -> Fx) {
    let mut f = mk();
    let sig = sign(&f.e, &f.a, f.a.action, 1);
    let ix = f.a.ix(1, EXP, &sig);
    let s = send(&mut f.e.svm, &f.e.owner, ix).unwrap_or_else(|e| panic!("{} failed:\n{e}", f.a.name));
    assert_eq!(vault_status_nonce(&f.e).1, 2, "nonce incremented");
    println!("{}: CU={} tx_size={}", f.a.name, s.cu, s.size);
    (f.check)(&mut f.e, &f.a);
}
fn t_missing_owner_signature(mk: fn() -> Fx) {
    let mut f = mk();
    let sig = sign(&f.e, &f.a, f.a.action, 1);
    let mut ix = f.a.ix(1, EXP, &sig);
    let owner = f.e.owner.pubkey();
    for m in ix.accounts.iter_mut().filter(|m| m.pubkey == owner) {
        m.is_signer = false;
    }
    let mallory = Keypair::new();
    f.e.svm.airdrop(&mallory.pubkey(), 1_000_000_000).unwrap();
    assert_err(send(&mut f.e.svm, &mallory, ix), "AccountNotSigner");
    assert_eq!(vault_status_nonce(&f.e).1, 1);
}
fn t_bad_falcon_signature(mk: fn() -> Fx) {
    let mut f = mk();
    let mut sig = sign(&f.e, &f.a, f.a.action, 1);
    sig[200] ^= 0x10;
    let ix = f.a.ix(1, EXP, &sig);
    assert_err(send(&mut f.e.svm, &f.e.owner, ix), "BadFalconSignature");
}
fn t_signature_for_other_action(mk: fn() -> Fx) {
    let mut f = mk();
    let other = if f.a.action == TRANSFER_SOL { TRANSFER_TOKEN } else { TRANSFER_SOL };
    let sig = sign(&f.e, &f.a, other, 1);
    let ix = f.a.ix(1, EXP, &sig);
    assert_err(send(&mut f.e.svm, &f.e.owner, ix), "BadFalconSignature");
}
fn t_swapped_account(mk: fn() -> Fx) {
    let mut f = mk();
    let sig = sign(&f.e, &f.a, f.a.action, 1);
    let ix = f.b.ix(1, EXP, &sig);
    assert_err(send(&mut f.e.svm, &f.e.owner, ix), "BadFalconSignature");
    assert_eq!(vault_status_nonce(&f.e).1, 1);
}
fn t_replay(mk: fn() -> Fx) {
    let mut f = mk();
    let sig = sign(&f.e, &f.a, f.a.action, 1);
    let ix = f.a.ix(1, EXP, &sig);
    send(&mut f.e.svm, &f.e.owner, ix.clone()).expect("first use");
    assert_err(send(&mut f.e.svm, &f.e.owner, ix), "StaleNonce");
    assert_eq!(vault_status_nonce(&f.e).1, 2);
}

macro_rules! matrix {
    ($m:ident, $fx:path) => {
        mod $m {
            use super::*;
            #[test] fn happy_path() { t_happy($fx) }
            #[test] fn missing_owner_signature() { t_missing_owner_signature($fx) }
            #[test] fn bad_falcon_signature() { t_bad_falcon_signature($fx) }
            #[test] fn signature_for_other_action() { t_signature_for_other_action($fx) }
            #[test] fn swapped_account() { t_swapped_account($fx) }
            #[test] fn replayed_signature_is_stale_nonce() { t_replay($fx) }
        }
    };
}

// --------------------------------------------------------------------------------- fixtures

fn upgrade_case(e: &Env, program: Address, buffer: Address) -> Case {
    let (o, vs) = (e.owner.pubkey(), signer_pda(&e.vault));
    let pd = programdata_of(&program);
    Case {
        name: "upgrade_program",
        action: UPGRADE,
        args: sha(&[&e.svm.get_account(&buffer).unwrap().data[37..]]).to_vec(),
        // spill = owner (saves a key in the tx)
        keys: vec![o, e.vault, vs, program, pd, buffer, o],
        data_args: vec![],
        metas: vec![
            AccountMeta::new(o, true), w(e.vault), ro(vs), w(program), w(pd), w(buffer), AccountMeta::new(o, true),
            ro(a(RENT)), ro(a(CLOCK)), ro(a(LOADER)),
        ],
    }
}
fn fx_upgrade() -> Fx {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let program = deploy_beacon(&mut e.svm, Some(vs));
    let v2 = std::fs::read(BEACON_V2).unwrap();
    let b1 = put_buffer(&mut e.svm, &vs, &v2);
    let b2 = put_buffer(&mut e.svm, &vs, &v2);
    let (ca, cb) = (upgrade_case(&e, program, b1), upgrade_case(&e, program, b2));
    Fx {
        e,
        a: ca,
        b: cb,
        check: |e, c| {
            let program = c.keys[3];
            e.svm.warp_to_slot(200); // upgraded code is visible from the next slot
            let owner = e.owner.insecure_clone();
            let logs = ping(&mut e.svm, &owner, &program);
            assert!(logs.iter().any(|l| l.contains("beacon v2")), "expected beacon v2, got {logs:?}");
        },
    }
}

fn set_prog_auth_case(e: &Env, program: Address, new: Option<Address>) -> Case {
    let (o, vs) = (e.owner.pubkey(), signer_pda(&e.vault));
    let pd = programdata_of(&program);
    let flag = new.is_none() as u8;
    let mut keys = vec![o, e.vault, vs, program, pd];
    keys.extend(new);
    Case {
        name: "set_program_authority",
        action: SET_PROGRAM_AUTHORITY,
        args: vec![flag],
        keys,
        data_args: vec![flag],
        // Anchor optional account: the program id stands for None
        metas: vec![owner_meta(o), w(e.vault), ro(vs), ro(program), w(pd), ro(new.unwrap_or(pid())), ro(a(LOADER))],
    }
}
fn fx_set_program_authority() -> Fx {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let program = deploy_beacon(&mut e.svm, Some(vs));
    let (n1, n2) = (Address::new_unique(), Address::new_unique());
    let (ca, cb) = (set_prog_auth_case(&e, program, Some(n1)), set_prog_auth_case(&e, program, Some(n2)));
    Fx {
        e,
        a: ca,
        b: cb,
        check: |e, c| assert_eq!(programdata_authority(&e.svm, &c.keys[3]), Some(c.keys[5])),
    }
}

fn mint_to_case(e: &Env, tp: &str, mint: Address, to: Address, amount: u64) -> Case {
    let (o, vs) = (e.owner.pubkey(), signer_pda(&e.vault));
    let tp = a(tp);
    Case {
        name: "mint_to",
        action: MINT_TO,
        args: amount.to_le_bytes().to_vec(),
        keys: vec![o, e.vault, vs, mint, to, tp],
        data_args: amount.to_le_bytes().to_vec(),
        metas: vec![owner_meta(o), w(e.vault), ro(vs), w(mint), w(to), ro(tp)],
    }
}
fn fx_mint_to_with(tp: &'static str) -> Fx {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let mint = put_mint(&mut e.svm, tp, Some(&vs), None, 0);
    let holder = Address::new_unique();
    let t1 = put_token_account(&mut e.svm, tp, &mint, &holder, 0);
    let t2 = put_token_account(&mut e.svm, tp, &mint, &holder, 0);
    let (ca, cb) = (mint_to_case(&e, tp, mint, t1, 500), mint_to_case(&e, tp, mint, t2, 500));
    Fx { e, a: ca, b: cb, check: |e, c| assert_eq!(token_amount(&e.svm, &c.keys[4]), 500) }
}
fn fx_mint_to() -> Fx { fx_mint_to_with(TOKEN) }

fn set_mint_auth_case(e: &Env, mint: Address, kind: u8, new: Option<Address>) -> Case {
    let (o, vs) = (e.owner.pubkey(), signer_pda(&e.vault));
    let tp = a(TOKEN);
    let mut args = vec![kind];
    match new {
        None => args.push(0),
        Some(k) => { args.push(1); args.extend_from_slice(k.as_ref()); }
    }
    Case {
        name: "set_mint_authority",
        action: SET_MINT_AUTHORITY,
        args: args.clone(),
        keys: vec![o, e.vault, vs, mint, tp],
        data_args: args,
        metas: vec![owner_meta(o), w(e.vault), ro(vs), w(mint), ro(tp)],
    }
}
fn fx_set_mint_authority() -> Fx {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let m1 = put_mint(&mut e.svm, TOKEN, Some(&vs), Some(&vs), 0);
    let m2 = put_mint(&mut e.svm, TOKEN, Some(&vs), Some(&vs), 0);
    let n = Address::new_unique();
    let (ca, cb) = (set_mint_auth_case(&e, m1, 1, Some(n)), set_mint_auth_case(&e, m2, 1, Some(n)));
    Fx {
        e,
        a: ca,
        b: cb,
        check: |e, c| {
            let new = Address::try_from(&c.args[2..34]).unwrap();
            assert_eq!(mint_authority(&e.svm, &c.keys[3], false), Some(new));
            assert_eq!(mint_authority(&e.svm, &c.keys[3], true), Some(c.keys[2]), "freeze authority untouched");
        },
    }
}

fn transfer_sol_case(e: &Env, to: Address, amount: u64) -> Case {
    let (o, vs) = (e.owner.pubkey(), signer_pda(&e.vault));
    Case {
        name: "transfer_sol",
        action: TRANSFER_SOL,
        args: amount.to_le_bytes().to_vec(),
        keys: vec![o, e.vault, vs, to],
        data_args: amount.to_le_bytes().to_vec(),
        metas: vec![owner_meta(o), w(e.vault), w(vs), w(to), ro(Address::default())],
    }
}
fn fx_transfer_sol() -> Fx {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    e.svm.airdrop(&vs, 2_000_000_000).unwrap();
    let (d1, d2) = (Address::new_unique(), Address::new_unique());
    let (ca, cb) = (transfer_sol_case(&e, d1, 100_000_000), transfer_sol_case(&e, d2, 100_000_000));
    Fx { e, a: ca, b: cb, check: |e, c| assert_eq!(e.svm.get_balance(&c.keys[3]), Some(100_000_000)) }
}

fn transfer_token_case(e: &Env, mint: Address, from: Address, to: Address, amount: u64) -> Case {
    let (o, vs) = (e.owner.pubkey(), signer_pda(&e.vault));
    let tp = a(TOKEN);
    Case {
        name: "transfer_token",
        action: TRANSFER_TOKEN,
        args: amount.to_le_bytes().to_vec(),
        keys: vec![o, e.vault, vs, mint, from, to, tp],
        data_args: amount.to_le_bytes().to_vec(),
        metas: vec![owner_meta(o), w(e.vault), ro(vs), ro(mint), w(from), w(to), ro(tp)],
    }
}
fn fx_transfer_token() -> Fx {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let mint = put_mint(&mut e.svm, TOKEN, Some(&Address::new_unique()), None, 1000);
    let from = put_token_account(&mut e.svm, TOKEN, &mint, &vs, 1000);
    let holder = Address::new_unique();
    let t1 = put_token_account(&mut e.svm, TOKEN, &mint, &holder, 0);
    let t2 = put_token_account(&mut e.svm, TOKEN, &mint, &holder, 0);
    let (ca, cb) = (transfer_token_case(&e, mint, from, t1, 300), transfer_token_case(&e, mint, from, t2, 300));
    Fx {
        e,
        a: ca,
        b: cb,
        check: |e, c| {
            assert_eq!(token_amount(&e.svm, &c.keys[5]), 300);
            assert_eq!(token_amount(&e.svm, &c.keys[4]), 700);
        },
    }
}

matrix!(upgrade_program, fx_upgrade);
matrix!(set_program_authority, fx_set_program_authority);
matrix!(mint_to, fx_mint_to);
matrix!(set_mint_authority, fx_set_mint_authority);
matrix!(transfer_sol, fx_transfer_sol);
matrix!(transfer_token, fx_transfer_token);

// ------------------------------------------------------------------------- extra action tests

#[test]
fn mint_to_token_2022() {
    t_happy(|| fx_mint_to_with(TOKEN_2022))
}

#[test]
fn set_program_authority_to_none_needs_explicit_flag() {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let program = deploy_beacon(&mut e.svm, Some(vs));
    // flag set but a new authority given -> mismatch
    let mut bad = set_prog_auth_case(&e, program, Some(Address::new_unique()));
    bad.data_args = vec![1];
    bad.args = vec![1];
    let sig = sign(&e, &bad, SET_PROGRAM_AUTHORITY, 1);
    assert_err(send(&mut e.svm, &e.owner, bad.ix(1, EXP, &sig)), "ImmutableFlagMismatch");
    // no new authority and no flag -> mismatch
    let mut bad = set_prog_auth_case(&e, program, None);
    bad.data_args = vec![0];
    bad.args = vec![0];
    let sig = sign(&e, &bad, SET_PROGRAM_AUTHORITY, 1);
    assert_err(send(&mut e.svm, &e.owner, bad.ix(1, EXP, &sig)), "ImmutableFlagMismatch");
    // explicit flag -> immutable
    let ok = set_prog_auth_case(&e, program, None);
    let sig = sign(&e, &ok, SET_PROGRAM_AUTHORITY, 1);
    send(&mut e.svm, &e.owner, ok.ix(1, EXP, &sig)).expect("make immutable");
    assert_eq!(programdata_authority(&e.svm, &program), None);
}

#[test]
fn set_freeze_authority() {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let m = put_mint(&mut e.svm, TOKEN, Some(&vs), Some(&vs), 0);
    let n = Address::new_unique();
    let c = set_mint_auth_case(&e, m, 2, Some(n));
    let sig = sign(&e, &c, SET_MINT_AUTHORITY, 1);
    send(&mut e.svm, &e.owner, c.ix(1, EXP, &sig)).expect("set freeze authority");
    assert_eq!(mint_authority(&e.svm, &m, true), Some(n));
    assert_eq!(mint_authority(&e.svm, &m, false), Some(vs));
}

#[test]
fn set_mint_authority_rejects_program_upgrade_kind() {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let m = put_mint(&mut e.svm, TOKEN, Some(&vs), None, 0);
    let c = set_mint_auth_case(&e, m, 0, Some(Address::new_unique()));
    let sig = sign(&e, &c, SET_MINT_AUTHORITY, 1);
    assert_err(send(&mut e.svm, &e.owner, c.ix(1, EXP, &sig)), "InvalidAuthorityKind");
}

#[test]
fn failed_cpi_does_not_consume_nonce() {
    // Falcon check passes but the loader rejects the buffer (wrong buffer authority):
    // the whole tx reverts, so the nonce is unchanged and the signature can't be "burned".
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let program = deploy_beacon(&mut e.svm, Some(vs));
    let v2 = std::fs::read(BEACON_V2).unwrap();
    let wrong = put_buffer(&mut e.svm, &Address::new_unique(), &v2);
    let c = upgrade_case(&e, program, wrong);
    let sig = sign(&e, &c, UPGRADE, 1);
    assert!(send(&mut e.svm, &e.owner, c.ix(1, EXP, &sig)).is_err());
    assert_eq!(vault_status_nonce(&e).1, 1);
}

#[test]
fn actions_need_an_active_vault() {
    let mut e = setup();
    create(&mut e); // Pending, nonce 0
    let vs = signer_pda(&e.vault);
    e.svm.airdrop(&vs, 2_000_000_000).unwrap();
    let c = transfer_sol_case(&e, Address::new_unique(), 1_000_000);
    let sig = sign(&e, &c, TRANSFER_SOL, 0);
    assert_err(send(&mut e.svm, &e.owner, c.ix(0, EXP, &sig)), "NotActive");
}

// ------------------------------------------------------------------------- register_authority

fn record_pda(vault: &Address, asset: &Address, kind: u8) -> Address {
    Address::find_program_address(&[b"asset", vault.as_ref(), asset.as_ref(), &[kind]], &pid()).0
}
fn register_ix(o: Address, vault: Address, asset: Address, program_data: Option<Address>, kind: u8) -> Instruction {
    let mut d = disc("register_authority").to_vec();
    d.push(kind);
    Instruction {
        program_id: pid(),
        data: d,
        accounts: vec![
            AccountMeta::new(o, true), ro(vault), ro(signer_pda(&vault)), ro(asset),
            ro(program_data.unwrap_or(pid())), w(record_pda(&vault, &asset, kind)), ro(Address::default()),
        ],
    }
}

#[test]
fn register_program_mint_and_freeze() {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let program = deploy_beacon(&mut e.svm, Some(vs));
    let s = send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, program, Some(programdata_of(&program)), 0)).expect("register program");
    println!("register_authority: CU={} tx_size={}", s.cu, s.size);
    let rec = e.svm.get_account(&record_pda(&e.vault, &program, 0)).expect("record created");
    assert_eq!(&rec.data[8..40], e.vault.as_ref());
    assert_eq!(&rec.data[40..72], program.as_ref());
    assert_eq!(rec.data[72], 0);

    for tp in [TOKEN, TOKEN_2022] {
        let m = put_mint(&mut e.svm, tp, Some(&vs), Some(&vs), 0);
        send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, m, None, 1)).expect("register mint authority");
        send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, m, None, 2)).expect("register freeze authority (same mint)");
    }
    assert_eq!(vault_status_nonce(&e).1, 1, "register does not use a Falcon nonce");
}

#[test]
fn register_rejects_authority_not_held_by_vault() {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let someone = Address::new_unique();
    let program = deploy_beacon(&mut e.svm, Some(someone));
    assert_err(send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, program, Some(programdata_of(&program)), 0)), "WrongAuthority");
    let immutable = deploy_beacon(&mut e.svm, None);
    assert_err(send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, immutable, Some(programdata_of(&immutable)), 0)), "WrongAuthority");
    // freeze authority held by the vault, mint authority not
    let m = put_mint(&mut e.svm, TOKEN, Some(&someone), Some(&vs), 0);
    assert_err(send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, m, None, 1)), "WrongAuthority");
    send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, m, None, 2)).expect("freeze is held");
    // programdata of a different program
    let other = deploy_beacon(&mut e.svm, Some(vs));
    assert_err(send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, program, Some(programdata_of(&other)), 0)), "WrongProgramData");
    // a token account is not a mint
    let mint = put_mint(&mut e.svm, TOKEN, Some(&vs), None, 0);
    let ta = put_token_account(&mut e.svm, TOKEN, &mint, &vs, 0);
    assert_err(send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, ta, None, 1)), "NotAMint");
}

#[test]
fn register_needs_active_vault_and_owner() {
    let mut e = setup();
    create(&mut e);
    let vs = signer_pda(&e.vault);
    let program = deploy_beacon(&mut e.svm, Some(vs));
    assert_err(send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, program, Some(programdata_of(&program)), 0)), "NotActive");
}

// ------------------------------------------------------------------- end-to-end beacon upgrade

fn loader_set_authority_ix(program: &Address, current: &Address, new: &Address) -> Instruction {
    Instruction {
        program_id: a(LOADER),
        data: vec![4, 0, 0, 0],
        accounts: vec![w(programdata_of(program)), AccountMeta::new_readonly(*current, true), ro(*new)],
    }
}
fn loader_upgrade_ix(program: &Address, buffer: &Address, authority: &Address, spill: &Address) -> Instruction {
    Instruction {
        program_id: a(LOADER),
        data: vec![3, 0, 0, 0],
        accounts: vec![
            w(programdata_of(program)), w(*program), w(*buffer), w(*spill), ro(a(RENT)), ro(a(CLOCK)),
            AccountMeta::new_readonly(*authority, true),
        ],
    }
}

/// The demo story: beacon starts with a single Ed25519 upgrade key; the key holder moves the
/// authority to the vault signer; after that the old key alone can do nothing, and the upgrade to
/// v2 goes through Candado with owner + Falcon.
#[test]
fn beacon_single_key_to_candado_upgrade_v2() {
    let mut e = active_env();
    let vs = signer_pda(&e.vault);
    let deployer = Keypair::new();
    e.svm.airdrop(&deployer.pubkey(), 5_000_000_000).unwrap();
    let program = deploy_beacon(&mut e.svm, Some(deployer.pubkey()));
    let logs = ping(&mut e.svm, &deployer, &program);
    assert!(logs.iter().any(|l| l.contains("beacon v1")));

    // 1. move upgrade authority to the vault signer (normal loader SetAuthority by the old key)
    send(&mut e.svm, &deployer, loader_set_authority_ix(&program, &deployer.pubkey(), &vs)).expect("set authority");
    assert_eq!(programdata_authority(&e.svm, &program), Some(vs));
    // 2. register it
    send(&mut e.svm, &e.owner, register_ix(e.owner.pubkey(), e.vault, program, Some(programdata_of(&program)), 0)).expect("register");
    // 3. buffer with v2, authority = vault signer
    let v2 = std::fs::read(BEACON_V2).unwrap();
    let buffer = put_buffer(&mut e.svm, &vs, &v2);
    // 4. the old key alone is now useless
    assert!(send(&mut e.svm, &deployer, loader_upgrade_ix(&program, &buffer, &deployer.pubkey(), &deployer.pubkey())).is_err());
    // 5. "try without Falcon": owner signs but the Falcon signature is garbage
    let c = upgrade_case(&e, program, buffer);
    assert_err(send(&mut e.svm, &e.owner, c.ix(1, EXP, &[0x39; 666])), "BadFalconSignature");
    // 6. owner + Falcon -> upgrade
    let sig = sign(&e, &c, UPGRADE, 1);
    let s = send(&mut e.svm, &e.owner, c.ix(1, EXP, &sig)).expect("upgrade through candado");
    println!("e2e upgrade_program: CU={} tx_size={}", s.cu, s.size);
    e.svm.warp_to_slot(200);
    let owner = e.owner.insecure_clone();
    let logs = ping(&mut e.svm, &owner, &program);
    assert!(logs.iter().any(|l| l.contains("beacon v2")), "{logs:?}");
}
