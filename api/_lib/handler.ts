/**
 * Mainnet scan endpoint: GET /api/scan?address=<base58>
 *
 * Runs the read-only scanner against mainnet with an RPC URL that only the server knows.
 * Devnet scans run in the browser and never come here. Web-standard Request -> Response,
 * so the same handler runs as a Vercel function, a Cloudflare worker or under plain Node.
 *
 * - 60 s cache: in memory per instance + `Cache-Control: s-maxage=60` for the CDN.
 * - Rate limit: fixed window per client IP, in memory per instance (a hackathon-grade limit;
 *   production would use a shared store).
 * - Errors never echo upstream messages that could contain the RPC URL or its key.
 */
import { isValidAddress, scan, type ScanReport, type ScanSource } from "@candado/sdk/scan";

export interface HandlerOptions {
  /** Creates (or returns a cached) mainnet source. Throw ConfigError if the server isn't configured. */
  source: () => Promise<ScanSource>;
  cacheTtlMs?: number;
  rateLimitPerMin?: number;
  allowedOrigin?: string;
  now?: () => number;
  /** Override scan (tests). */
  run?: (src: ScanSource, address: string) => Promise<ScanReport>;
}

export class ConfigError extends Error {}

/** Messages our own scanner throws that are safe (and useful) to show. Everything else is generic. */
const SAFE = [/^not a valid Solana address/, /is a loader data account/, /upgradeable program account without/, /ProgramData .* not found/];

export function createScanHandler(o: HandlerOptions): (req: Request) => Promise<Response> {
  const ttl = o.cacheTtlMs ?? 60_000;
  const perMin = o.rateLimitPerMin ?? 20;
  const now = o.now ?? Date.now;
  const origin = o.allowedOrigin ?? "*";
  const cache = new Map<string, { at: number; body: string }>();
  const inflight = new Map<string, Promise<string>>();
  const hits = new Map<string, { windowStart: number; n: number }>();
  const run = o.run ?? ((src: ScanSource, a: string) => scan(src, a));

  const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
    new Response(status === 204 ? null : typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "GET, OPTIONS",
        vary: "origin",
        ...extra,
      },
    });

  return async (req: Request) => {
    if (req.method === "OPTIONS") return json(204, "");
    if (req.method !== "GET") return json(405, { error: "GET only" });

    const url = new URL(req.url);
    const address = (url.searchParams.get("address") ?? "").trim();
    const cluster = url.searchParams.get("cluster") ?? "mainnet";
    if (cluster !== "mainnet") return json(400, { error: "This endpoint scans mainnet only; devnet scans run in the browser." });
    if (!isValidAddress(address)) return json(400, { error: "Pass ?address=<base58 Solana address>." });

    const t = now();
    const cached = cache.get(address);
    if (cached && t - cached.at < ttl) {
      return json(200, cached.body, { "x-cache": "HIT", "cache-control": "public, s-maxage=60, stale-while-revalidate=30" });
    }

    const ip = (req.headers.get("x-forwarded-for")?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
    const h = hits.get(ip);
    if (!h || t - h.windowStart >= 60_000) hits.set(ip, { windowStart: t, n: 1 });
    else if (++h.n > perMin) {
      const retry = Math.ceil((h.windowStart + 60_000 - t) / 1000);
      return json(429, { error: `Rate limit: ${perMin} scans per minute.` }, { "retry-after": String(retry) });
    }
    if (hits.size > 10_000) for (const [k, v] of hits) if (t - v.windowStart >= 60_000) hits.delete(k);

    try {
      let p = inflight.get(address);
      if (!p) {
        p = (async () => JSON.stringify(await run(await o.source(), address)))();
        inflight.set(address, p);
        p.finally(() => inflight.delete(address)).catch(() => {});
      }
      const body = await p;
      cache.set(address, { at: t, body });
      if (cache.size > 1000) cache.delete(cache.keys().next().value!);
      return json(200, body, { "x-cache": "MISS", "cache-control": "public, s-maxage=60, stale-while-revalidate=30" });
    } catch (e) {
      if (e instanceof ConfigError) return json(503, { error: "Mainnet scanning isn't configured on this server." });
      const msg = (e as Error)?.message ?? "";
      if (SAFE.some((r) => r.test(msg)) && !/https?:\/\//i.test(msg)) return json(400, { error: msg });
      return json(502, { error: "The scan failed while reading mainnet. Try again in a minute." });
    }
  };
}
