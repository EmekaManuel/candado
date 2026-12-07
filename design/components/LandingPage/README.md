# LandingPage

The public home page at `/`. People arrive here first, so it explains what Candado is, why it matters now and how it works before anyone sees a scan box.

Sections, in order:
1. **SiteHeader**: logo, Product, How it works, Security, Developers, Docs, then "Get the SDK" (secondary) and "Launch app" (primary). GitHub is not in the header.
2. **Hero**: hackathon pill, headline "Quantum-proof the keys that control Solana.", one-sentence lead, "Scan a program" (⌘K) and "Read the threat model", three proof points, and a product window showing a locked scan, a verified two-signature upgrade and a rejected one.
3. **Built-with strip**: Falcon-512 (FN-DSA), solana_falcon512, PQClean, Anchor, Solana devnet. Text only: no third-party logos.
4. **01 The gap**: protocol keys vs wallets; bento of upgrade, mint and treasury authorities.
5. **02 How it works**: Scan, Lock, Use, Recover cards with small live visuals.
6. **03 Two locks**: what gets signed and what gets rejected, with SignatureCheck examples.
7. **04 Under the hood**: four spec numbers with their source.
8. **05 Timing**: Solana's post-quantum roadmap with Candado marked "Now". Dates come from the Solana Foundation's plan; keep the source line.
9. **06 Threat model**: table of attacker capability → outcome.
10. **07 Developers**: SDK code sample, CLI, docs and GitHub.
11. **08 FAQ**: five plain answers, including "not for real funds yet".
12. **Closing CTA** and **SiteFooter**: brand line, devnet status, a "Star on GitHub" button, and link columns (the GitHub repository and releases sit under Project).

Rules: every number on the page must be true in the shipped product or carry its source; the faint grid sits only behind the hero and closing CTA; headings use the two-tone pattern (statement in `ink`, second clause in `ink-muted`).
