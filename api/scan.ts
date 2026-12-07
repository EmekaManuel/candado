/**
 * Vercel function: GET /api/scan?address=<base58>. Env (server-side only): MAINNET_RPC_URL,
 * RATE_LIMIT_PER_MIN (default 20), ALLOWED_ORIGIN (default *).
 */
import { Connection } from "@solana/web3.js";
import { connectionSource, detectCluster, type ScanSource } from "@candado/sdk/scan";
import { ConfigError, createScanHandler } from "./_lib/handler.ts";

let source: Promise<ScanSource> | undefined;

/** One source per instance; checks once that the configured RPC really serves mainnet. */
function mainnetSource(): Promise<ScanSource> {
  source ??= (async () => {
    const url = process.env.MAINNET_RPC_URL;
    if (!url) throw new ConfigError("MAINNET_RPC_URL is not set");
    const conn = new Connection(url, "confirmed");
    if ((await detectCluster(conn)) !== "mainnet") throw new ConfigError("MAINNET_RPC_URL does not serve mainnet");
    return connectionSource(conn, "mainnet");
  })().catch((e) => { source = undefined; throw e; });
  return source;
}

const handler = createScanHandler({
  source: mainnetSource,
  rateLimitPerMin: Number(process.env.RATE_LIMIT_PER_MIN) || 20,
  allowedOrigin: process.env.ALLOWED_ORIGIN || "*",
});

export const GET = handler;
export const OPTIONS = handler;
