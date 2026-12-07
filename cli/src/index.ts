#!/usr/bin/env node
/**
 * candado: lock Solana program upgrade / mint / freeze authorities and treasury funds behind
 * Ed25519 (your normal wallet) + Falcon-512 (post-quantum) signatures. DEVNET ONLY. UNAUDITED.
 */
import {
  AuthorityKind, CandadoTxError, DEVNET_RPC, MAINNET_PUBLIC_RPC, cancelRecovery, completeRecovery, createAndActivateVault, encryptFalconKey,
  explorerAddress, explorerTx, FalconKeypair, fetchVault, lockMint, lockProgram, mintTo, NoFalconSigner, readUpgradeBufferHash,
  rotateOwner, sendTx, setProgramAuthority, sha256, simulateFalconAction, startRecovery, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, toHex,
  transferSol, transferToken, upgradeProgram, upgradeProgramSpec, vaultSignerAddress, writeBufferForVault,
  type SentTx,
} from "@candado/sdk";
import { Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { connectionSource, detectCluster, scan, type ScanReport } from "@candado/sdk/scan";
import { Command } from "commander";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { ctx, falconKeyPath, type GlobalOpts, loadFalcon, passphrase, resolveVault } from "./config.js";

const program = new Command();
program
  .name("candado")
  .description("Ed25519 + Falcon-512 vaults for Solana authorities. Devnet only. Unaudited.")
  .option("-u, --url <url>", "devnet RPC URL (mainnet is refused)")
  .option("-k, --keypair <path>", "Solana keypair (owner / fee payer)")
  .option("-f, --falcon-key <path>", "encrypted Falcon key file")
  .option("--vault <address>", "vault address (default: PDA of your keypair and --vault-id)")
  .option("--vault-id <n>", "vault id for the default vault PDA", "1");

const g = (): GlobalOpts => program.opts<GlobalOpts>();
const pk = (s: string, what = "address") => { try { return new PublicKey(s); } catch { throw new Error(`invalid ${what}: ${s}`); } };
function report(label: string, t: SentTx) {
  console.log(`${label}\n  ${explorerTx(t.signature)}\n  ${t.computeUnits ?? "?"} CU, ${t.size} B`);
}
const tokenProgram = (o: { token2022?: boolean }) => (o.token2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID);

// ------------------------------------------------------------------------------------- keygen
program.command("keygen")
  .description("generate a Falcon-512 key and save it encrypted (scrypt + AES-256-GCM)")
  .option("-o, --out <path>", "output file (default ~/.config/candado/falcon.key.json)")
  .option("--force", "overwrite an existing file")
  .action(async (o: { out?: string; force?: boolean }) => {
    const path = o.out ?? falconKeyPath(g());
    if (existsSync(path) && !o.force) throw new Error(`${path} exists (use --force to overwrite; you would lose that key)`);
    const p1 = await passphrase("New passphrase (min 8 chars): ");
    if (!process.env.CANDADO_PASSPHRASE && p1 !== (await passphrase("Repeat passphrase: "))) throw new Error("passphrases differ");
    const kp = await FalconKeypair.generate();
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify(encryptFalconKey(kp, p1), null, 2), { mode: 0o600 });
    chmodSync(path, 0o600);
    console.log(`Falcon-512 key written to ${path} (encrypted)\n  public key sha256: ${toHex(kp.publicKeyHash)}\n  Back this file up and keep the passphrase: losing both locks you out of Falcon-gated actions.`);
  });

// -------------------------------------------------------------------------------------- vault
const vault = program.command("vault").description("create or show a vault");
vault.command("create")
  .description("create a vault and activate it with a Falcon proof of possession (2 txs)")
  .option("--delay <secs>", "recovery delay in seconds (min 3600; 60 with --demo)")
  .option("--demo", "demo vault: allows a recovery delay down to 60 s (labelled as demo)")
  .option("--label <text>", "label (max 32 bytes)", "")
  .action(async (o: { delay?: string; demo?: boolean; label: string }) => {
    const c = await ctx(g());
    const falcon = await loadFalcon(g());
    const r = await createAndActivateVault(c, { falcon, vaultId: BigInt(g().vaultId ?? "1"), recoveryDelaySecs: o.delay ? Number(o.delay) : undefined, demo: o.demo, label: o.label });
    report("create_vault", r.create);
    report("activate_vault (Falcon proof of possession)", r.activate);
    console.log(`vault         ${r.vault.toBase58()}\nvault signer  ${r.vaultSigner.toBase58()}   <- authorities and treasury go here`);
  });
vault.command("show").description("show vault state").action(async () => {
  const c = await ctx(g());
  const addr = resolveVault(g(), c.payer.publicKey);
  const v = await fetchVault(c.connection, addr);
  if (!v) throw new Error(`no vault at ${addr.toBase58()}`);
  const now = BigInt(Math.floor(Date.now() / 1000));
  console.log([
    `vault            ${addr.toBase58()}  ${explorerAddress(addr)}`,
    `vault signer     ${vaultSignerAddress(addr).toBase58()}`,
    `owner (Ed25519)  ${v.owner.toBase58()}`,
    `falcon key hash  ${toHex(v.falconPubkeyHash)}`,
    `status           ${v.status}${v.demo ? "  [DEMO vault: short recovery delay]" : ""}`,
    `nonce            ${v.nonce}`,
    `recovery delay   ${v.recoveryDelaySecs} s`,
    `label            ${v.label}`,
    v.pendingRecovery
      ? `RECOVERY PENDING -> new owner ${v.pendingRecovery.newOwner.toBase58()}, eta ${new Date(Number(v.pendingRecovery.etaUnix) * 1000).toISOString()} (${v.pendingRecovery.etaUnix > now ? `${v.pendingRecovery.etaUnix - now} s left; owner can cancel` : "ready to complete"})`
      : "recovery         none pending",
  ].join("\n"));
});

// --------------------------------------------------------------------------------------- lock
const lock = program.command("lock").description("move an authority you hold to the vault signer and register it (1 tx)");
lock.command("program <programId>").action(async (id: string) => {
  const c = await ctx(g());
  const v = resolveVault(g(), c.payer.publicKey);
  report(`locked upgrade authority of ${id} -> vault signer ${vaultSignerAddress(v).toBase58()}`, await lockProgram(c, { vault: v, program: pk(id, "program id") }));
});
lock.command("mint <mint>")
  .option("--freeze", "lock the freeze authority instead of the mint authority")
  .option("--token-2022", "mint is Token-2022")
  .action(async (mint: string, o: { freeze?: boolean; token2022?: boolean }) => {
    const c = await ctx(g());
    const v = resolveVault(g(), c.payer.publicKey);
    const kind = o.freeze ? AuthorityKind.FreezeAuthority : AuthorityKind.MintAuthority;
    report(`locked ${o.freeze ? "freeze" : "mint"} authority of ${mint}`, await lockMint(c, { vault: v, mint: pk(mint, "mint"), kind, tokenProgram: tokenProgram(o) }));
  });

// ------------------------------------------------------------------------------------ upgrade
program.command("upgrade <programId>")
  .description("upgrade a locked program: owner (Ed25519) + Falcon-512")
  .option("--so <file>", "reviewed program ELF: hashed locally and written to a new buffer if none is supplied")
  .option("--buffer <address>", "existing buffer whose authority is already the vault signer")
  .option("--without-falcon", "simulate signature rejection against an existing --buffer")
  .action(async (id: string, o: { so?: string; buffer?: string; withoutFalcon?: boolean }) => {
    const c = await ctx(g());
    const v = resolveVault(g(), c.payer.publicKey), prog = pk(id, "program id");
    let buffer = o.buffer ? pk(o.buffer, "buffer") : undefined;
    const elf = o.so ? readFileSync(o.so) : undefined;
    if (o.withoutFalcon && !buffer) throw new Error("give --buffer <address> for the read-only simulation");
    if (!buffer && !elf) throw new Error("give --so <file> or --buffer <address>");
    const falcon = o.withoutFalcon ? new NoFalconSigner() : await loadFalcon(g());
    if (!buffer && elf) {
      buffer = await writeBufferForVault(c, { vault: v, elf, onProgress: (d, t) => process.stderr.write(`\rwriting buffer ${d}/${t}`) });
      process.stderr.write(`\nbuffer ${buffer.toBase58()} (authority: vault signer)\n`);
    }
    if (!buffer) throw new Error("upgrade buffer was not created");
    const bufferHash = elf ? sha256(elf) : await readUpgradeBufferHash(c.connection, buffer);
    console.log(`  buffer SHA-256 ${toHex(bufferHash)} (${elf ? "local ELF" : "RPC buffer"})`);
    if (o.withoutFalcon) {
      const spec = upgradeProgramSpec({ owner: c.wallet.publicKey, vault: v, program: prog, buffer, bufferHash });
      const sim = await simulateFalconAction(c, spec, falcon);
      if (sim.ok) { console.error("UNEXPECTED: upgrade without a valid Falcon signature was accepted"); process.exit(2); }
      if (sim.errorName !== "BadFalconSignature") throw new Error(`upgrade simulation did not reach Falcon verification (${sim.errorName ?? "unknown error"})`);
      console.log(`try without Falcon -> rejected onchain: ${sim.errorName}`);
      return;
    }
    report(`upgraded ${id} (owner Ed25519 + Falcon-512)`, await upgradeProgram(c, { vault: v, program: prog, buffer, bufferHash, falcon }));
  });

program.command("unlock <programId>")
  .description("move a program's upgrade authority out of the vault (owner + Falcon)")
  .option("--to <address>", "new upgrade authority")
  .option("--immutable", "make the program immutable instead (irreversible)")
  .action(async (id: string, o: { to?: string; immutable?: boolean }) => {
    if (!!o.to === !!o.immutable) throw new Error("give exactly one of --to <address> or --immutable");
    const c = await ctx(g());
    const falcon = await loadFalcon(g());
    report(o.immutable ? `${id} is now immutable` : `upgrade authority of ${id} -> ${o.to}`,
      await setProgramAuthority(c, { vault: resolveVault(g(), c.payer.publicKey), program: pk(id), newAuthority: o.to ? pk(o.to) : null, falcon }));
  });

// ------------------------------------------------------------------------------- tokens / SOL
program.command("mint <mint> <toTokenAccount> <amount>")
  .description("mint tokens with the vault's mint authority (owner + Falcon); amount in base units")
  .option("--token-2022", "mint is Token-2022")
  .action(async (mint: string, to: string, amount: string, o: { token2022?: boolean }) => {
    const c = await ctx(g());
    const falcon = await loadFalcon(g());
    report(`minted ${amount} to ${to}`, await mintTo(c, { vault: resolveVault(g(), c.payer.publicKey), mint: pk(mint), to: pk(to), amount: BigInt(amount), tokenProgram: tokenProgram(o), falcon }));
  });
const transfer = program.command("transfer").description("move treasury funds held by the vault signer (owner + Falcon)");
transfer.command("sol <to> <lamports>").action(async (to: string, lamports: string) => {
  const c = await ctx(g());
  const falcon = await loadFalcon(g());
  report(`sent ${lamports} lamports to ${to}`, await transferSol(c, { vault: resolveVault(g(), c.payer.publicKey), to: pk(to), lamports: BigInt(lamports), falcon }));
});
transfer.command("token <mint> <fromTokenAccount> <toTokenAccount> <amount>")
  .option("--token-2022", "mint is Token-2022")
  .action(async (mint: string, from: string, to: string, amount: string, o: { token2022?: boolean }) => {
    const c = await ctx(g());
    const falcon = await loadFalcon(g());
    report(`sent ${amount} to ${to}`, await transferToken(c, { vault: resolveVault(g(), c.payer.publicKey), mint: pk(mint), from: pk(from), to: pk(to), amount: BigInt(amount), tokenProgram: tokenProgram(o), falcon }));
  });

// ----------------------------------------------------------------------------------- recovery
const recover = program.command("recover").description("Falcon-only recovery with a public delay; the owner can cancel");
recover.command("start <newOwner>").description("Falcon key only; your keypair just pays the fee (needs --vault)").action(async (newOwner: string) => {
  const c = await ctx(g());
  const v = resolveVault(g(), c.payer.publicKey);
  const falcon = await loadFalcon(g());
  report(`recovery started -> new owner ${newOwner}`, await startRecovery(c, { vault: v, newOwner: pk(newOwner), falcon }));
  const st = await fetchVault(c.connection, v);
  if (st?.pendingRecovery) console.log(`  completes after ${new Date(Number(st.pendingRecovery.etaUnix) * 1000).toISOString()} unless the owner cancels`);
});
recover.command("cancel").description("current owner cancels recovery before its deadline").action(async () => {
  const c = await ctx(g());
  report("recovery cancelled", await cancelRecovery(c, { vault: resolveVault(g(), c.payer.publicKey) }));
});
recover.command("complete").description("anyone, after the delay").action(async () => {
  const c = await ctx(g());
  const v = resolveVault(g(), c.payer.publicKey);
  report("recovery completed", await completeRecovery(c, { vault: v }));
  const st = await fetchVault(c.connection, v);
  console.log(`  owner is now ${st?.owner.toBase58()}`);
});

program.command("rotate-owner <newOwner>").description("hand the vault to a new Ed25519 owner (owner + Falcon)").action(async (newOwner: string) => {
  const c = await ctx(g());
  const falcon = await loadFalcon(g());
  report(`owner -> ${newOwner}`, await rotateOwner(c, { vault: resolveVault(g(), c.payer.publicKey), newOwner: pk(newOwner), falcon }));
});

// ------------------------------------------------------------------------------- demo helpers
program.command("ping <programId>").description("demo: call beacon and print its log").action(async (id: string) => {
  const c = await ctx(g());
  const t = await sendTx(c.connection, c.wallet, [new TransactionInstruction({ programId: pk(id), keys: [], data: Buffer.alloc(0) })]);
  console.log((t.logs ?? []).filter((l) => l.startsWith("Program log:")).map((l) => l.slice(13)).join("\n"));
  console.log(`  ${explorerTx(t.signature)}`);
});

// --------------------------------------------------------------------------------------- scan
program.command("scan <address>")
  .description("which authorities does a program, mint or wallet depend on, and how quantum-exposed is each? (read-only)")
  .option("--mainnet", "read mainnet (read-only; RPC from $CANDADO_MAINNET_RPC_URL, default the public endpoint)")
  .option("--json", "print the full report as JSON")
  .action(async (addr: string, o: { mainnet?: boolean; json?: boolean }) => {
    const cluster = o.mainnet ? "mainnet" : "devnet";
    const url = o.mainnet ? (process.env.CANDADO_MAINNET_RPC_URL ?? MAINNET_PUBLIC_RPC) : (g().url ?? process.env.CANDADO_RPC_URL ?? DEVNET_RPC);
    const conn = new Connection(url === "devnet" || url === "d" ? DEVNET_RPC : url, "confirmed");
    const actual = await detectCluster(conn);
    if (actual !== cluster) throw new Error(o.mainnet ? "that RPC doesn't serve mainnet" : `that RPC serves ${actual}; use --mainnet for mainnet reads`);
    const r = await scan(connectionSource(conn, cluster), pk(addr).toBase58());
    if (o.json) { console.log(JSON.stringify(r, null, 2)); return; }
    printReport(r);
  });

function printReport(r: ScanReport) {
  const wrap = (t: string, indent: string, width = 100) => {
    const out: string[] = [];
    let line = "";
    for (const w of t.split(" ")) {
      if (line && (indent + line + " " + w).length > width) { out.push(indent + line); line = w; } else line = line ? `${line} ${w}` : w;
    }
    if (line) out.push(indent + line);
    return out.join("\n");
  };
  console.log(`${r.title}  ${r.address}  (${r.cluster})`);
  console.log(wrap(r.summary, "  "));
  for (const it of r.items) {
    const asset = r.kind === "wallet" ? ` of ${it.asset}` : "";
    console.log(`\n  [${it.icon}] ${it.label.padEnd(15)} ${it.role}${asset}${it.critical ? " (critical)" : ""}`);
    console.log(`      held by: ${it.authority ?? "nobody"}`);
    console.log(wrap(`what it can do: ${it.can}`, "      "));
    for (const x of it.reasons) console.log(wrap(`- ${x}`, "      "));
    if (it.controller.kind === "squads-v4") {
      for (const m of it.controller.members) console.log(`        member ${m.key}  ${m.ed25519 ? "Ed25519" : "PDA"}  ${m.permissions.join(",")}`);
    }
    console.log(wrap(`next: ${it.next}`, "      "));
  }
  for (const n of [...r.notes, ...r.limits]) console.log(`\n${wrap(`note: ${n}`, "  ")}`);
  for (const [k, v] of Object.entries(r.details)) console.log(`  ${k}: ${Array.isArray(v) ? v.join(", ") : v}`);
}

program.parseAsync().catch((e: unknown) => {
  if (e instanceof CandadoTxError) {
    console.error(`error: ${e.message}`);
    if (process.env.CANDADO_DEBUG) console.error(e.logs.join("\n"));
  } else console.error(`error: ${(e as Error).message ?? e}`);
  process.exit(1);
});
