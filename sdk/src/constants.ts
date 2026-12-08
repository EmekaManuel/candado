import { PublicKey } from "@solana/web3.js";

export const PROGRAM_ID = new PublicKey("Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd");
/** Candado is devnet-only. The program hard-codes this genesis hash into every signed message. */
export const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
export const MAINNET_GENESIS_HASH = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
export const DEVNET_RPC = "https://api.devnet.solana.com";
/** Public mainnet endpoint, used only for read-only scans (rate limited; set your own RPC for speed). */
export const MAINNET_PUBLIC_RPC = "https://api.mainnet-beta.solana.com";

export const BPF_LOADER_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

export const FALCON_PUBKEY_LEN = 897;
export const FALCON_SIG_LEN = 666;
export const FALCON_SIG_HEADER = 0x39;
export const MIN_RECOVERY_DELAY_SECS = 3600;
export const MIN_DEMO_RECOVERY_DELAY_SECS = 60;
/** Default signature lifetime: ~2 minutes of slots. */
export const DEFAULT_EXPIRY_SLOTS = 300;

export enum Action {
  Init = 0,
  Upgrade = 1,
  SetProgramAuthority = 2,
  MintTo = 3,
  SetMintAuthority = 4,
  TransferSol = 5,
  TransferToken = 6,
  RotateFalcon = 7,
  RotateOwner = 8,
  InitRecovery = 9,
  CancelRecovery = 10,
}

export enum AuthorityKind {
  ProgramUpgrade = 0,
  MintAuthority = 1,
  FreezeAuthority = 2,
}

/**
 * Compute-unit limit per instruction: max measured on devnet (PROGRESS.md, 2026-12-08: CLI, app and
 * all-actions runs; mint_to includes the app's idempotent ATA create) + 30%, rounded up to 5k.
 * `null` = send WITHOUT a compute-budget instruction: those txs carry an 897-byte Falcon key and only fit the 1,232-byte legacy limit without it (they need ~100k CU, under the 200k default).
 */
export const COMPUTE_UNITS: Record<string, number | null> = {
  create_vault: null,
  stage_falcon_key: null,
  activate_vault: 255_000,
  register_authority: 25_000,
  upgrade_program: 285_000,
  set_program_authority: 270_000,
  mint_to: 290_000,
  set_mint_authority: 260_000,
  transfer_sol: 260_000,
  transfer_token: 265_000,
  init_recovery: 255_000,
  cancel_recovery: 5_000,
  complete_recovery: 5_000,
  rotate_owner: 245_000,
  rotate_falcon_key: 245_000,
  activate_rotated_key: 260_000,
};

/** Anchor error names in declaration order (code = 6000 + index). Append-only in the program. */
export const ERROR_NAMES = [
  "BadFalconSignature", "StaleNonce", "Expired", "WrongAuthority", "NotActive", "AlreadyActive",
  "RecoveryNotReady", "BadFalconPubkey", "RecoveryDelayTooShort", "NotOwner", "InvalidAuthorityKind",
  "ImmutableFlagMismatch", "NotUpgradeableProgram", "WrongProgramData", "NotAMint",
  "RecoveryAlreadyPending", "NoPendingRecovery", "StagedKeyNotAuthorized",
  "InvalidUpgradeBuffer", "RecoveryWindowClosed", "RecoveryDelayOverflow", "InvalidNewOwner",
] as const;
