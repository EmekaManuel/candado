use pqcrypto_falcon::falcon512;
use pqcrypto_traits::sign::{DetachedSignature, PublicKey};
use solana_falcon512::{Falcon512Pubkey, Falcon512Signature, FALCON_512_SIGNATURE_LEN};

#[test]
fn verifier_rejects_every_single_byte_change_to_a_signed_message() {
    let mut message = [0u8; 157];
    message[..12].copy_from_slice(b"Candado_V1\0\0");
    for (offset, byte) in message.iter_mut().enumerate().skip(12) {
        *byte = offset as u8;
    }
    let (public_key, secret_key) = falcon512::keypair();
    let raw = falcon512::detached_sign(&message, &secret_key);
    let mut padded = [0; FALCON_512_SIGNATURE_LEN];
    padded[..raw.as_bytes().len()].copy_from_slice(raw.as_bytes());
    let signature = Falcon512Signature::from_bytes(padded);
    let prepared = Falcon512Pubkey::<false>::try_from(public_key.as_bytes())
        .unwrap()
        .try_prepare_pubkey()
        .unwrap();
    assert!(signature.verify_with_prepared(&message, &prepared));

    for offset in 0..message.len() {
        let original_byte = message[offset];
        for replacement in u8::MIN..=u8::MAX {
            if replacement != original_byte {
                message[offset] = replacement;
                assert!(
                    !signature.verify_with_prepared(&message, &prepared),
                    "changed byte {offset} passed verification"
                );
            }
        }
        message[offset] = original_byte;
    }
}
