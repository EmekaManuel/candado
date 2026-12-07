# SignatureCheck

The two locks on an action, as a short timeline: the Ed25519 wallet signature, then the Falcon-512 signature checked by the program.

- Scheme names are mono; the role follows in `ink-muted`. States: `verified`, `pending`, `failed`, `missing`, each with an icon and a word.
- Show measured compute units in the header once verified: it proves the post-quantum check ran onchain.
- For "Try without Falcon", the Falcon step shows `failed` with the program's error.
