/**
 * Local server for the scan endpoint (Node 24 runs this TypeScript directly):
 *   MAINNET_RPC_URL=... node api/dev-server.ts      -> http://localhost:8787/api/scan?address=...
 */
import { createServer } from "node:http";
import { GET } from "./scan.ts";

const port = Number(process.env.PORT) || 8787;
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  if (url.pathname !== "/api/scan") { res.writeHead(404).end(); return; }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const r = await GET(new Request(url, { method: req.method, headers }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(await r.text());
}).listen(port, () => console.log(`scan API on http://localhost:${port}/api/scan?address=...`));
