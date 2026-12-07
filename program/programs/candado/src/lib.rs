pub mod actions;
pub mod error;
pub mod falcon;
pub mod message;
pub mod register;
pub mod state;

pub use actions::*;
use anchor_lang::prelude::*;
use error::CandadoError;
use message::{args_hash, Action};
pub use register::*;
use solana_falcon512::{Falcon512Pubkey, FALCON_512_PUBKEY_LEN, FALCON_512_SIGNATURE_LEN};
use solana_sha256_hasher::hash;
use state::{AuthorityKind, Vault, VaultStatus, MIN_RECOVERY_DELAY_SECS};

declare_id!("Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd");

#[program]
pub mod candado {
    use super::*;

    /// Owner creates a Pending vault. The raw Falcon key is prepared onchain; the 897-byte key is
    /// sent in this tx on its own (see PROGRESS.md for tx-size numbers).
    pub fn create_vault(
        ctx: Context<CreateVault>,
        vault_id: u64,
        falcon_pubkey: Vec<u8>,
        recovery_delay_secs: i64,
        label: [u8; 32],
    ) -> Result<()> {
        require!(
            recovery_delay_secs >= MIN_RECOVERY_DELAY_SECS,
            CandadoError::RecoveryDelayTooShort
        );
        // Vec (heap) instead of [u8; 897]: a by-value array blows the 4 KiB SBF stack frame.
        require!(
            falcon_pubkey.len() == FALCON_512_PUBKEY_LEN,
            CandadoError::BadFalconPubkey
        );
        let vault_key = ctx.accounts.vault.key();
        let (_, signer_bump) =
            Pubkey::find_program_address(&[b"signer", vault_key.as_ref()], &crate::ID);
        let v = &mut ctx.accounts.vault;
        v.owner = ctx.accounts.owner.key();
        prepare_pubkey_into(&falcon_pubkey, &mut v.falcon_prepared)?;
        v.falcon_pubkey_hash = hash(falcon_pubkey.as_slice()).to_bytes();
        v.status = VaultStatus::Pending;
        v.nonce = 0;
        v.recovery_delay_secs = recovery_delay_secs;
        v.pending_recovery = None;
        v.label = label;
        v.vault_id = vault_id;
        v.bump = ctx.bumps.vault;
        v.signer_bump = signer_bump;
        emit!(VaultCreated {
            vault: vault_key,
            owner: v.owner,
            vault_id
        });
        Ok(())
    }

    /// Proof of possession: Falcon signature over an INIT message. Pending -> Active, nonce 0 -> 1.
    pub fn activate_vault(
        ctx: Context<ActivateVault>,
        nonce: u64,
        expiry_slot: u64,
        falcon_sig: [u8; FALCON_512_SIGNATURE_LEN],
    ) -> Result<()> {
        let vault_key = ctx.accounts.vault.key();
        let ah = args_hash(&[], &[ctx.accounts.owner.key(), vault_key]);
        let v = &mut ctx.accounts.vault;
        falcon::verify_falcon(
            v,
            &vault_key,
            Action::Init,
            &ah,
            nonce,
            expiry_slot,
            &falcon_sig,
        )?;
        v.status = VaultStatus::Active;
        emit!(VaultActivated {
            vault: vault_key,
            nonce: v.nonce
        });
        Ok(())
    }

    pub fn register_authority(ctx: Context<RegisterAuthority>, kind: AuthorityKind) -> Result<()> {
        register::handle_register_authority(ctx, kind)
    }

    pub fn upgrade_program(
        ctx: Context<UpgradeProgram>,
        nonce: u64,
        expiry_slot: u64,
        falcon_sig: FalconSig,
    ) -> Result<()> {
        actions::handle_upgrade_program(ctx, nonce, expiry_slot, falcon_sig)
    }

    pub fn set_program_authority(
        ctx: Context<SetProgramAuthority>,
        make_immutable: bool,
        nonce: u64,
        expiry_slot: u64,
        falcon_sig: FalconSig,
    ) -> Result<()> {
        actions::handle_set_program_authority(ctx, make_immutable, nonce, expiry_slot, falcon_sig)
    }

    pub fn mint_to(
        ctx: Context<MintToCtx>,
        amount: u64,
        nonce: u64,
        expiry_slot: u64,
        falcon_sig: FalconSig,
    ) -> Result<()> {
        actions::handle_mint_to(ctx, amount, nonce, expiry_slot, falcon_sig)
    }

    pub fn set_mint_authority(
        ctx: Context<SetMintAuthority>,
        kind: AuthorityKind,
        new_authority: Option<Pubkey>,
        nonce: u64,
        expiry_slot: u64,
        falcon_sig: FalconSig,
    ) -> Result<()> {
        actions::handle_set_mint_authority(ctx, kind, new_authority, nonce, expiry_slot, falcon_sig)
    }

    pub fn transfer_sol(
        ctx: Context<TransferSol>,
        amount: u64,
        nonce: u64,
        expiry_slot: u64,
        falcon_sig: FalconSig,
    ) -> Result<()> {
        actions::handle_transfer_sol(ctx, amount, nonce, expiry_slot, falcon_sig)
    }

    pub fn transfer_token(
        ctx: Context<TransferToken>,
        amount: u64,
        nonce: u64,
        expiry_slot: u64,
        falcon_sig: FalconSig,
    ) -> Result<()> {
        actions::handle_transfer_token(ctx, amount, nonce, expiry_slot, falcon_sig)
    }
}

/// Separate frame: preparing a key needs ~2 KiB of scratch (NTT buffer) on top of the 1 KiB output.
#[inline(never)]
fn prepare_pubkey_into(raw: &[u8], out: &mut [u8; state::FALCON_PREPARED_LEN]) -> Result<()> {
    let Ok(pk) = Falcon512Pubkey::<false>::try_from_slice(raw) else {
        return err!(CandadoError::BadFalconPubkey);
    };
    match pk.try_prepare_pubkey() {
        Ok(prepared) => out.copy_from_slice(&prepared.as_bytes()[..]),
        Err(_) => return err!(CandadoError::BadFalconPubkey),
    }
    Ok(())
}

#[derive(Accounts)]
#[instruction(vault_id: u64)]
pub struct CreateVault<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        init, payer = owner, space = 8 + Vault::INIT_SPACE,
        seeds = [b"vault", owner.key().as_ref(), vault_id.to_le_bytes().as_ref()], bump
    )]
    pub vault: Box<Account<'info, Vault>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ActivateVault<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
}

#[event]
pub struct VaultCreated {
    pub vault: Pubkey,
    pub owner: Pubkey,
    pub vault_id: u64,
}

#[event]
pub struct VaultActivated {
    pub vault: Pubkey,
    pub nonce: u64,
}
