"use client";
import { Buffer } from "buffer";
if (typeof window !== "undefined") (window as any).Buffer ??= Buffer;

import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import { RPC_URL } from "@/lib/config";

// Phantom, Solflare & co register through the Wallet Standard; on Android the
// Solana Mobile Wallet Adapter is added automatically by WalletProvider.
export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider wallets={[]} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
