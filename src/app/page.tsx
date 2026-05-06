import { StakingDashboard } from "@/components/staking-dashboard";
import { WalletButton } from "@/components/wallet-button";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-zinc-900/80 bg-zinc-950/60 backdrop-blur">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-6 py-4">
          <div>
            <p className="text-sm font-semibold tracking-tight">
              Sol Devnet Staking
            </p>
            <p className="text-xs text-zinc-500">cluster: devnet</p>
          </div>
          <WalletButton />
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight">
            Stake SOL on devnet
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Connect a wallet, request a free airdrop, and delegate SOL to a
            devnet validator. Stakes activate at the next epoch boundary.
          </p>
        </div>

        <StakingDashboard />
      </main>

      <footer className="border-t border-zinc-900/80 py-6 text-center text-xs text-zinc-600">
        Built with @solana/web3.js · public devnet RPC
      </footer>
    </div>
  );
}
