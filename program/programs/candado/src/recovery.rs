//! Recovery (Falcon-only, time-delayed, owner can cancel) and owner rotation (owner + Falcon).
use crate::{
    actions::FalconSig,
    error::CandadoError,
    falcon::verify_falcon,
    message::{args_hash, Action},
    state::{PendingRecovery, Vault},
};
use anchor_lang::prelude::*;

#[event]
pub struct RecoveryStarted {
    pub vault: Pubkey,
    pub new_owner: Pubkey,
    pub eta: i64,
}
#[event]
pub struct RecoveryCancelled {
    pub vault: Pubkey,
    pub new_owner: Pubkey,
}
#[event]
pub struct RecoveryCompleted {
    pub vault: Pubkey,
    pub old_owner: Pubkey,
    pub new_owner: Pubkey,
}
#[event]
pub struct OwnerRotated {
    pub vault: Pubkey,
    pub old_owner: Pubkey,
    pub new_owner: Pubkey,
}

/// Falcon only, any fee payer. args: new_owner (32). keys: [vault].
/// The fee payer is deliberately NOT hashed so a relayer can submit for the Falcon holder.
pub fn handle_init_recovery(
    ctx: Context<InitRecovery>,
    new_owner: Pubkey,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let vk = ctx.accounts.vault.key();
    require!(
        ctx.accounts.vault.pending_recovery.is_none(),
        CandadoError::RecoveryAlreadyPending
    );
    let ah = args_hash(new_owner.as_ref(), &[vk]);
    verify_falcon(
        &mut ctx.accounts.vault,
        &vk,
        Action::InitRecovery,
        &ah,
        nonce,
        expiry_slot,
        &sig,
    )?;
    let v = &mut ctx.accounts.vault;
    let eta = Clock::get()?
        .unix_timestamp
        .checked_add(v.recovery_delay_secs)
        .ok_or(CandadoError::RecoveryNotReady)?;
    v.pending_recovery = Some(PendingRecovery {
        new_owner,
        new_falcon_hash: None,
        eta_unix: eta,
    });
    emit!(RecoveryStarted {
        vault: vk,
        new_owner,
        eta
    });
    Ok(())
}

#[derive(Accounts)]
pub struct InitRecovery<'info> {
    /// Anyone; pays the fee only.
    pub payer: Signer<'info>,
    #[account(mut)]
    pub vault: Box<Account<'info, Vault>>,
}

/// Owner (Ed25519) only: stops a recovery started by someone who stole the Falcon key.
pub fn handle_cancel_recovery(ctx: Context<CancelRecovery>) -> Result<()> {
    let v = &mut ctx.accounts.vault;
    let p = v
        .pending_recovery
        .take()
        .ok_or(CandadoError::NoPendingRecovery)?;
    emit!(RecoveryCancelled {
        vault: v.key(),
        new_owner: p.new_owner
    });
    Ok(())
}

#[derive(Accounts)]
pub struct CancelRecovery<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
}

/// Anyone, once now >= eta. owner := new_owner. The Falcon key is unchanged.
pub fn handle_complete_recovery(ctx: Context<CompleteRecovery>) -> Result<()> {
    let v = &mut ctx.accounts.vault;
    let p = v
        .pending_recovery
        .as_ref()
        .ok_or(CandadoError::NoPendingRecovery)?;
    require!(
        Clock::get()?.unix_timestamp >= p.eta_unix,
        CandadoError::RecoveryNotReady
    );
    let (old_owner, new_owner) = (v.owner, p.new_owner);
    v.owner = new_owner;
    v.pending_recovery = None;
    emit!(RecoveryCompleted {
        vault: v.key(),
        old_owner,
        new_owner
    });
    Ok(())
}

#[derive(Accounts)]
pub struct CompleteRecovery<'info> {
    /// Anyone; pays the fee only.
    pub payer: Signer<'info>,
    #[account(mut)]
    pub vault: Box<Account<'info, Vault>>,
}

/// Owner + Falcon. args: new_owner (32). keys: [owner, vault].
pub fn handle_rotate_owner(
    ctx: Context<RotateOwner>,
    new_owner: Pubkey,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let vk = ctx.accounts.vault.key();
    let old_owner = ctx.accounts.owner.key();
    let ah = args_hash(new_owner.as_ref(), &[old_owner, vk]);
    verify_falcon(
        &mut ctx.accounts.vault,
        &vk,
        Action::RotateOwner,
        &ah,
        nonce,
        expiry_slot,
        &sig,
    )?;
    ctx.accounts.vault.owner = new_owner;
    emit!(OwnerRotated {
        vault: vk,
        old_owner,
        new_owner
    });
    Ok(())
}

#[derive(Accounts)]
pub struct RotateOwner<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
}
