// Drives the live web app (default https://candado-two.vercel.app, override with APP=) in headless Chrome:
// connect -> Falcon key -> create + activate vault -> test mint -> lock -> "Try without Falcon" (checked onchain:
// Custom 6000) -> mint with both keys -> demo beacon -> lock -> "Try without Falcon" -> upgrade v1 -> v2 (ping log)
// -> fund the treasury -> transfer with both keys -> Falcon-only recovery -> countdown -> owner cancels -> restart
// -> wait out the 60 s demo delay -> complete.
// The wallet is a throwaway devnet Wallet Standard wallet: its key is generated here, lives only in this process,
// signs in Node (page.exposeFunction), is funded with 0.6 devnet SOL from KEYPAIR and swept back at the end.
// Devnet only: funding uses `solana transfer -u devnet` and the app itself only sends to devnet.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
const req = createRequire(new URL("../squads/package.json", import.meta.url));
// Playwright is not a repo dependency: PLAYWRIGHT_DIR=<dir containing node_modules/playwright> (e.g. an `npx playwright` cache).
const { chromium } = createRequire(join(process.env.PLAYWRIGHT_DIR ?? process.cwd(), "package.json"))("playwright");
const web3 = req("@solana/web3.js");
import { createPrivateKey, sign as edSign } from "node:crypto";

const APP = process.env.APP ?? "https://candado-two.vercel.app";
const OUT = process.env.OUT ?? join(process.cwd(), "browser-e2e-out/"); mkdirSync(OUT, { recursive: true });
const kp = web3.Keypair.generate();
const newOwner = web3.Keypair.generate().publicKey.toBase58();
const pub = kp.publicKey.toBase58();
const edKey = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(kp.secretKey.subarray(0, 32))]), format: "der", type: "pkcs8" });
console.log("burner", pub);
const FUNDER = process.env.KEYPAIR ?? `${process.env.HOME}/.config/solana/candado-devnet.json`;
execFileSync("solana", ["transfer", pub, "0.6", "--allow-unfunded-recipient", "-k", FUNDER, "-u", "devnet"], { stdio: "inherit" });

const conn = new web3.Connection("https://api.devnet.solana.com", "confirmed");
const funderPk = new web3.PublicKey(execFileSync("solana", ["address", "-k", FUNDER], { encoding: "utf8" }).trim());
/** Return the burner's SOL to the funder (the burner key only exists in this process). */
async function sweep() {
  try {
    const bal = await conn.getBalance(kp.publicKey);
    if (bal <= 10_000) return;
    const tx = new web3.Transaction().add(web3.SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: funderPk, lamports: bal - 5000 }));
    const sig = await web3.sendAndConfirmTransaction(conn, tx, [kp]);
    console.log(`swept ${(bal - 5000) / 1e9} SOL back to the funder: ${sig}`);
  } catch (e) { console.log("sweep failed:", String(e).slice(0, 200)); }
}
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
const page = await context.newPage();
const log = [];
page.on("console", (m) => { if (m.type() === "error") log.push(`console.error: ${m.text()}`); });
await page.exposeFunction("burnerSign", (bytes) => Array.from(edSign(null, Buffer.from(bytes), edKey)));
await page.addInitScript(({ address, pk }) => {
  const publicKey = Uint8Array.from(pk);
  const chains = ["solana:devnet"];
  const account = { address, publicKey, chains, features: ["solana:signTransaction"], label: "Burner", icon: undefined };
  function cu16(b, o) { let v = 0, s = 0, n = 0; for (;;) { const x = b[o + n++]; v |= (x & 0x7f) << s; if (!(x & 0x80)) return [v, n]; s += 7; } }
  async function signOne(tx) {
    const b = Uint8Array.from(tx);
    const [nsig, l1] = cu16(b, 0);
    const msgStart = l1 + 64 * nsig;
    const msg = b.subarray(msgStart);
    let o = (msg[0] & 0x80) ? 1 : 0;
    o += 3;
    const [nkeys, l2] = cu16(msg, o); o += l2;
    let idx = -1;
    for (let i = 0; i < nkeys; i++) { const k = msg.subarray(o + 32 * i, o + 32 * i + 32); if (k.every((x, j) => x === publicKey[j])) { idx = i; break; } }
    if (idx < 0 || idx >= nsig) throw new Error("burner is not a signer of this transaction");
    const sig = Uint8Array.from(await window.burnerSign(Array.from(msg)));
    b.set(sig, l1 + 64 * idx);
    return b;
  }
  const listeners = {};
  const wallet = {
    version: "1.0.0", name: "Burner (test)", chains,
    icon: "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#888"/></svg>'),
    accounts: [],
    features: {
      "standard:connect": { version: "1.0.0", connect: async () => { wallet.accounts = [account]; (listeners.change ?? []).forEach((f) => f({ accounts: wallet.accounts })); return { accounts: wallet.accounts }; } },
      "standard:disconnect": { version: "1.0.0", disconnect: async () => { wallet.accounts = []; } },
      "standard:events": { version: "1.0.0", on: (e, f) => { (listeners[e] ??= []).push(f); return () => { listeners[e] = listeners[e].filter((x) => x !== f); }; } },
      "solana:signTransaction": { version: "1.0.0", supportedTransactionVersions: ["legacy", 0],
        signTransaction: async (...inputs) => Promise.all(inputs.map(async (i) => ({ signedTransaction: await signOne(i.transaction) }))) },
    },
  };
  const register = (api) => api.register(wallet);
  window.addEventListener("wallet-standard:app-ready", (e) => register(e.detail));
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
}, { address: pub, pk: Array.from(kp.publicKey.toBytes()) });

let shot = 0;
async function snap(name) { const p = `${OUT}${String(++shot).padStart(2, "0")}-${name}.png`; await page.screenshot({ path: p, fullPage: true }); return p; }
const text = () => page.locator("main").innerText().catch(() => page.locator("body").innerText());
async function step(name, fn) {
  process.stdout.write(`- ${name} … `);
  try { await fn(); console.log("ok"); await snap(name.replace(/\W+/g, "-")); }
  catch (e) { console.log("FAILED"); const p = await snap("fail-" + name.replace(/\W+/g, "-")); console.log(String(e).slice(0, 800)); console.log("screenshot", p); console.log((await text()).slice(0, 3000)); console.log(log.slice(-10).join("\n")); await browser.close(); await sweep(); process.exit(1); }
}
const waitIdle = async (ms = 120_000) => page.waitForFunction(() => !document.querySelector('[role="status"][aria-busy="true"], .app-busy'), null, { timeout: ms }).catch(() => {});
const seen = (re, timeout = 120_000) => page.waitForFunction((src) => new RegExp(src, "i").test(document.body.innerText), re.source, { timeout });
const btn = (name) => page.getByRole("button", { name, exact: false });

await step("open lock", async () => { await page.goto(`${APP}/app/lock`, { waitUntil: "networkidle" }); });
await step("connect burner", async () => {
  await page.getByRole("button", { name: /Connect wallet|Connect a devnet wallet/ }).first().click();
  await page.getByRole("button", { name: /Connect Burner/ }).click();
  await page.getByText(pub.slice(0, 4)).first().waitFor({ timeout: 20_000 });
});
await step("generate falcon key", async () => {
  await page.getByPlaceholder("At least 8 characters").fill("burner-test-passphrase");
  const dl = page.waitForEvent("download", { timeout: 60_000 });
  await btn("Generate and download").click();
  await dl;
  await page.getByText("Forget key").waitFor({ timeout: 60_000 });
});
await step("create and activate vault", async () => {
  await btn("Create and activate vault").click();
  await seen(/Vault activated/, 180_000);
});
await step("create test mint", async () => {
  await btn("Create test mint").click();
  await btn("Select test mint").waitFor({ timeout: 120_000 });
  await btn("Select test mint").click();
  await btn("Lock this authority").waitFor({ timeout: 60_000 });
});
await step("lock mint authority", async () => {
  await btn("Lock this authority").click();
  await seen(/Authority moved and registered/, 120_000);
});
writeFileSync(`${OUT}state.json`, JSON.stringify({ burner: pub, newOwner }, null, 2));

await step("open use", async () => { await page.getByRole("link", { name: /^Use/ }).first().click(); await page.waitForTimeout(1500); });
await step("choose mint mode", async () => {
  const group = page.getByRole("group", { name: "Vault action" });
  await group.getByRole("button", { name: /Mint/i }).click();
  await page.getByLabel(/Amount \(base units\)/).fill("1000");
});
/** "Try without Falcon", then confirm the receipt link is an onchain failure with Candado error 6000. */
async function rejectOnchain(tag) {
  await btn("Try without Falcon").click();
  await btn("Send invalid signature").click();
  await seen(/Rejected onchain · BadFalconSignature/, 180_000);
  const href = await page.evaluate(() => [...document.querySelectorAll('a[href*="explorer.solana.com/tx/"]')]
    .find((a) => a.offsetParent !== null && /Rejected onchain/.test(a.closest("div")?.parentElement?.innerText ?? ""))?.href ?? null);
  const sig = href?.match(/tx\/(\w+)/)?.[1];
  let t = null;
  for (let i = 0; sig && !t && i < 15; i++) { t = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }); if (!t) await page.waitForTimeout(2000); }
  const err = t?.meta?.err;
  if (!err?.InstructionError || JSON.stringify(err.InstructionError[1]) !== JSON.stringify({ Custom: 6000 })) throw new Error(`receipt ${href} is not an onchain BadFalconSignature (6000) failure: ${JSON.stringify(err)}`);
  console.log(`\n  ${tag} rejection onchain: ${href}`);
  writeFileSync(`${OUT}reject-${tag}.txt`, href ?? "");
}
await step("try without falcon (mint)", () => rejectOnchain("mint"));
await step("mint with falcon", async () => {
  await page.waitForTimeout(2000);
  await btn("Mint with both keys").click();
  await seen(/Ed25519 ✓ \+ Falcon-512 ✓ verified onchain/, 120_000);
});


const useMode = async (name) => { await page.getByRole("group", { name: "Vault action" }).getByRole("button", { name }).click(); await page.waitForTimeout(1500); };
await step("deploy demo beacon", async () => {
  await page.getByRole("link", { name: /^Lock/ }).first().click();
  await btn("Deploy demo beacon").click();
  await btn("Select beacon").waitFor({ timeout: 300_000 });
  await btn("Lock this authority").waitFor({ timeout: 60_000 });
});
await step("lock beacon upgrade authority", async () => {
  await btn("Lock this authority").click();
  await btn("Lock this authority").waitFor({ state: "hidden", timeout: 120_000 });
  await seen(/Authority moved and registered/, 60_000);
});
await step("open use (beacon)", async () => { await page.getByRole("link", { name: /^Use/ }).first().click(); await useMode(/Upgrade program/); await seen(/beacon v1/, 60_000); });
await step("try without falcon (upgrade)", () => rejectOnchain("upgrade"));
await step("upgrade beacon v1 -> v2", async () => {
  await btn("Upgrade with both keys").click();
  await seen(/Ed25519 ✓ \+ Falcon-512 ✓ verified onchain/, 300_000);
  await seen(/After\s*beacon v2/, 60_000);
  console.log("\n  ping log after upgrade: beacon v2");
});
await step("fund treasury and transfer", async () => {
  const PROGRAM = new web3.PublicKey("Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd");
  const id = Buffer.alloc(8); id.writeBigUInt64LE(1n);
  const [vault] = web3.PublicKey.findProgramAddressSync([Buffer.from("vault"), kp.publicKey.toBuffer(), id], PROGRAM);
  const [treasury] = web3.PublicKey.findProgramAddressSync([Buffer.from("signer"), vault.toBuffer()], PROGRAM);
  const fund = new web3.Transaction().add(web3.SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: treasury, lamports: 10_000_000 }));
  await web3.sendAndConfirmTransaction(conn, fund, [kp]);
  await useMode(/Transfer/);
  await seen(/Treasury balance · 0\.01 devnet SOL/, 60_000);
  await page.getByLabel(/Recipient address/).fill(funderPk.toBase58());
  await page.getByLabel(/Amount \(SOL\)/).fill("0.002");
  await btn("Transfer with both keys").click();
  await seen(/Ed25519 ✓ \+ Falcon-512 ✓ verified onchain/, 180_000);
});

await step("open recover", async () => { await page.getByRole("link", { name: /^Recover/ }).first().click(); await page.waitForTimeout(1500); });
async function startRecovery() {
  await page.getByLabel(/New owner address/).fill(newOwner);
  await btn("Start recovery").click();
  await btn("Confirm Falcon recovery").click();
  await page.getByRole("timer", { name: "Recovery time remaining" }).waitFor({ timeout: 120_000 });
}
await step("start recovery (falcon only)", startRecovery);
await step("countdown ticks", async () => {
  const t = page.getByRole("timer", { name: "Recovery time remaining" });
  const a = await t.innerText(); await page.waitForTimeout(3500); const b = await t.innerText();
  console.log(`\n  timer ${a} -> ${b}`);
  if (a === b) throw new Error("countdown did not move");
});
await step("owner cancels", async () => {
  await btn("Cancel recovery").click();
  await seen(/Recovery cancelled/, 120_000);
});
await step("start recovery again", async () => { await page.waitForTimeout(2000); await startRecovery(); });
await step("wait out 60 s delay", async () => {
  await seen(/Ready to complete/, 150_000);
});
await step("complete recovery", async () => {
  await btn("Complete recovery").click();
  await seen(/Recovery completed/, 120_000);
  const owner = await page.getByText(newOwner.slice(0, 4)).count();
  console.log(`\n  new owner shown: ${owner > 0}`);
});
const links = await page.locator('a[href*="explorer.solana.com/tx/"]').evaluateAll((as) => as.filter((a) => a.offsetParent !== null).map((a) => a.href));
writeFileSync(`${OUT}links.json`, JSON.stringify([...new Set(links)], null, 2));
console.log("\nALL BROWSER STEPS PASSED; console errors:", log.length, "\nscreenshots", OUT);
await browser.close();
await sweep();
