# Outside feedback kit

Goal: one team outside Candado scans its own authorities, optionally locks a devnet authority, and tells us what is wrong or missing. Nothing here counts as traction until a real reply comes back; record replies verbatim (with permission) in [Feedback received](#feedback-received).

## Who to ask

Teams that hold a program upgrade authority or a mint authority: Solana protocol engineers, security leads, or developer-relations people at programs our scanner already reads. Two or three direct asks beat a public post. Solana developer Discords and the hackathon channel are a fallback.

## Message to send

> Hi, I'm building Candado for the Quantum Solana hackathon. It adds a post-quantum (Falcon-512) second signature, verified onchain, to the keys that control programs and mints, with a delayed Falcon-only recovery if Ed25519 is ever broken. It's devnet-only and unaudited.
>
> Could you spend 10 minutes on it? Two asks:
> 1. Scan one of your program IDs or mints (read-only, mainnet): https://candado-two.vercel.app/app/scan
> 2. Optional: lock a throwaway devnet program or mint and try an upgrade or mint with both keys: https://candado-two.vercel.app/app/lock
>
> Then tell me what is wrong, confusing or missing. Reply here or open an issue: https://github.com/EmekaManuel/candado/issues/new?template=feedback.md
> Can I quote you (name/team or anonymous) in the submission?

## 10-minute checklist for the tester

1. **Scan (2 min, no wallet).** Paste a program ID, mint or wallet you control. Is the classification right (single key, Squads multisig, immutable, unknown)? Is anything missing?
2. **Lock (5 min, devnet wallet with ~0.1 devnet SOL).** On Lock: generate a Falcon key (keep the encrypted file), create and activate a vault, use "Create test mint" or "Deploy demo beacon", then lock it.
3. **Use (2 min).** Mint or upgrade with both keys, then press "Try without Falcon" and open the explorer link of the rejection.
4. **Recover (optional, 2 min).** Start a Falcon-only recovery, watch the 60 s demo countdown, cancel or complete it.

## Questions

1. Which authority did you scan, and was the result correct?
2. Would your team put an upgrade or mint authority behind a second, post-quantum signature? What would stop you?
3. Where would the Falcon key live for you (hardware, MPC, a person's laptop)?
4. Is the recovery delay model acceptable? What delay would you choose?
5. You already use Squads? Would Squads approval plus Falcon (tested on devnet) be the shape you'd want?
6. Anything that broke, confused you, or looked wrong?
7. May we quote you, and how should we credit you?

## Rules for us

- Ask before quoting; anonymous is fine.
- Never ask for mainnet keys, seed phrases or private keys. Devnet only.
- Don't call any protocol "unsafe"; describe what its authority is.
- Record what they actually said, including negatives.

## Feedback received

None yet.
