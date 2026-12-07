use anchor_lang::prelude::*;

pub const FALCON_PREPARED_LEN: usize = 1024;
pub const MIN_RECOVERY_DELAY_SECS: i64 = 3600;
/// Only for vaults created with `demo = true` (the UI labels them).
pub const MIN_DEMO_RECOVERY_DELAY_SECS: i64 = 60;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum VaultStatus {
    Pending,
    Active,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq, Eq, Debug, InitSpace)]
pub struct PendingRecovery {
    pub new_owner: Pubkey,
    pub new_falcon_hash: Option<[u8; 32]>,
    pub eta_unix: i64,
}

/// PDA seeds: [b"vault", owner_at_creation, vault_id u64 LE].
#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub owner: Pubkey,
    /// 1024-byte prepared Falcon-512 key (solana_falcon512 layout).
    pub falcon_prepared: [u8; FALCON_PREPARED_LEN],
    /// sha256 of the raw 897-byte public key.
    pub falcon_pubkey_hash: [u8; 32],
    pub status: VaultStatus,
    /// Next expected message nonce. 0 while Pending; 1 after activation.
    pub nonce: u64,
    pub recovery_delay_secs: i64,
    pub pending_recovery: Option<PendingRecovery>,
    pub label: [u8; 32],
    pub vault_id: u64,
    pub bump: u8,
    /// Bump of the vault signer PDA [b"signer", vault].
    pub signer_bump: u8,
    /// Demo vault: recovery delay may be as low as 60 s. Exposed so the UI can label it.
    pub demo: bool,
}

/// PDA seeds: [b"staged", vault]. Holds a new Falcon key during rotation:
/// stage_falcon_key (owner) -> rotate_falcon_key (owner + OLD key) -> activate_rotated_key
/// (owner + NEW key, proof of possession). Closed to the owner on activation.
#[account]
#[derive(InitSpace)]
pub struct StagedKey {
    pub vault: Pubkey,
    pub falcon_prepared: [u8; FALCON_PREPARED_LEN],
    pub falcon_pubkey_hash: [u8; 32],
    /// Set by rotate_falcon_key (old key approved this exact new key hash).
    pub authorized: bool,
    pub bump: u8,
}

/// Borsh/`as u8` value = declaration order: 0 ProgramUpgrade, 1 MintAuthority, 2 FreezeAuthority.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum AuthorityKind {
    ProgramUpgrade,
    MintAuthority,
    FreezeAuthority,
}

/// PDA seeds: [b"asset", vault, asset, [kind]]. The kind byte is in the seeds so one mint can have
/// both its mint and freeze authority registered. Informational: actions do not require a record
/// (the CPI itself proves the vault signer holds the authority), and records are not closed when an
/// authority moves out; clients must read live authority from the asset.
#[account]
#[derive(InitSpace)]
pub struct AuthorityRecord {
    pub vault: Pubkey,
    pub asset: Pubkey,
    pub kind: AuthorityKind,
    pub registered_at: i64,
    pub bump: u8,
}
