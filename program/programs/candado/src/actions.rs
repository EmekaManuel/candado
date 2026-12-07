//! Falcon + owner actions. Each one:
//!   1. builds args_hash = sha256(canonical args || account keys, in the order listed in its doc),
//!   2. calls verify_falcon (nonce, status, expiry, Falcon signature; then nonce += 1),
//!   3. CPIs with the vault signer PDA [b"signer", vault] as signer.
//!
//! Sysvars and program accounts other than the token program are not hashed: they are fixed by
//! address constraints. The exact args/keys for every action are in docs/MESSAGE_FORMAT.md.
use crate::{
    error::CandadoError,
    falcon::verify_falcon,
    message::{args_hash, Action},
    state::{AuthorityKind, Vault},
};
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{bpf_loader_upgradeable, program::invoke_signed};
use anchor_lang::system_program;
use anchor_spl::token_2022::{self, spl_token_2022::instruction::AuthorityType};
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use solana_falcon512::FALCON_512_SIGNATURE_LEN;
use solana_sha256_hasher::hash;

pub type FalconSig = [u8; FALCON_512_SIGNATURE_LEN];

#[event]
pub struct ActionExecuted {
    pub vault: Pubkey,
    pub action: u8,
    /// Nonce consumed by this action (vault.nonce is now nonce + 1).
    pub nonce: u64,
    /// Program, mint or destination the action touched.
    pub target: Pubkey,
    pub amount: u64,
}

/// Rebuild args_hash, run verify_falcon, return nothing. Shared by every action.
fn authorize(
    vault: &mut Account<Vault>,
    action: Action,
    args: &[u8],
    keys: &[Pubkey],
    nonce: u64,
    expiry_slot: u64,
    sig: &FalconSig,
) -> Result<()> {
    let ah = args_hash(args, keys);
    let vk = vault.key();
    verify_falcon(vault, &vk, action, &ah, nonce, expiry_slot, sig)
}

fn emit_action(vault: Pubkey, action: Action, nonce: u64, target: Pubkey, amount: u64) {
    emit!(ActionExecuted {
        vault,
        action: action as u8,
        nonce,
        target,
        amount
    });
}

// ----------------------------------------------------------------------------- upgrade_program

/// The loader v3 buffer header is its state tag and optional authority public key.
const BUFFER_METADATA_LEN: usize = 37;

fn upgrade_buffer_digest(data: &[u8], authority: &Pubkey) -> Result<[u8; 32]> {
    require!(
        data.len() > BUFFER_METADATA_LEN && data[..4] == 1u32.to_le_bytes() && data[4] == 1,
        CandadoError::InvalidUpgradeBuffer
    );
    require!(
        &data[5..BUFFER_METADATA_LEN] == authority.as_ref(),
        CandadoError::WrongAuthority
    );
    Ok(hash(&data[BUFFER_METADATA_LEN..]).to_bytes())
}

/// args: SHA-256 of the loader buffer payload. keys: [owner, vault, vault_signer, program, program_data, buffer, spill]
pub fn handle_upgrade_program(
    ctx: Context<UpgradeProgram>,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let a = &ctx.accounts;
    // The loader consumes a successful upgrade's buffer. Preserve StaleNonce on replays.
    require!(nonce == a.vault.nonce, CandadoError::StaleNonce);
    require_keys_eq!(
        *a.buffer.owner,
        bpf_loader_upgradeable::ID,
        CandadoError::InvalidUpgradeBuffer
    );
    let keys = [
        a.owner.key(),
        a.vault.key(),
        a.vault_signer.key(),
        a.program.key(),
        a.program_data.key(),
        a.buffer.key(),
        a.spill.key(),
    ];
    let digest = upgrade_buffer_digest(&a.buffer.try_borrow_data()?, &a.vault_signer.key())?;
    authorize(
        &mut ctx.accounts.vault,
        Action::Upgrade,
        &digest,
        &keys,
        nonce,
        expiry_slot,
        &sig,
    )?;

    let a = &ctx.accounts;
    let vk = a.vault.key();
    let ix = bpf_loader_upgradeable::upgrade(
        a.program.key,
        a.buffer.key,
        a.vault_signer.key,
        a.spill.key,
    );
    invoke_signed(
        &ix,
        &[
            a.program_data.to_account_info(),
            a.program.to_account_info(),
            a.buffer.to_account_info(),
            a.spill.to_account_info(),
            a.rent.to_account_info(),
            a.clock.to_account_info(),
            a.vault_signer.to_account_info(),
        ],
        &[&[b"signer", vk.as_ref(), &[a.vault.signer_bump]]],
    )?;
    emit_action(vk, Action::Upgrade, nonce, a.program.key(), 0);
    Ok(())
}

#[derive(Accounts)]
pub struct UpgradeProgram<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: PDA [b"signer", vault]; the upgrade authority.
    #[account(seeds = [b"signer", vault.key().as_ref()], bump = vault.signer_bump)]
    pub vault_signer: UncheckedAccount<'info>,
    /// CHECK: upgradeable program; the loader validates it during the CPI.
    #[account(mut, owner = bpf_loader_upgradeable::ID @ CandadoError::NotUpgradeableProgram)]
    pub program: UncheckedAccount<'info>,
    /// CHECK: must be the program's ProgramData PDA.
    #[account(mut, address = bpf_loader_upgradeable::get_program_data_address(program.key) @ CandadoError::WrongProgramData)]
    pub program_data: UncheckedAccount<'info>,
    /// CHECK: the handler checks buffer owner, state, authority and payload after checking nonce.
    #[account(mut)]
    pub buffer: UncheckedAccount<'info>,
    /// CHECK: receives the buffer's lamports. May be the owner.
    #[account(mut)]
    pub spill: UncheckedAccount<'info>,
    pub rent: Sysvar<'info, Rent>,
    pub clock: Sysvar<'info, Clock>,
    /// CHECK: address-constrained.
    #[account(address = bpf_loader_upgradeable::ID)]
    pub bpf_loader: UncheckedAccount<'info>,
}

// ----------------------------------------------------------------------- set_program_authority

/// args: [make_immutable as u8]. keys: [owner, vault, vault_signer, program, program_data, new_authority?]
/// (new_authority only when present).
pub fn handle_set_program_authority(
    ctx: Context<SetProgramAuthority>,
    make_immutable: bool,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let a = &ctx.accounts;
    let new = a.new_authority.as_ref().map(|x| x.key());
    require!(
        make_immutable == new.is_none(),
        CandadoError::ImmutableFlagMismatch
    );
    let mut keys = vec![
        a.owner.key(),
        a.vault.key(),
        a.vault_signer.key(),
        a.program.key(),
        a.program_data.key(),
    ];
    keys.extend(new);
    authorize(
        &mut ctx.accounts.vault,
        Action::SetProgramAuthority,
        &[make_immutable as u8],
        &keys,
        nonce,
        expiry_slot,
        &sig,
    )?;

    let a = &ctx.accounts;
    let vk = a.vault.key();
    let ix = bpf_loader_upgradeable::set_upgrade_authority(
        a.program.key,
        a.vault_signer.key,
        new.as_ref(),
    );
    let mut infos = vec![
        a.program_data.to_account_info(),
        a.vault_signer.to_account_info(),
    ];
    if let Some(n) = &a.new_authority {
        infos.push(n.to_account_info());
    }
    invoke_signed(
        &ix,
        &infos,
        &[&[b"signer", vk.as_ref(), &[a.vault.signer_bump]]],
    )?;
    emit_action(vk, Action::SetProgramAuthority, nonce, a.program.key(), 0);
    Ok(())
}

#[derive(Accounts)]
pub struct SetProgramAuthority<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: PDA [b"signer", vault]; current upgrade authority.
    #[account(seeds = [b"signer", vault.key().as_ref()], bump = vault.signer_bump)]
    pub vault_signer: UncheckedAccount<'info>,
    /// CHECK: upgradeable program.
    #[account(owner = bpf_loader_upgradeable::ID @ CandadoError::NotUpgradeableProgram)]
    pub program: UncheckedAccount<'info>,
    /// CHECK: must be the program's ProgramData PDA.
    #[account(mut, address = bpf_loader_upgradeable::get_program_data_address(program.key) @ CandadoError::WrongProgramData)]
    pub program_data: UncheckedAccount<'info>,
    /// CHECK: new upgrade authority. Omit (pass the Candado program id) together with
    /// make_immutable = true to make the program immutable.
    pub new_authority: Option<UncheckedAccount<'info>>,
    /// CHECK: address-constrained.
    #[account(address = bpf_loader_upgradeable::ID)]
    pub bpf_loader: UncheckedAccount<'info>,
}

// ------------------------------------------------------------------------------------ mint_to

/// args: amount u64 LE. keys: [owner, vault, vault_signer, mint, to, token_program]
pub fn handle_mint_to(
    ctx: Context<MintToCtx>,
    amount: u64,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let a = &ctx.accounts;
    let keys = [
        a.owner.key(),
        a.vault.key(),
        a.vault_signer.key(),
        a.mint.key(),
        a.to.key(),
        a.token_program.key(),
    ];
    authorize(
        &mut ctx.accounts.vault,
        Action::MintTo,
        &amount.to_le_bytes(),
        &keys,
        nonce,
        expiry_slot,
        &sig,
    )?;

    let a = &ctx.accounts;
    let vk = a.vault.key();
    let seeds: &[&[u8]] = &[b"signer", vk.as_ref(), &[a.vault.signer_bump]];
    token_2022::mint_to(
        CpiContext::new_with_signer(
            a.token_program.key(),
            token_2022::MintTo {
                mint: a.mint.to_account_info(),
                to: a.to.to_account_info(),
                authority: a.vault_signer.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )?;
    emit_action(vk, Action::MintTo, nonce, a.mint.key(), amount);
    Ok(())
}

#[derive(Accounts)]
pub struct MintToCtx<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: PDA [b"signer", vault]; the mint authority.
    #[account(seeds = [b"signer", vault.key().as_ref()], bump = vault.signer_bump)]
    pub vault_signer: UncheckedAccount<'info>,
    #[account(mut, mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = mint, token::token_program = token_program)]
    pub to: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

// ------------------------------------------------------------------------- set_mint_authority

/// args: [kind u8] || borsh Option<Pubkey> (0, or 1 || 32 bytes). keys: [owner, vault, vault_signer, mint, token_program]
pub fn handle_set_mint_authority(
    ctx: Context<SetMintAuthority>,
    kind: AuthorityKind,
    new_authority: Option<Pubkey>,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let auth_type = match kind {
        AuthorityKind::MintAuthority => AuthorityType::MintTokens,
        AuthorityKind::FreezeAuthority => AuthorityType::FreezeAccount,
        AuthorityKind::ProgramUpgrade => return err!(CandadoError::InvalidAuthorityKind),
    };
    let mut args = vec![kind as u8];
    match new_authority {
        None => args.push(0),
        Some(k) => {
            args.push(1);
            args.extend_from_slice(k.as_ref());
        }
    }
    let a = &ctx.accounts;
    let keys = [
        a.owner.key(),
        a.vault.key(),
        a.vault_signer.key(),
        a.mint.key(),
        a.token_program.key(),
    ];
    authorize(
        &mut ctx.accounts.vault,
        Action::SetMintAuthority,
        &args,
        &keys,
        nonce,
        expiry_slot,
        &sig,
    )?;

    let a = &ctx.accounts;
    let vk = a.vault.key();
    let seeds: &[&[u8]] = &[b"signer", vk.as_ref(), &[a.vault.signer_bump]];
    token_2022::set_authority(
        CpiContext::new_with_signer(
            a.token_program.key(),
            token_2022::SetAuthority {
                current_authority: a.vault_signer.to_account_info(),
                account_or_mint: a.mint.to_account_info(),
            },
            &[seeds],
        ),
        auth_type,
        new_authority,
    )?;
    emit_action(vk, Action::SetMintAuthority, nonce, a.mint.key(), 0);
    Ok(())
}

#[derive(Accounts)]
pub struct SetMintAuthority<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: PDA [b"signer", vault]; current mint/freeze authority.
    #[account(seeds = [b"signer", vault.key().as_ref()], bump = vault.signer_bump)]
    pub vault_signer: UncheckedAccount<'info>,
    #[account(mut, mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    pub token_program: Interface<'info, TokenInterface>,
}

// -------------------------------------------------------------------------------- transfer_sol

/// args: amount u64 LE. keys: [owner, vault, vault_signer, to]
pub fn handle_transfer_sol(
    ctx: Context<TransferSol>,
    amount: u64,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let a = &ctx.accounts;
    let keys = [
        a.owner.key(),
        a.vault.key(),
        a.vault_signer.key(),
        a.to.key(),
    ];
    authorize(
        &mut ctx.accounts.vault,
        Action::TransferSol,
        &amount.to_le_bytes(),
        &keys,
        nonce,
        expiry_slot,
        &sig,
    )?;

    let a = &ctx.accounts;
    let vk = a.vault.key();
    let seeds: &[&[u8]] = &[b"signer", vk.as_ref(), &[a.vault.signer_bump]];
    system_program::transfer(
        CpiContext::new_with_signer(
            a.system_program.key(),
            system_program::Transfer {
                from: a.vault_signer.to_account_info(),
                to: a.to.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )?;
    emit_action(vk, Action::TransferSol, nonce, a.to.key(), amount);
    Ok(())
}

#[derive(Accounts)]
pub struct TransferSol<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: PDA [b"signer", vault]; the treasury (system-owned, no data).
    #[account(mut, seeds = [b"signer", vault.key().as_ref()], bump = vault.signer_bump)]
    pub vault_signer: UncheckedAccount<'info>,
    /// CHECK: any destination; bound by args_hash.
    #[account(mut)]
    pub to: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

// ------------------------------------------------------------------------------ transfer_token

/// args: amount u64 LE. keys: [owner, vault, vault_signer, mint, from, to, token_program]
pub fn handle_transfer_token(
    ctx: Context<TransferToken>,
    amount: u64,
    nonce: u64,
    expiry_slot: u64,
    sig: FalconSig,
) -> Result<()> {
    let a = &ctx.accounts;
    let keys = [
        a.owner.key(),
        a.vault.key(),
        a.vault_signer.key(),
        a.mint.key(),
        a.from.key(),
        a.to.key(),
        a.token_program.key(),
    ];
    authorize(
        &mut ctx.accounts.vault,
        Action::TransferToken,
        &amount.to_le_bytes(),
        &keys,
        nonce,
        expiry_slot,
        &sig,
    )?;

    let a = &ctx.accounts;
    let vk = a.vault.key();
    let seeds: &[&[u8]] = &[b"signer", vk.as_ref(), &[a.vault.signer_bump]];
    token_2022::transfer_checked(
        CpiContext::new_with_signer(
            a.token_program.key(),
            token_2022::TransferChecked {
                from: a.from.to_account_info(),
                mint: a.mint.to_account_info(),
                to: a.to.to_account_info(),
                authority: a.vault_signer.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        a.mint.decimals,
    )?;
    emit_action(vk, Action::TransferToken, nonce, a.to.key(), amount);
    Ok(())
}

#[derive(Accounts)]
pub struct TransferToken<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ CandadoError::NotOwner)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: PDA [b"signer", vault]; owner of the `from` token account.
    #[account(seeds = [b"signer", vault.key().as_ref()], bump = vault.signer_bump)]
    pub vault_signer: UncheckedAccount<'info>,
    #[account(mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = mint, token::authority = vault_signer, token::token_program = token_program)]
    pub from: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = mint, token::token_program = token_program)]
    pub to: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrade_buffer_digest_commits_to_entire_payload() {
        let authority = Pubkey::new_from_array([0x6b; 32]);
        let payload = [0x85, 0x00, 0x01, 0x00];
        let mut buffer = 1u32.to_le_bytes().to_vec();
        buffer.push(1);
        buffer.extend_from_slice(authority.as_ref());
        buffer.extend_from_slice(&payload);

        let digest = upgrade_buffer_digest(&buffer, &authority).unwrap();
        assert_eq!(digest, hash(&payload).to_bytes());
        for offset in BUFFER_METADATA_LEN..buffer.len() {
            let mut different_payload = buffer.clone();
            different_payload[offset] ^= 1;
            assert_ne!(
                upgrade_buffer_digest(&different_payload, &authority).unwrap(),
                digest
            );
        }
        assert!(upgrade_buffer_digest(&buffer[..BUFFER_METADATA_LEN], &authority).is_err());
    }
}
