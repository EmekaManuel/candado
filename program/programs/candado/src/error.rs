use anchor_lang::prelude::*;

#[error_code]
pub enum CandadoError {
    #[msg("Falcon signature did not verify")]
    BadFalconSignature,
    #[msg("Nonce does not match the vault's current nonce")]
    StaleNonce,
    #[msg("Signature expired (expiry slot has passed)")]
    Expired,
    #[msg("Authority is not controlled by this vault")]
    WrongAuthority,
    #[msg("Vault is not active")]
    NotActive,
    #[msg("Vault is already active")]
    AlreadyActive,
    #[msg("Recovery delay has not elapsed")]
    RecoveryNotReady,
    #[msg("Falcon public key is malformed")]
    BadFalconPubkey,
    #[msg("Recovery delay is below the minimum")]
    RecoveryDelayTooShort,
    #[msg("Caller is not the vault owner")]
    NotOwner,
}
