//! Spike host tool: Falcon-512 keygen/sign via pqcrypto-falcon (PQClean), and
//! host-side verification with solana_falcon512. No Falcon code written here.
use pqcrypto_falcon::falcon512;
use pqcrypto_traits::sign::{DetachedSignature, PublicKey, SecretKey};
use solana_falcon512::{Falcon512PreparedPubkey, Falcon512Pubkey, Falcon512Signature};
use std::fs;

const SIG_LEN: usize = 666;

/// pqcrypto detached sigs are variable length (<=666). The onchain verifier takes a fixed
/// 666-byte buffer and requires the unused tail to be zero (see solana-falcon512 codec.rs).
fn pad(sig: &[u8]) -> [u8; SIG_LEN] {
    assert!(sig.len() <= SIG_LEN && sig[0] == 0x39, "unexpected sig header/len");
    let mut out = [0u8; SIG_LEN];
    out[..sig.len()].copy_from_slice(sig);
    out
}

fn host_verify(sig: &[u8; SIG_LEN], msg: &[u8], pk: &[u8]) -> bool {
    let pk = Falcon512Pubkey::<false>::try_from(pk).unwrap();
    let prepared: Falcon512PreparedPubkey = pk.try_prepare_pubkey().unwrap();
    Falcon512Signature::from_bytes(*sig).verify_with_prepared(msg, &prepared)
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    match a.get(1).map(String::as_str) {
        // keygen <out.falcon.json>
        Some("keygen") => {
            let (pk, sk) = falcon512::keypair();
            let j = format!("{{\"pk\":\"{}\",\"sk\":\"{}\"}}", hex::encode(pk.as_bytes()), hex::encode(sk.as_bytes()));
            fs::write(&a[2], j).unwrap();
            println!("pk_len={} (wrote {})", pk.as_bytes().len(), a[2]);
        }
        // pubkey <key.falcon.json> -> hex
        Some("pubkey") => println!("{}", field(&fs::read_to_string(&a[2]).unwrap(), "pk")),
        // sign <key.falcon.json> <msg-hex> -> 666-byte padded sig hex
        Some("sign") => {
            let sk = falcon512::SecretKey::from_bytes(&hex::decode(field(&fs::read_to_string(&a[2]).unwrap(), "sk")).unwrap()).unwrap();
            let s = falcon512::detached_sign(&hex::decode(&a[3]).unwrap(), &sk);
            println!("{}", hex::encode(pad(s.as_bytes())));
        }
        // crosstest <n>: n fresh-key sigs from pqcrypto, verified by solana_falcon512 (+ negative checks)
        Some("crosstest") => {
            let n: usize = a[2].parse().unwrap();
            let (mut fail, mut lens) = (0, std::collections::BTreeSet::new());
            let (mut neg_bad, mut neg_msg) = (0, 0);
            for i in 0..n {
                let (pk, sk) = falcon512::keypair();
                let msg = format!("candado crosstest {i}").into_bytes();
                let raw = falcon512::detached_sign(&msg, &sk);
                lens.insert(raw.as_bytes().len());
                let sig = pad(raw.as_bytes());
                if !host_verify(&sig, &msg, pk.as_bytes()) { fail += 1; }
                let mut flipped = sig; flipped[100] ^= 1;
                if host_verify(&flipped, &msg, pk.as_bytes()) { neg_bad += 1; }
                if host_verify(&sig, b"different message", pk.as_bytes()) { neg_msg += 1; }
            }
            println!("pqcrypto n={n} positive_failures={fail} bitflip_accepted={neg_bad} wrongmsg_accepted={neg_msg} raw_sig_lens={lens:?}");
            if fail + neg_bad + neg_msg > 0 { std::process::exit(1); }
        }
        // verify <pk-hex> <sig-hex> <msg-hex>: host verify of externally produced (e.g. JS) sigs
        Some("verify") => {
            let sig_b = hex::decode(&a[3]).unwrap();
            let sig = pad(&sig_b);
            println!("{}", host_verify(&sig, &hex::decode(&a[4]).unwrap(), &hex::decode(&a[2]).unwrap()));
        }
        // verifyfile <path>: lines of "pk-hex sig-hex msg-hex expected(1|0)"; reports mismatches + sig lengths
        Some("verifyfile") => {
            let (mut n, mut bad, mut lens) = (0, 0, std::collections::BTreeSet::new());
            for l in fs::read_to_string(&a[2]).unwrap().lines() {
                let f: Vec<&str> = l.split(' ').collect();
                let sb = hex::decode(f[1]).unwrap();
                lens.insert((sb[0], sb.len().min(666)));
                let got = host_verify(&pad(&sb), &hex::decode(f[2]).unwrap(), &hex::decode(f[0]).unwrap());
                if got != (f[3] == "1") { bad += 1; }
                n += 1;
            }
            println!("verifyfile n={n} mismatches={bad} (header,len) set size={}", lens.len());
            if bad > 0 { std::process::exit(1); }
        }
        _ => eprintln!("usage: keygen|pubkey|sign|crosstest|verify"),
    }
}

fn field(j: &str, k: &str) -> String {
    let p = format!("\"{k}\":\"");
    let s = j.find(&p).unwrap() + p.len();
    j[s..s + j[s..].find('"').unwrap()].to_string()
}
