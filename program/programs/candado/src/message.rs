//! Message format v1. Single source of truth; docs/MESSAGE_FORMAT.md documents it byte for byte
//! and `tests` below pin fixed vectors that the SDK reuses.
//!
//! Layout (157 bytes):
//!   0..12    domain tag  "Candado_V1" + 2 NUL bytes (12 bytes)
//!   12..44   cluster genesis hash
//!   44..76   Candado program id
//!   76..108  vault PDA
//!   108      action (u8)
//!   109..117 nonce, u64 LE
//!   117..125 expiry_slot, u64 LE
//!   125..157 args_hash = sha256(borsh_args || account_key_1 || account_key_2 || ...)
use anchor_lang::prelude::*;
use solana_sha256_hasher::hashv;

pub const DOMAIN_TAG: [u8; 12] = *b"Candado_V1\0\0";
pub const MESSAGE_LEN: usize = 157;

/// Genesis hash is hard-coded per cluster behind a cargo feature (see docs/MESSAGE_FORMAT.md).
#[cfg(feature = "devnet")]
pub const CLUSTER_GENESIS_HASH: Pubkey = pubkey!("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG");
#[cfg(not(feature = "devnet"))]
compile_error!("select a cluster feature (only `devnet` is supported)");

#[repr(u8)]
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Action {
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

/// args_hash = sha256(canonical inputs || ordered account keys), as defined in MESSAGE_FORMAT.md.
pub fn args_hash(args: &[u8], account_keys: &[Pubkey]) -> [u8; 32] {
    let mut parts: Vec<&[u8]> = Vec::with_capacity(1 + account_keys.len());
    parts.push(args);
    for k in account_keys {
        parts.push(k.as_ref());
    }
    hashv(&parts).to_bytes()
}

pub fn build_message(
    genesis_hash: &[u8; 32],
    program_id: &Pubkey,
    vault: &Pubkey,
    action: Action,
    nonce: u64,
    expiry_slot: u64,
    args_hash: &[u8; 32],
) -> [u8; MESSAGE_LEN] {
    let mut m = [0u8; MESSAGE_LEN];
    m[0..12].copy_from_slice(&DOMAIN_TAG);
    m[12..44].copy_from_slice(genesis_hash);
    m[44..76].copy_from_slice(program_id.as_ref());
    m[76..108].copy_from_slice(vault.as_ref());
    m[108] = action as u8;
    m[109..117].copy_from_slice(&nonce.to_le_bytes());
    m[117..125].copy_from_slice(&expiry_slot.to_le_bytes());
    m[125..157].copy_from_slice(args_hash);
    m
}

#[cfg(test)]
mod tests {
    use super::*;
    use solana_sha256_hasher::hash;

    fn unhex(s: &str) -> Vec<u8> {
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
            .collect()
    }
    fn key(b: u8) -> Pubkey {
        Pubkey::new_from_array([b; 32])
    }

    #[test]
    fn message_len_is_157() {
        assert_eq!(MESSAGE_LEN, 12 + 32 + 32 + 32 + 1 + 8 + 8 + 32);
        assert_eq!(DOMAIN_TAG.len(), 12);
    }

    /// Fixed vectors, mirrored in docs/MESSAGE_FORMAT.md and docs/message-vectors.json
    /// (generated independently with Python). The SDK must reproduce them byte for byte.
    #[test]
    fn fixed_vectors() {
        let (g, p, v) = ([0x11u8; 32], key(0x22), key(0x33));
        let (owner, dest) = (key(0x44), key(0x55));

        let ah = args_hash(&[], &[owner, v]);
        assert_eq!(
            ah.to_vec(),
            unhex("8c0dd7494fdf000151a850d34a888e1d974ee33abe80b5732779d71fe86278b7")
        );
        let m = build_message(&g, &p, &v, Action::Init, 0, 1000, &ah);
        assert_eq!(m.to_vec(), unhex("43616e6461646f5f56310000111111111111111111111111111111111111111111111111111111111111111122222222222222222222222222222222222222222222222222222222222222223333333333333333333333333333333333333333333333333333333333333333000000000000000000e8030000000000008c0dd7494fdf000151a850d34a888e1d974ee33abe80b5732779d71fe86278b7"));

        let args = 1_000_000u64.to_le_bytes();
        let ah = args_hash(&args, &[owner, v, key(0x66), dest]);
        assert_eq!(
            ah.to_vec(),
            unhex("a48e8c6925bad1ca3b7e5b2ff13cac3434ef201525e7ddbdcd881b1daa32b441")
        );
        let m = build_message(&g, &p, &v, Action::TransferSol, 7, 123_456_789, &ah);
        assert_eq!(m.to_vec(), unhex("43616e6461646f5f5631000011111111111111111111111111111111111111111111111111111111111111112222222222222222222222222222222222222222222222222222222222222222333333333333333333333333333333333333333333333333333333333333333305070000000000000015cd5b0700000000a48e8c6925bad1ca3b7e5b2ff13cac3434ef201525e7ddbdcd881b1daa32b441"));
    }

    #[test]
    fn generated_message_corpus_matches_sdk_digest() {
        const ACTIONS: [Action; 11] = [
            Action::Init,
            Action::Upgrade,
            Action::SetProgramAuthority,
            Action::MintTo,
            Action::SetMintAuthority,
            Action::TransferSol,
            Action::TransferToken,
            Action::RotateFalcon,
            Action::RotateOwner,
            Action::InitRecovery,
            Action::CancelRecovery,
        ];
        let mut state = 0x6d2b79f5u32;
        let mut bytes = |length| -> Vec<u8> {
            (0..length)
                .map(|_| {
                    state ^= state << 13;
                    state ^= state >> 17;
                    state ^= state << 5;
                    state as u8
                })
                .collect()
        };
        let mut corpus = Vec::new();
        for i in 0..128 {
            let genesis = bytes(32).try_into().unwrap();
            let program = Pubkey::new_from_array(bytes(32).try_into().unwrap());
            let vault = Pubkey::new_from_array(bytes(32).try_into().unwrap());
            let args = bytes(i % 35);
            let keys: Vec<Pubkey> = (0..i % 7 + 1)
                .map(|_| Pubkey::new_from_array(bytes(32).try_into().unwrap()))
                .collect();
            let sampled_nonce = u64::from_le_bytes(bytes(8).try_into().unwrap());
            let nonce = [0, u64::MAX, sampled_nonce][i % 3];
            let expiry = u64::from_le_bytes(bytes(8).try_into().unwrap());
            let message = build_message(
                &genesis,
                &program,
                &vault,
                ACTIONS[i % ACTIONS.len()],
                nonce,
                expiry,
                &args_hash(&args, &keys),
            );
            corpus.extend_from_slice(&message);
        }
        assert_eq!(
            hash(&corpus).to_bytes().to_vec(),
            unhex("53d981b0533bb3b4703b30cbcb188d47bbe903291c2f77d2a8f9a6fd56ccfc79")
        );
    }

    #[test]
    fn every_field_changes_the_message() {
        let base = build_message(&[1; 32], &key(2), &key(3), Action::MintTo, 5, 6, &[7; 32]);
        for other in [
            build_message(&[9; 32], &key(2), &key(3), Action::MintTo, 5, 6, &[7; 32]),
            build_message(&[1; 32], &key(9), &key(3), Action::MintTo, 5, 6, &[7; 32]),
            build_message(&[1; 32], &key(2), &key(9), Action::MintTo, 5, 6, &[7; 32]),
            build_message(
                &[1; 32],
                &key(2),
                &key(3),
                Action::SetMintAuthority,
                5,
                6,
                &[7; 32],
            ),
            build_message(&[1; 32], &key(2), &key(3), Action::MintTo, 9, 6, &[7; 32]),
            build_message(&[1; 32], &key(2), &key(3), Action::MintTo, 5, 9, &[7; 32]),
            build_message(&[1; 32], &key(2), &key(3), Action::MintTo, 5, 6, &[9; 32]),
        ] {
            assert_ne!(base, other);
        }
    }

    #[test]
    fn args_hash_binds_account_order() {
        assert_ne!(
            args_hash(&[1], &[key(1), key(2)]),
            args_hash(&[1], &[key(2), key(1)])
        );
    }
}
