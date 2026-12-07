import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FIXTURE_RESOLVE_LIMITS, fixtureSource, scan, type Fixture, type ScanSource } from "@candado/sdk/scan";
import { ConfigError, createScanHandler } from "../_lib/handler.ts";

const fixture = JSON.parse(readFileSync(new URL("../../sdk/test/fixtures/mainnet-mints.json", import.meta.url), "utf8")) as Fixture;
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const get = (q: string, ip = "1.2.3.4") => new Request(`https://x.test/api/scan?${q}`, { headers: { "x-forwarded-for": ip } });

function setup(o: { perMin?: number; source?: () => Promise<ScanSource> } = {}) {
  let t = 1_000_000, scans = 0;
  const src = fixtureSource(fixture);
  const h = createScanHandler({
    source: o.source ?? (async () => src),
    rateLimitPerMin: o.perMin ?? 20,
    now: () => t,
    run: async (s, a) => { scans++; return scan(s, a, { resolve: FIXTURE_RESOLVE_LIMITS }); },
  });
  return { h, advance: (ms: number) => { t += ms; }, scans: () => scans };
}

describe("mainnet scan API", () => {
  it("scans a mainnet address and returns the report", async () => {
    const { h } = setup();
    const r = await h(get(`address=${USDC}`));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toMatch(/s-maxage=60/);
    const body = await r.json();
    expect(body.cluster).toBe("mainnet");
    expect(body.items[0].label).toBe("Quantum-exposed");
  });

  it("caches for 60 s", async () => {
    const { h, advance, scans } = setup();
    expect((await h(get(`address=${USDC}`))).headers.get("x-cache")).toBe("MISS");
    advance(59_000);
    expect((await h(get(`address=${USDC}`))).headers.get("x-cache")).toBe("HIT");
    expect(scans()).toBe(1);
    advance(2_000);
    expect((await h(get(`address=${USDC}`))).headers.get("x-cache")).toBe("MISS");
    expect(scans()).toBe(2);
  });

  it("rate limits per IP per minute", async () => {
    const { h, advance } = setup({ perMin: 2 });
    const addrs = [USDC, "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo"];
    expect((await h(get(`address=${addrs[0]}`))).status).toBe(200);
    expect((await h(get(`address=${addrs[1]}`))).status).toBe(200);
    const limited = await h(get(`address=${addrs[2]}`));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await h(get(`address=${addrs[2]}`, "5.6.7.8"))).status).toBe(200); // other client
    advance(60_000);
    expect((await h(get(`address=${addrs[2]}`))).status).toBe(200);
  });

  it("rejects bad input and devnet", async () => {
    const { h } = setup();
    expect((await h(get("address=nope"))).status).toBe(400);
    expect((await h(get(`address=${USDC}&cluster=devnet`))).status).toBe(400);
    expect((await h(new Request("https://x.test/api/scan", { method: "POST" }))).status).toBe(405);
    expect((await h(new Request("https://x.test/api/scan", { method: "OPTIONS" }))).status).toBe(204);
  });

  it("never leaks the RPC URL in errors", async () => {
    const secret = "https://mainnet.example-rpc.test/?api-key=SECRET123";
    const { h } = setup({ source: async () => ({ ...fixtureSource(fixture), getAccount: async () => { throw new Error(`fetch failed: ${secret}`); } }) });
    const r = await h(get(`address=${USDC}`));
    expect(r.status).toBe(502);
    expect(await r.text()).not.toMatch(/SECRET123|example-rpc/);
  });

  it("503 when the server has no mainnet RPC configured", async () => {
    const { h } = setup({ source: async () => { throw new ConfigError("MAINNET_RPC_URL is not set"); } });
    const r = await h(get(`address=${USDC}`));
    expect(r.status).toBe(503);
    expect(await r.text()).not.toMatch(/MAINNET_RPC_URL/);
  });
});
