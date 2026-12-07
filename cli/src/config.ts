import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { assertDevnet, decryptFalconKey, DEVNET_RPC, FalconKeypair, keypairWallet, vaultAddress, type Ctx, type FalconKeyFile } from "@candado/sdk";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

export interface GlobalOpts { url?: string; keypair?: string; falconKey?: string; vault?: string; vaultId?: string }

export const DEFAULT_FALCON_KEY = join(homedir(), ".config", "candado", "falcon.key.json");
const expand = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

/** --keypair > $SOLANA_KEYPAIR > solana CLI config keypair_path > ~/.config/solana/id.json */
export function keypairPath(o: GlobalOpts): string {
  if (o.keypair) return expand(o.keypair);
  if (process.env.SOLANA_KEYPAIR) return expand(process.env.SOLANA_KEYPAIR);
  const cfg = join(homedir(), ".config", "solana", "cli", "config.yml");
  if (existsSync(cfg)) {
    const m = /^keypair_path:\s*(.+)$/m.exec(readFileSync(cfg, "utf8"));
    if (m?.[1]) return expand(m[1].trim().replace(/^['"]|['"]$/g, ""));
  }
  return join(homedir(), ".config", "solana", "id.json");
}
export function loadKeypair(path: string): Keypair {
  if (!existsSync(path)) throw new Error(`Solana keypair not found: ${path} (use --keypair)`);
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

/** Devnet only: refuse anything that looks like mainnet before connecting, then check the genesis hash. */
export async function connect(o: GlobalOpts): Promise<Connection> {
  const url = o.url ?? process.env.CANDADO_RPC_URL ?? DEVNET_RPC;
  if (/mainnet/i.test(url) || url === "m") throw new Error("refusing mainnet: Candado is devnet only (unaudited)");
  const conn = new Connection(url === "devnet" || url === "d" ? DEVNET_RPC : url, "confirmed");
  await assertDevnet(conn);
  return conn;
}
export async function ctx(o: GlobalOpts): Promise<Ctx & { payer: Keypair }> {
  const payer = loadKeypair(keypairPath(o));
  return { connection: await connect(o), wallet: keypairWallet(payer), payer };
}

export function resolveVault(o: GlobalOpts, owner: PublicKey): PublicKey {
  if (o.vault) return new PublicKey(o.vault);
  return vaultAddress(owner, BigInt(o.vaultId ?? "1"));
}

export function falconKeyPath(o: GlobalOpts): string {
  return expand(o.falconKey ?? process.env.CANDADO_FALCON_KEY ?? DEFAULT_FALCON_KEY);
}

/** Hidden passphrase prompt; $CANDADO_PASSPHRASE for non-interactive runs. */
export async function passphrase(prompt = "Falcon key passphrase: "): Promise<string> {
  if (process.env.CANDADO_PASSPHRASE) return process.env.CANDADO_PASSPHRASE;
  if (!process.stdin.isTTY) throw new Error("no TTY for the passphrase prompt; set CANDADO_PASSPHRASE");
  let muted = false;
  const out = new Writable({ write(chunk, _enc, cb) { if (!muted) process.stderr.write(chunk); cb(); } });
  const rl = createInterface({ input: process.stdin, output: out, terminal: true });
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => { rl.close(); process.stderr.write("\n"); resolve(answer); });
    muted = true;
  });
}

export async function loadFalcon(o: GlobalOpts): Promise<FalconKeypair> {
  const path = falconKeyPath(o);
  if (!existsSync(path)) throw new Error(`Falcon key file not found: ${path} (run \`candado keygen\` or use --falcon-key)`);
  const file = JSON.parse(readFileSync(path, "utf8")) as FalconKeyFile;
  return decryptFalconKey(file, await passphrase());
}
