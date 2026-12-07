//! Falcon key rotation in three transactions (an 897-byte key and a 666-byte signature don't fit in
//! one legacy tx):
//!   1. stage_falcon_key(pubkey)      owner only; prepares the new key into StagedKey [b"staged", vault]
//!   2. rotate_falcon_key             owner + OLD Falcon key over ROTATE_FALCON; approves the staged hash
//!   3. activate_rotated_key          owner + NEW Falcon key over ROTATE_FALCON (proof of
//!      possession); swaps the key into the vault and closes StagedKey
use crate::{
    actions::FalconSig,
    error::CandadoError,
    falcon::{bump_nonce, check_falcon, verify_falcon},
    message::{args_hash, Action},
    prepare_pubkey_into,
    state::{StagedKey, Vault, VaultStatus},
};
use anchor_lang::prelude::*;
use solana_falcon512::FALCON_512_PUBKEY_LEN;
use solana_sha256_hasher::hash;

/// Phase byte appended to args so the old-key approval and the new-key proof of possession can
/// never be confused, even though both use action ROTATE_FALCON.
const PHASE_APPROVE: u8 = 0;
const PHASE_POSSESSION: u8 = 1;

#[event]
pub struct FalconKeyStaged {
    pub vault: Pubkey,
    pub new_falcon_hash: [u8; 32],
}
#[event]
pub struct FalconKeyRotated {
    pub vault: Pubkey,
    pub old_falcon_hash: [u8; 32],
    pub new_falcon_hash: [u8; 32],
}

pub fn handle_stage_falcon_key(ctx: Context<StageFalconKey>, falcon_pubkey: Vec<u8>) -> Result<()> {
    require!(
        ctx.accounts.vault.status == VaultStatus::Active,
        CandadoError::NotActive
    );
    require!(
        falcon_pubkey.len() == FALCON_512_PUBKEY_LEN,
        CandadoError::BadFalconPubkey
    );
    let s = &mut ctx.accounts.staged_key;
    s.vault = ctx.accounts.vault.key();
    prepare_pubkey_into(&falcon_pubkey, &mut s.falcon_prepared)?;
    s.falcon_pubkey_hash = hash(falcon_pubkey.as_slice()).to_bytes();
    // (Re)staging always resets approval: the old key must approve this exact key.
    s.authorized = false;
    s.bump = ctx.bumps.staged_key;
    emit!(FalconKeyStaged {
        vault: s.vault,
        new_falcon_hash: s.falcon_pubkey_hash
    });
    Ok(())
}

#[derive(Accounts)]
pub struct StageFalconKey<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(
        init_if_needed, payer = owner, space = 8 + StagedKey::INIT_SPACE,
        seeds = [b"staged", vault.key().as_ref()], bump
    )]
    pub staged_key: Box<Account<'info, StagedKey>>,
    pub system_program: Program<'info, System>,
}

/// args: new_falcon_hash (32) || 0x00. keys: [owner, vault, staged_key]. Signed by the OLD key.
pub fn handle_rotate_falcon_key(
    ctx: Context<RotateFalconKey>,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let a = &ctx.accounts;
    let new_hash = a.staged_key.falcon_pubkey_hash;
    let mut args = new_hash.to_vec();
    args.push(PHASE_APPROVE);
    let ah = args_hash(&args, &[a.owner.key(), a.vault.key(), a.staged_key.key()]);
    let vk = a.vault.key();
    verify_falcon(
        &mut ctx.accounts.vault,
        &vk,
        Action::RotateFalcon,
        &ah,
        nonce,
        expiry_slot,
        &sig,
    )?;
    ctx.accounts.staged_key.authorized = true;
    Ok(())
}

#[derive(Accounts)]
pub struct RotateFalconKey<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [b"staged", vault.key().as_ref()], bump = staged_key.bump)]
    pub staged_key: Box<Account<'info, StagedKey>>,
}

/// args: new_falcon_hash (32) || 0x01. keys: [owner, vault, staged_key]. Signed by the NEW key.
pub fn handle_activate_rotated_key(
    ctx: Context<ActivateRotatedKey>,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let a = &ctx.accounts;
    require!(
        a.vault.pending_recovery.is_none(),
        CandadoError::RecoveryAlreadyPending
    );
    require!(
        a.staged_key.authorized,
        CandadoError::StagedKeyNotAuthorized
    );
    let new_hash = a.staged_key.falcon_pubkey_hash;
    let mut args = new_hash.to_vec();
    args.push(PHASE_POSSESSION);
    let ah = args_hash(&args, &[a.owner.key(), a.vault.key(), a.staged_key.key()]);
    let vk = a.vault.key();
    check_falcon(
        &a.vault,
        &vk,
        &a.staged_key.falcon_prepared,
        Action::RotateFalcon,
        &ah,
        nonce,
        expiry_slot,
        &sig,
    )?;

    let staged = &ctx.accounts.staged_key;
    let v = &mut ctx.accounts.vault;
    let old_hash = v.falcon_pubkey_hash;
    v.falcon_prepared = staged.falcon_prepared;
    v.falcon_pubkey_hash = staged.falcon_pubkey_hash;
    bump_nonce(v)?;
    emit!(FalconKeyRotated {
        vault: vk,
        old_falcon_hash: old_hash,
        new_falcon_hash: new_hash
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ActivateRotatedKey<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, close = owner, seeds = [b"staged", vault.key().as_ref()], bump = staged_key.bump)]
    pub staged_key: Box<Account<'info, StagedKey>>,
}
