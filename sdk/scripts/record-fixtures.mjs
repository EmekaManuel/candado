#!/usr/bin/env node
// Records real chain data for scanner tests (read-only RPC calls only), or just prints scans.
//   node scripts/record-fixtures.mjs <mainnet|devnet> <rpc-url> [--out <fixture.json>] [--note <text>] <address>...
// Build first (pnpm build). The fixture replays every RPC answer the scans needed; tests then
// run the scanner offline against it (test/scan.test.ts).
import { Connection } from "@solana/web3.js";
import { writeFileSync } from "node:fs";
import { connectionSource, detectCluster, FIXTURE_RESOLVE_LIMITS, RecordingSource, scan } from "../dist/scan/index.js";

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const out = opt("--out"), note = opt("--note");
const [cluster, url, ...addrs] = args;
if (!["mainnet", "devnet"].includes(cluster) || !url || !addrs.length) {
  console.error("usage: record-fixtures.mjs <mainnet|devnet> <rpc-url> [--out file] [--note text] <address>...");
  process.exit(1);
}
const conn = new Connection(url, "confirmed");
const actual = await detectCluster(conn);
if (actual !== cluster) throw new Error(`RPC serves ${actual}, not ${cluster}`);
const src = new RecordingSource(connectionSource(conn, cluster));
const results = {};
for (const a of addrs) {
  const t = Date.now();
  try {
    const r = await scan(src, a, out ? { resolve: FIXTURE_RESOLVE_LIMITS } : {});
    results[a] = r;
    console.log(`\n== ${a}  ${r.title}  score ${r.score ?? "n/a"}  (${Date.now() - t} ms)\n   ${r.summary}`);
    for (const i of r.items) {
      const c = i.controller.kind === "ed25519" || i.controller.kind === "none" ? "" : ` [${i.controller.kind}]`;
      console.log(`   ${i.icon} ${i.label.padEnd(16)} ${i.role}: ${i.authority ?? "none"}${c}`);
      for (const x of i.reasons) console.log(`       - ${x}`);
      console.log(`       next: ${i.next}`);
    }
    for (const n of [...r.notes, ...r.limits]) console.log(`   note: ${n}`);
  } catch (e) {
    console.log(`\n== ${a}  ERROR ${e.message}`);
  }
}
if (out) {
  writeFileSync(out, JSON.stringify(src.fixture(note), null, 1) + "\n");
  console.log(`\nwrote ${out} (${Object.keys(src.calls).length} recorded calls)`);
}
