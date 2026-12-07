# StatusBadge

The five quantum-readiness states. Each is a word plus an icon on a quiet tinted pill, never colour alone.

| status | word | means |
| --- | --- | --- |
| `exposed` | Quantum-exposed | A single Ed25519 key controls it. |
| `partial` | Partly exposed | An Ed25519 multisig, or a recovery in progress. |
| `locked` | Quantum-locked | Held by Candado: actions need Ed25519 and Falcon-512. |
| `immutable` | Immutable | No authority: nobody can take it over, nobody can patch it. |
| `unknown` | Unknown | Controlled by a program Candado can't read. |

- `size="lg"` for page headers. Don't invent states; map anything else to `unknown`.
