//! register_authority: record that the vault signer PDA already holds an authority.
//! Moves nothing, so no Falcon signature. The user first moves the authority to the vault signer
//! (loader SetAuthority / SPL set_authority); this instruction checks it onchain.
use crate::{
    error::CandadoError,
    state::{AuthorityKind, AuthorityRecord, Vault, VaultStatus},
};
use anchor_lang::prelude::*;
use anchor_lang::solana_program::bpf_loader_upgradeable;

const TOKEN_PROGRAM: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

#[event]
pub struct AuthorityRegistered {
    pub vault: Pubkey,
    pub asset: Pubkey,
    pub kind: u8,
}

pub fn handle_register_authority(
    ctx: Context<RegisterAuthority>,
    kind: AuthorityKind,
) -> Result<()> {
    let a = &ctx.accounts;
    require!(
        a.vault.status == VaultStatus::Active,
        CandadoError::NotActive
    );
    let signer = a.vault_signer.key();
    match kind {
        AuthorityKind::ProgramUpgrade => {
            let pd = a
                .program_data
                .as_ref()
                .ok_or(CandadoError::WrongProgramData)?;
            check_program_upgrade_authority(&a.asset, pd, &signer)?
        }
        AuthorityKind::MintAuthority | AuthorityKind::FreezeAuthority => {
            check_mint_authority(&a.asset, kind, &signer)?
        }
    }
    let r = &mut ctx.accounts.record;
    r.vault = ctx.accounts.vault.key();
    r.asset = ctx.accounts.asset.key();
    r.kind = kind;
    r.registered_at = Clock::get()?.unix_timestamp;
    r.bump = ctx.bumps.record;
    emit!(AuthorityRegistered {
        vault: r.vault,
        asset: r.asset,
        kind: kind as u8
    });
    Ok(())
}

/// Program account (loader v3): u32 tag 2 || programdata address.
/// ProgramData: u32 tag 3 || slot u64 || Option tag u8 || authority (offset 13).
fn check_program_upgrade_authority(
    program: &AccountInfo,
    program_data: &AccountInfo,
    signer: &Pubkey,
) -> Result<()> {
    require_keys_eq!(
        *program.owner,
        bpf_loader_upgradeable::ID,
        CandadoError::NotUpgradeableProgram
    );
    let p = program.try_borrow_data()?;
    require!(
        p.len() >= 36 && p[0..4] == [2, 0, 0, 0],
        CandadoError::NotUpgradeableProgram
    );
    require!(
        p[4..36] == program_data.key.as_ref()[..],
        CandadoError::WrongProgramData
    );
    require_keys_eq!(
        *program_data.owner,
        bpf_loader_upgradeable::ID,
        CandadoError::WrongProgramData
    );
    let d = program_data.try_borrow_data()?;
    require!(
        d.len() >= 45 && d[0..4] == [3, 0, 0, 0],
        CandadoError::WrongProgramData
    );
    require!(
        d[12] == 1 && d[13..45] == signer.as_ref()[..],
        CandadoError::WrongAuthority
    );
    Ok(())
}

/// SPL Token / Token-2022 base mint layout (first 82 bytes are identical):
/// mint_authority COption (u32 tag + 32) at 0, supply u64 at 36, decimals at 44,
/// is_initialized at 45, freeze_authority COption (u32 tag + 32) at 46.
fn check_mint_authority(mint: &AccountInfo, kind: AuthorityKind, signer: &Pubkey) -> Result<()> {
    require!(
        *mint.owner == TOKEN_PROGRAM || *mint.owner == TOKEN_2022_PROGRAM,
        CandadoError::NotAMint
    );
    let d = mint.try_borrow_data()?;
    require!(d.len() >= 82 && d[45] == 1, CandadoError::NotAMint);
    // Token-2022 token accounts are 165+ bytes with an account-type byte; mints are 82, or > 165 with
    // account type 1 at offset 165.
    require!(
        d.len() == 82 || (d.len() > 165 && d[165] == 1),
        CandadoError::NotAMint
    );
    let off = if kind == AuthorityKind::MintAuthority {
        0
    } else {
        46
    };
    require!(
        d[off..off + 4] == [1, 0, 0, 0] && d[off + 4..off + 36] == signer.as_ref()[..],
        CandadoError::WrongAuthority
    );
    Ok(())
}

#[derive(Accounts)]
#[instruction(kind: AuthorityKind)]
pub struct RegisterAuthority<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: PDA [b"signer", vault].
    #[account(seeds = [b"signer", vault.key().as_ref()], bump = vault.signer_bump)]
    pub vault_signer: UncheckedAccount<'info>,
    /// CHECK: the program id or mint; parsed by hand and owner-checked.
    pub asset: UncheckedAccount<'info>,
    /// CHECK: ProgramData of `asset`; required for ProgramUpgrade, omitted for mints.
    pub program_data: Option<UncheckedAccount<'info>>,
    #[account(
        init, payer = owner, space = 8 + AuthorityRecord::INIT_SPACE,
        seeds = [b"asset", vault.key().as_ref(), asset.key().as_ref(), &[kind as u8]], bump
    )]
    pub record: Account<'info, AuthorityRecord>,
    pub system_program: Program<'info, System>,
}
