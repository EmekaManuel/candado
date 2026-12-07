use anchor_lang::prelude::*;

pub const FALCON_PREPARED_LEN: usize = 1024;
pub const MIN_RECOVERY_DELAY_SECS: i64 = 3600;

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
}
