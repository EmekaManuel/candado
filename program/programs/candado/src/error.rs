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
    // ---- Prompt 3 (appended to keep earlier error numbers stable) ----
    #[msg("Authority kind not valid for this instruction")]
    InvalidAuthorityKind,
    #[msg("make_immutable must be true exactly when no new authority is given")]
    ImmutableFlagMismatch,
    #[msg("Program account is not an upgradeable program")]
    NotUpgradeableProgram,
    #[msg("ProgramData account does not belong to this program")]
    WrongProgramData,
    #[msg("Account is not an initialized SPL Token / Token-2022 mint")]
    NotAMint,
    // ---- Prompt 4 ----
    #[msg("A recovery is already pending")]
    RecoveryAlreadyPending,
    #[msg("No recovery is pending")]
    NoPendingRecovery,
    #[msg("Staged key has not been approved by the current Falcon key")]
    StagedKeyNotAuthorized,
    #[msg("The upgrade buffer is invalid")]
    InvalidUpgradeBuffer,
    #[msg("The recovery cancellation window has ended")]
    RecoveryWindowClosed,
    #[msg("The recovery deadline is out of range")]
    RecoveryDelayOverflow,
    #[msg("The replacement owner must be able to authorize vault actions")]
    InvalidNewOwner,
}
