// Spike devnet driver: store_key, verify good / bitflip / wrong-msg, CU stats, tx sizes.
const web3 = require('@solana/web3.js');
const fs = require('fs'), crypto = require('crypto');
const { Falcon512 } = require('falcon512-js');
const { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram, ComputeBudgetProgram } = web3;
const PID = new PublicKey('Bb4u2nf91cDUJiSwYd3g3fms3MjqfRCb8grSZcdci6sC');
const conn = new Connection('https://api.devnet.solana.com', 'confirmed');
const funder = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.HOME + '/.config/solana/candado-devnet.json'))));
// Per-run payer persisted (gitignored) so the stored key PDA stays usable across runs.
const PF = 'spike-payer-keypair.json', FF = 'spike.falcon.json';
const payer = fs.existsSync(PF) ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(PF)))) : Keypair.generate();
if (!fs.existsSync(PF)) fs.writeFileSync(PF, JSON.stringify([...payer.secretKey]));
const disc = n => crypto.createHash('sha256').update('global:' + n).digest().subarray(0, 8);
const pad = s => { const o = Buffer.alloc(666); Buffer.from(s).copy(o); return o; };
const [keyPda] = PublicKey.findProgramAddressSync([Buffer.from('key'), payer.publicKey.toBuffer()], PID);
const cu = ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 });

async function tx(ix, { send = false, budget = true } = {}) {
  const t = new Transaction().add(...(budget ? [cu] : []), ix);
  t.feePayer = payer.publicKey; t.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  t.sign(payer);
  const size = t.serialize().length;
  if (send) { const sig = await web3.sendAndConfirmTransaction(conn, t, [payer], { commitment: 'confirmed' }); return { size, sig }; }
  const r = await conn.simulateTransaction(t);
  return { size, err: r.value.err, units: r.value.unitsConsumed, logs: r.value.logs };
}
const storeIx = pk => new TransactionInstruction({ programId: PID, keys: [
  { pubkey: payer.publicKey, isSigner: true, isWritable: true }, { pubkey: keyPda, isSigner: false, isWritable: true },
  { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }], data: Buffer.concat([disc('store_key'), pk]) });
const verifyIx = (sig, msg) => { const l = Buffer.alloc(4); l.writeUInt32LE(msg.length);
  return new TransactionInstruction({ programId: PID, keys: [
    { pubkey: keyPda, isSigner: false, isWritable: false }, { pubkey: payer.publicKey, isSigner: true, isWritable: false }],
    data: Buffer.concat([disc('verify'), sig, l, msg]) }); };

(async () => {
  const f = await Falcon512.instance();
  if ((await conn.getBalance(payer.publicKey)) < 50_000_000) { const t = new Transaction().add(SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: payer.publicKey, lamports: 100_000_000 })); await web3.sendAndConfirmTransaction(conn, t, [funder]); }
  let kp; if (fs.existsSync(FF)) { const j = JSON.parse(fs.readFileSync(FF)); kp = { sk: Buffer.from(j.sk, 'hex'), pk: Buffer.from(j.pk, 'hex') }; } else { kp = f.genkeys(); fs.writeFileSync(FF, JSON.stringify({ sk: Buffer.from(kp.sk).toString('hex'), pk: Buffer.from(kp.pk).toString('hex') })); }
  const { sk, pk } = kp;
  const msg = Buffer.from('candado spike: 157-byte message goes here'.padEnd(157, '.'));
  let sig = pad(f.sign(sk, msg));
  console.log('sig header', sig[0].toString(16), 'len', sig.length);
  if (!(await conn.getAccountInfo(keyPda))) {
    const r = await tx(storeIx(Buffer.from(pk)), { send: true });
    console.log('store_key size', r.size, 'sig', r.sig);
    const sim = await tx(storeIx(Buffer.from(pk)));
    // (already exists now, so sim errors; CU for store measured from tx logs below)
    const t = await conn.getTransaction(r.sig, { maxSupportedTransactionVersion: 0 });
    console.log('store_key CU', t.meta.computeUnitsConsumed);
  } else console.log('key PDA already exists', keyPda.toBase58(), '(delete not possible; use a new payer to re-store)');
  // good, 20 runs via simulation
  const us = [];
  for (let i = 0; i < 20; i++) { const m = Buffer.from(`run ${i} `.padEnd(157, 'x')); const r = await tx(verifyIx(pad(f.sign(sk, m)), m)); if (r.err) { console.log('UNEXPECTED', r); process.exit(1); } us.push(r.units); }
  console.log('verify CU min/max over 20:', Math.min(...us), Math.max(...us), 'tx size', (await tx(verifyIx(sig, msg))).size);
  const good = await tx(verifyIx(sig, msg), { send: true }); console.log('good verify sent', good.sig, 'size', good.size);
  const flipped = Buffer.from(sig); flipped[100] ^= 1;
  const b = await tx(verifyIx(flipped, msg)); console.log('bitflip:', JSON.stringify(b.err), b.logs.filter(l => /Error|Falcon/.test(l)).join(' | '));
  const w = await tx(verifyIx(sig, Buffer.from('different message'))); console.log('wrong msg:', JSON.stringify(w.err), w.logs.filter(l => /Error|Falcon/.test(l)).join(' | '));
  // tx size headroom: verify tx without compute budget ix
  console.log('verify tx size w/o budget ix', (await tx(verifyIx(sig, msg), { budget: false })).size, '(limit 1232)');
})().catch(e => { console.error(e); process.exit(1); });
