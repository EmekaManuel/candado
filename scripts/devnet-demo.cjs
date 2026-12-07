// Devnet demo driver (temporary; replaced by @candado/sdk + CLI in Prompt 5).
//   node scripts/devnet-demo.cjs vault                     create + activate vault #1 for the owner key
//   node scripts/devnet-demo.cjs ping <program>
//   node scripts/devnet-demo.cjs register <program>        register ProgramUpgrade authority
//   node scripts/devnet-demo.cjs upgrade <program> <buffer>
// Env: KEYPAIR (owner, default ~/.config/solana/candado-devnet.json),
//      FALCON_KEY (default ~/.config/candado/devnet-demo.falcon.json, created if missing; outside the repo).
const w = require('@solana/web3.js');
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { Falcon512 } = require('falcon512-js');

const URL = 'https://api.devnet.solana.com';
const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const PID = new w.PublicKey('Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd');
const LOADER = new w.PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const ACTION = { INIT: 0, UPGRADE: 1 };
const conn = new w.Connection(URL, 'confirmed');
const kpPath = process.env.KEYPAIR || path.join(os.homedir(), '.config/solana/candado-devnet.json');
const owner = w.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(kpPath))));
const falconPath = process.env.FALCON_KEY || path.join(os.homedir(), '.config/candado/devnet-demo.falcon.json');

const disc = n => crypto.createHash('sha256').update('global:' + n).digest().subarray(0, 8);
const sha = (...p) => { const h = crypto.createHash('sha256'); p.forEach(x => h.update(x)); return h.digest(); };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const pad = s => { const o = Buffer.alloc(666); Buffer.from(s).copy(o); return o; };
const link = s => `https://explorer.solana.com/tx/${s}?cluster=devnet`;
const pda = (seeds, prog = PID) => w.PublicKey.findProgramAddressSync(seeds, prog)[0];
const vault = pda([Buffer.from('vault'), owner.publicKey.toBuffer(), u64(1)]);
const vaultSigner = pda([Buffer.from('signer'), vault.toBuffer()]);

async function falconKey() {
  const f = await Falcon512.instance();
  if (!fs.existsSync(falconPath)) {
    const { sk, pk } = f.genkeys();
    fs.mkdirSync(path.dirname(falconPath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(falconPath, JSON.stringify({ pk: Buffer.from(pk).toString('hex'), sk: Buffer.from(sk).toString('hex') }), { mode: 0o600 });
    console.log('new Falcon key ->', falconPath, '(UNENCRYPTED devnet demo key; the CLI in Prompt 5 encrypts keys)');
  }
  const j = JSON.parse(fs.readFileSync(falconPath));
  return { pk: Buffer.from(j.pk, 'hex'), sign: m => pad(f.sign(Buffer.from(j.sk, 'hex'), m)) };
}
function message(action, nonce, expiry, argsHash) {
  return Buffer.concat([Buffer.from('Candado_V1\0\0', 'latin1'), new w.PublicKey(DEVNET_GENESIS).toBuffer(), PID.toBuffer(),
    vault.toBuffer(), Buffer.from([action]), u64(nonce), u64(expiry), argsHash]);
}
async function vaultState() {
  const acc = await conn.getAccountInfo(vault);
  if (!acc) return null;
  const o = 8 + 32 + 1024 + 32;
  return { status: acc.data[o], nonce: acc.data.readBigUInt64LE(o + 1) };
}
async function send(ix, { budget = true } = {}) {
  const tx = new w.Transaction();
  if (budget) tx.add(w.ComputeBudgetProgram.setComputeUnitLimit({ units: 450_000 }));
  tx.add(ix);
  const sig = await w.sendAndConfirmTransaction(conn, tx, [owner], { commitment: 'confirmed' });
  const r = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0 });
  const size = tx.serialize().length;
  console.log(`  tx ${link(sig)}\n  CU ${r.meta.computeUnitsConsumed}  size ${size} B`);
  return { sig, logs: r.meta.logMessages, cu: r.meta.computeUnitsConsumed, size };
}
const meta = (pubkey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });

async function cmdVault() {
  const key = await falconKey();
  let st = await vaultState();
  if (!st) {
    console.log('create_vault');
    const len = Buffer.alloc(4); len.writeUInt32LE(key.pk.length);
    const delay = Buffer.alloc(8); delay.writeBigInt64LE(3600n);
    const label = Buffer.alloc(32); Buffer.from('candado demo').copy(label);
    await send(new w.TransactionInstruction({ programId: PID, data: Buffer.concat([disc('create_vault'), u64(1), len, key.pk, delay, label]),
      keys: [meta(owner.publicKey, true, true), meta(vault, true), meta(w.SystemProgram.programId)] }), { budget: false });
    st = await vaultState();
  }
  if (st.status === 0) {
    console.log('activate_vault (Falcon proof of possession over INIT)');
    const expiry = (await conn.getSlot()) + 300;
    const sig = key.sign(message(ACTION.INIT, 0, expiry, sha(owner.publicKey.toBuffer(), vault.toBuffer())));
    await send(new w.TransactionInstruction({ programId: PID, data: Buffer.concat([disc('activate_vault'), u64(0), u64(expiry), sig]),
      keys: [meta(owner.publicKey, false, true), meta(vault, true)] }));
    st = await vaultState();
  }
  console.log(`vault ${vault.toBase58()}  status ${st.status === 1 ? 'Active' : 'Pending'}  nonce ${st.nonce}`);
  console.log(`vault signer ${vaultSigner.toBase58()}`);
}
async function cmdPing(program) {
  const r = await send(new w.TransactionInstruction({ programId: new w.PublicKey(program), keys: [], data: Buffer.alloc(0) }), { budget: false });
  console.log(' ', r.logs.filter(l => l.includes('beacon')).join(' | '));
}
async function cmdRegister(program) {
  const p = new w.PublicKey(program);
  const pd = pda([p.toBuffer()], LOADER);
  const record = pda([Buffer.from('asset'), vault.toBuffer(), p.toBuffer(), Buffer.from([0])]);
  console.log('register_authority ProgramUpgrade');
  await send(new w.TransactionInstruction({ programId: PID, data: Buffer.concat([disc('register_authority'), Buffer.from([0])]),
    keys: [meta(owner.publicKey, true, true), meta(vault), meta(vaultSigner), meta(p), meta(pd), meta(record, true), meta(w.SystemProgram.programId)] }), { budget: false });
}
async function cmdUpgrade(program, buffer) {
  const key = await falconKey();
  const p = new w.PublicKey(program), b = new w.PublicKey(buffer);
  const pd = pda([p.toBuffer()], LOADER);
  const { nonce } = await vaultState();
  const expiry = (await conn.getSlot()) + 300;
  const keys = [owner.publicKey, vault, vaultSigner, p, pd, b, owner.publicKey]; // spill = owner
  const sig = key.sign(message(ACTION.UPGRADE, nonce, expiry, sha(...keys.map(k => k.toBuffer()))));
  console.log(`upgrade_program (nonce ${nonce}, owner Ed25519 + Falcon-512)`);
  await send(new w.TransactionInstruction({ programId: PID, data: Buffer.concat([disc('upgrade_program'), u64(nonce), u64(expiry), sig]),
    keys: [meta(owner.publicKey, true, true), meta(vault, true), meta(vaultSigner), meta(p, true), meta(pd, true), meta(b, true), meta(owner.publicKey, true, true),
      meta(w.SYSVAR_RENT_PUBKEY), meta(w.SYSVAR_CLOCK_PUBKEY), meta(LOADER)] }));
}

(async () => {
  if ((await conn.getGenesisHash()) !== DEVNET_GENESIS) throw new Error('refusing: RPC is not devnet');
  const [cmd, ...args] = process.argv.slice(2);
  const cmds = { vault: cmdVault, ping: cmdPing, register: cmdRegister, upgrade: cmdUpgrade };
  if (!cmds[cmd]) { console.log('usage: vault | ping <program> | register <program> | upgrade <program> <buffer>'); process.exit(1); }
  await cmds[cmd](...args);
})().catch(e => { console.error(e.logs ? e.logs.join('\n') : e); process.exit(1); });
