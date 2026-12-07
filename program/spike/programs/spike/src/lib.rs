//! Falcon-512 go/no-go spike. NOT product code.
use anchor_lang::prelude::*;
use solana_falcon512::{
    Falcon512PreparedPubkey, Falcon512Pubkey, Falcon512Signature, FALCON_512_PREPARED_PUBKEY_LEN,
    FALCON_512_PUBKEY_LEN, FALCON_512_SIGNATURE_LEN,
};

declare_id!("Bb4u2nf91cDUJiSwYd3g3fms3MjqfRCb8grSZcdci6sC");

/// 8 (discriminator) + 1024 prepared key. Offset 8 keeps 2-byte alignment.
pub const KEY_ACCOUNT_SPACE: usize = 8 + FALCON_512_PREPARED_PUBKEY_LEN;

#[program]
pub mod spike {
    use super::*;

    /// Prepare the 897-byte wire key and store the 1024-byte prepared form in a PDA.
    pub fn store_key(ctx: Context<StoreKey>, pubkey: [u8; FALCON_512_PUBKEY_LEN]) -> Result<()> {
        let pk = Falcon512Pubkey::<false>::from_bytes(pubkey);
        let prepared = pk
            .try_prepare_pubkey()
            .map_err(|_| error!(SpikeError::BadPubkey))?;
        let mut data = ctx.accounts.key_account.try_borrow_mut_data()?;
        data[8..8 + FALCON_512_PREPARED_PUBKEY_LEN].copy_from_slice(&prepared.as_bytes()[..]);
        Ok(())
    }

    /// Verify `sig` over `msg` against the stored prepared key (zero-copy borrow).
    pub fn verify(
        ctx: Context<Verify>,
        sig: [u8; FALCON_512_SIGNATURE_LEN],
        msg: Vec<u8>,
    ) -> Result<()> {
        let data = ctx.accounts.key_account.try_borrow_data()?;
        let prepared =
            Falcon512PreparedPubkey::<false>::try_from_slice(&data[8..8 + FALCON_512_PREPARED_PUBKEY_LEN])
                .map_err(|_| error!(SpikeError::BadPubkey))?;
        let signature = Falcon512Signature::from_ref(&sig);
        let ok = signature.verify_with_prepared(&msg, prepared);
        require!(ok, SpikeError::BadFalconSignature);
        msg!("falcon verified");
        Ok(())
    }
}

#[derive(Accounts)]
pub struct StoreKey<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: created here as a PDA owned by this program; raw bytes, no discriminator logic needed.
    #[account(
        init, payer = payer, space = KEY_ACCOUNT_SPACE,
        seeds = [b"key", payer.key().as_ref()], bump,
        owner = crate::ID
    )]
    pub key_account: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Verify<'info> {
    /// CHECK: PDA derived from the payer; owner checked by seeds + owner constraint.
    #[account(seeds = [b"key", payer.key().as_ref()], bump, owner = crate::ID)]
    pub key_account: UncheckedAccount<'info>,
    pub payer: Signer<'info>,
}

#[error_code]
pub enum SpikeError {
    #[msg("Falcon signature did not verify")]
    BadFalconSignature,
    #[msg("Falcon public key invalid or not prepared")]
    BadPubkey,
}
