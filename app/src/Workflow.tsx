import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { App } from "./App";
import { devnet } from "./chain";

const wallets = [
  new PhantomWalletAdapter(),
  new SolflareWalletAdapter({ network: "devnet" as NonNullable<ConstructorParameters<typeof SolflareWalletAdapter>[0]>["network"] }),
];

export default function Workflow() {
  return <ConnectionProvider endpoint={devnet.rpcEndpoint}>
    <WalletProvider wallets={wallets} localStorageKey="candado:wallet"><App /></WalletProvider>
  </ConnectionProvider>;
}
