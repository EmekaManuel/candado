//! The one place a Falcon signature is checked. Every Falcon-protected instruction calls
//! `verify_falcon`; nothing else touches `solana_falcon512`.
use crate::{
    error::CandadoError,
    message::{build_message, Action, CLUSTER_GENESIS_HASH},
    state::{Vault, VaultStatus},
};
use anchor_lang::prelude::*;
use solana_falcon512::{Falcon512PreparedPubkey, Falcon512Signature, FALCON_512_SIGNATURE_LEN};

/// Order of checks (each is a distinct error so clients can tell replays from forgeries):
/// 1. nonce == vault.nonce            else StaleNonce
/// 2. status matches the action       else NotActive / AlreadyActive
/// 3. clock.slot <= expiry_slot       else Expired
/// 4. rebuild message, verify Falcon  else BadFalconSignature
/// 5. nonce += 1 (only after success)
pub fn verify_falcon(
    vault: &mut Vault,
    vault_key: &Pubkey,
    action: Action,
    args_hash: &[u8; 32],
    nonce: u64,
    expiry_slot: u64,
    sig: &[u8; FALCON_512_SIGNATURE_LEN],
) -> Result<()> {
    require!(nonce == vault.nonce, CandadoError::StaleNonce);
    match (action, vault.status) {
        (Action::Init, VaultStatus::Pending) => {}
        (Action::Init, VaultStatus::Active) => return err!(CandadoError::AlreadyActive),
        (_, VaultStatus::Active) => {}
        (_, VaultStatus::Pending) => return err!(CandadoError::NotActive),
    }
    require!(Clock::get()?.slot <= expiry_slot, CandadoError::Expired);

    let msg = build_message(
        &CLUSTER_GENESIS_HASH.to_bytes(),
        &crate::ID,
        vault_key,
        action,
        nonce,
        expiry_slot,
        args_hash,
    );
    // Owned, properly aligned copy on the heap (not zero-copy out of account data).
    let prepared = Box::new(Falcon512PreparedPubkey::<false>::from_bytes(
        vault.falcon_prepared,
    ));
    let signature = Falcon512Signature::from_ref(sig);
    require!(
        signature.verify_with_prepared(&msg, &prepared),
        CandadoError::BadFalconSignature
    );
    vault.nonce = vault.nonce.checked_add(1).ok_or(CandadoError::StaleNonce)?;
    Ok(())
}
