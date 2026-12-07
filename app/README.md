# Candado web app

From the repository root, run `pnpm install`, `pnpm --filter @candado/sdk build`, then `pnpm --filter @candado/app dev`. Vite opens on port 5173. The browser uses the public Solana devnet RPC by default. Set `VITE_DEVNET_RPC_URL` in `app/.env.local` to use a different public devnet endpoint.

The public landing page is at `/`. **Launch app** opens `/app/scan`. Lock, Use, Recover, and Vaults link directly to an asset or vault address when one is selected. Set `VITE_PROJECT_REPO_URL` to a public GitHub repository to enable project and release links. The production build includes a downloadable TypeScript SDK package.

For local mainnet scans, run the read-only API on port 8787 with `MAINNET_RPC_URL=https://api.mainnet-beta.solana.com pnpm --filter candado-api dev`. The app proxies `/api/scan` to that server. Vercel serves both the web app and the scan function from the repository root. Set `MAINNET_RPC_URL` on the server to use your own RPC provider.

## Devnet demo

1. In **Scan**, select **Try the demo program** to see the shared beacon’s authority. To change an authority, use a beacon or mint you own.
2. Connect Phantom or Solflare on devnet. In **Lock**, generate and save an encrypted Falcon backup or import one. Create and activate a demo vault, then deploy your own beacon or create a test mint. Move each authority into the vault and review its fresh scan.
3. In **Use**, choose **Upgrade program** to compare the `beacon v1` and `beacon v2` logs, or **Mint tokens** to mint into your connected wallet. **Transfer** sends devnet SOL from a funded vault signer. Use **Try without Falcon** on a beacon before upgrading or on a locked mint to see the program’s rejection and its explorer receipt.
4. In **Recover**, use the Falcon key and any funded devnet wallet to start recovery to a different address you control. The current owner can cancel before the delay ends. Anyone can complete recovery from that point. **Vault** shows the new owner, nonce, registered authorities, and recent events.

The demo uses about 0.2 devnet SOL of available balance for rent and fees. Keep the tab open during beacon deployment and upgrade so you can resume interrupted buffer writes. The buffer stays under the deployer’s authority until a successful upgrade. Copy the vault address and keep its encrypted Falcon backup so you can open the vault from a new browser session or wallet.

The shipped beacon images come from `demo/beacon/build.sh`. To refresh them, run that script and copy `out/beacon_v1.so` and `out/beacon_v2.so` to `app/src/assets/beacon-v1.bin` and `app/src/assets/beacon-v2.bin`. The images contain only the beacon program.

Candado is devnet only and unaudited. It complements Solana’s native recovery plan.
