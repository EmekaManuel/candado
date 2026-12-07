//! Vault core tests (Prompt 2): create + activate. Real Falcon-512 signatures (pqcrypto-falcon).
//!
//! Build first:  cd program && cargo build-sbf --arch v3 --tools-version v1.56 && ../demo/beacon/build.sh
//! Then:         cd program/tests && cargo test
mod common;
use common::*;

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
    let sig = other.sign(&message(&a(DEVNET_GENESIS), &e.vault, INIT, 0, 1000, &ah));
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
    assert_err(send(&mut e.svm, &mallory, ix).map(|s| s.cu), "NotOwner");
}

#[test]
fn short_recovery_delay_and_bad_pubkey_are_rejected() {
    let mut e = setup();
    let ix = create_ix(&e.owner.pubkey(), &e.vault, 1, &e.key.pk, 60);
    assert_err(send(&mut e.svm, &e.owner, ix).map(|s| s.cu), "RecoveryDelayTooShort");
    let ix = create_ix(&e.owner.pubkey(), &e.vault, 1, &vec![0u8; 897], 3600);
    assert_err(send(&mut e.svm, &e.owner, ix).map(|s| s.cu), "BadFalconPubkey");
    let ix = create_ix(&e.owner.pubkey(), &e.vault, 1, &e.key.pk[..500], 3600);
    assert_err(send(&mut e.svm, &e.owner, ix).map(|s| s.cu), "BadFalconPubkey");
}

/// Runs the real SBF verifier (built without overflow checks, as upstream ships and benchmarks it)
/// against 384 corrupted signatures and 64 messages that differ from the signed one. None may verify,
/// and the untouched signature must still verify afterwards.
#[test]
fn sbf_verifier_rejects_corrupted_signatures_and_messages() {
    let mut e = setup();
    create(&mut e);
    let good = init_sig(&e, DEVNET_GENESIS, &e.vault, 0, 1000);
    let mut x: u64 = 0x9e37_79b9_7f4a_7c15; // deterministic xorshift, no extra dev-deps
    let mut next = || { x ^= x << 13; x ^= x >> 7; x ^= x << 17; x };
    for i in 0..384 {
        let mut bad = good.clone();
        let pos = if i < 16 { i } else { 1 + (next() as usize) % (bad.len() - 1) };
        let flip = ((next() % 255) + 1) as u8;
        bad[pos] ^= flip;
        let r = activate(&mut e, 0, 1000, &bad);
        assert!(r.is_err(), "corrupted signature (byte {pos} ^ {flip:#04x}) verified");
    }
    for k in 1..=64u64 {
        // Same signature, different signed field (expiry): the rebuilt message differs.
        assert_err(activate(&mut e, 0, 1000 + k, &good), "BadFalconSignature");
    }
    assert_eq!(vault_status_nonce(&e), (0, 0), "nothing changed");
    activate(&mut e, 0, 1000, &good).expect("the untouched signature still verifies");
    assert_eq!(vault_status_nonce(&e), (1, 1));
}
