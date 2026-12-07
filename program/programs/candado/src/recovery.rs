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

pub(crate) fn recovery_deadline(now: i64, delay: i64) -> Result<i64> {
    now.checked_add(delay)
        .ok_or_else(|| error!(CandadoError::RecoveryDelayOverflow))
}

fn ready(now: i64, eta: i64) -> bool {
    now >= eta
}

fn validate_new_owner(vault: &Vault, vault_key: &Pubkey, new_owner: &Pubkey) -> Result<()> {
    let signer = Pubkey::create_program_address(
        &[b"signer", vault_key.as_ref(), &[vault.signer_bump]],
        &crate::ID,
    )
    .map_err(|_| error!(CandadoError::InvalidNewOwner))?;
    // Other programs may supply signers through CPI. Exclude only known unusable owners here.
    require!(
        *new_owner != Pubkey::default() && new_owner != vault_key && *new_owner != signer,
        CandadoError::InvalidNewOwner
    );
    Ok(())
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
    validate_new_owner(&ctx.accounts.vault, &vk, &new_owner)?;
    let eta = recovery_deadline(
        Clock::get()?.unix_timestamp,
        ctx.accounts.vault.recovery_delay_secs,
    )?;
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

/// Current owner only, up to the public deadline.
pub fn handle_cancel_recovery(ctx: Context<CancelRecovery>) -> Result<()> {
    let v = &mut ctx.accounts.vault;
    let p = v
        .pending_recovery
        .as_ref()
        .ok_or(CandadoError::NoPendingRecovery)?;
    require!(
        !ready(Clock::get()?.unix_timestamp, p.eta_unix),
        CandadoError::RecoveryWindowClosed
    );
    let new_owner = p.new_owner;
    v.pending_recovery = None;
    // Invalidate earlier approvals without blocking finalization in an exhausted vault.
    v.nonce = v.nonce.saturating_add(1);
    emit!(RecoveryCancelled {
        vault: v.key(),
        new_owner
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
        ready(Clock::get()?.unix_timestamp, p.eta_unix),
        CandadoError::RecoveryNotReady
    );
    let (old_owner, new_owner) = (v.owner, p.new_owner);
    v.owner = new_owner;
    v.pending_recovery = None;
    v.nonce = v.nonce.saturating_add(1);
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
    require!(
        ctx.accounts.vault.pending_recovery.is_none(),
        CandadoError::RecoveryAlreadyPending
    );
    validate_new_owner(&ctx.accounts.vault, &vk, &new_owner)?;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovery_has_one_boundary_for_cancellation_and_completion() {
        assert!(!ready(59, 60));
        assert!(ready(60, 60));
        assert!(ready(61, 60));
    }

    #[test]
    fn recovery_deadline_rejects_timestamp_overflow() {
        assert_eq!(recovery_deadline(i64::MAX - 60, 60).unwrap(), i64::MAX);
        assert!(recovery_deadline(i64::MAX - 59, 60).is_err());
    }

    #[test]
    fn owner_validation_excludes_reserved_addresses_and_allows_other_pdas() {
        let address = Pubkey::new_from_array([1; 32]);
        let (signer, signer_bump) =
            Pubkey::find_program_address(&[b"signer", address.as_ref()], &crate::ID);
        let vault = Vault {
            owner: Pubkey::new_from_array([2; 32]),
            falcon_prepared: [0; 1024],
            falcon_pubkey_hash: [0; 32],
            status: crate::state::VaultStatus::Active,
            nonce: 1,
            recovery_delay_secs: 3600,
            pending_recovery: None,
            label: [0; 32],
            vault_id: 0,
            bump: 0,
            signer_bump,
            demo: false,
        };
        for key in [Pubkey::default(), address, signer] {
            assert!(validate_new_owner(&vault, &address, &key).is_err());
        }
        let other_program = Pubkey::new_from_array([3; 32]);
        let (cpi_owner, _) = Pubkey::find_program_address(&[b"example"], &other_program);
        assert!(validate_new_owner(&vault, &address, &cpi_owner).is_ok());
    }
}
