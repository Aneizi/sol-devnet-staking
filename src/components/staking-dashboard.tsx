"use client";

import {
  useConnection,
  useWallet,
} from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { useCallback, useEffect, useMemo, useState } from "react";

import { StatusBanner, type Status } from "@/components/status-banner";
import { formatSol, shortAddress } from "@/lib/format";
import {
  buildCreateAndDelegateTx,
  buildDeactivateTx,
  buildWithdrawTx,
  explorerAccount,
  fetchStakeAccounts,
  fetchVoteAccounts,
  requestAirdrop,
  type StakeAccountSummary,
  type ValidatorInfo,
} from "@/lib/staking";

const VALIDATOR_LIST_LIMIT = 25;

export function StakingDashboard() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, connected } = useWallet();

  const [balance, setBalance] = useState<number | null>(null);
  const [validators, setValidators] = useState<ValidatorInfo[] | null>(null);
  const [stakeAccounts, setStakeAccounts] = useState<StakeAccountSummary[] | null>(
    null,
  );
  const [selectedVoter, setSelectedVoter] = useState<string>("");
  const [stakeAmount, setStakeAmount] = useState<string>("0.1");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [refreshKey, setRefreshKey] = useState(0);

  const triggerRefresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // Balance + stake-account refresh.
  useEffect(() => {
    if (!publicKey) {
      setBalance(null);
      setStakeAccounts(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [lamports, accounts] = await Promise.all([
          connection.getBalance(publicKey, "confirmed"),
          fetchStakeAccounts({ connection, owner: publicKey }),
        ]);
        if (cancelled) return;
        setBalance(lamports);
        setStakeAccounts(accounts);
      } catch (err) {
        console.error("Failed to load wallet state", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connection, publicKey, refreshKey]);

  // Validator list (load once per session).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await fetchVoteAccounts(connection);
        if (cancelled) return;
        setValidators(list);
        if (!selectedVoter && list[0]) setSelectedVoter(list[0].votePubkey);
      } catch (err) {
        console.error("Failed to fetch validators", err);
      }
    })();
    return () => {
      cancelled = true;
    };
    // intentionally only on connection change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection]);

  const validatorOptions = useMemo(
    () => validators?.slice(0, VALIDATOR_LIST_LIMIT) ?? [],
    [validators],
  );

  const onAirdrop = async () => {
    if (!publicKey) return;
    setBusy(true);
    setStatus({ kind: "pending", message: "Requesting 1 SOL airdrop…" });
    try {
      const sig = await requestAirdrop({ connection, owner: publicKey, sol: 1 });
      setStatus({
        kind: "success",
        message: "Airdrop received: 1 SOL",
        signature: sig,
      });
      triggerRefresh();
    } catch (err) {
      setStatus({
        kind: "error",
        message: `Airdrop failed: ${describe(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const onStake = async () => {
    if (!publicKey || !selectedVoter) return;
    const amount = Number(stakeAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setStatus({ kind: "error", message: "Enter a valid stake amount." });
      return;
    }
    setBusy(true);
    setStatus({
      kind: "pending",
      message: `Creating stake account for ${amount} SOL…`,
    });
    try {
      const { tx, stakeAccount } = await buildCreateAndDelegateTx({
        connection,
        payer: publicKey,
        voter: new PublicKey(selectedVoter),
        lamports: Math.round(amount * LAMPORTS_PER_SOL),
      });
      const sig = await sendTransaction(tx, connection, {
        signers: [stakeAccount],
      });
      await connection.confirmTransaction(sig, "confirmed");
      setStatus({
        kind: "success",
        message: `Staked ${amount} SOL to ${shortAddress(selectedVoter)}.`,
        signature: sig,
      });
      triggerRefresh();
    } catch (err) {
      setStatus({ kind: "error", message: `Stake failed: ${describe(err)}` });
    } finally {
      setBusy(false);
    }
  };

  const onDeactivate = async (stakePubkey: string) => {
    if (!publicKey) return;
    setBusy(true);
    setStatus({ kind: "pending", message: "Deactivating stake…" });
    try {
      const tx = await buildDeactivateTx({
        connection,
        payer: publicKey,
        stakePubkey: new PublicKey(stakePubkey),
      });
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      setStatus({
        kind: "success",
        message: "Stake deactivation submitted. Funds unlock next epoch.",
        signature: sig,
      });
      triggerRefresh();
    } catch (err) {
      setStatus({
        kind: "error",
        message: `Deactivate failed: ${describe(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const onWithdraw = async (account: StakeAccountSummary) => {
    if (!publicKey) return;
    setBusy(true);
    setStatus({ kind: "pending", message: "Withdrawing stake…" });
    try {
      const tx = await buildWithdrawTx({
        connection,
        payer: publicKey,
        stakePubkey: new PublicKey(account.pubkey),
        lamports: account.lamports,
      });
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      setStatus({
        kind: "success",
        message: `Withdrew ${formatSol(account.lamports)} to your wallet.`,
        signature: sig,
      });
      triggerRefresh();
    } catch (err) {
      setStatus({
        kind: "error",
        message: `Withdraw failed: ${describe(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  if (!connected) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-10 text-center">
        <h2 className="text-lg font-semibold">Connect a wallet to begin</h2>
        <p className="mt-2 text-sm text-zinc-400">
          Connect Phantom, Solflare, or any Solana wallet set to{" "}
          <span className="font-mono">devnet</span> to stake SOL.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <StatusBanner status={status} />

      {/* Wallet card */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Wallet
            </p>
            <p className="mt-1 font-mono text-sm">
              {publicKey ? shortAddress(publicKey.toBase58(), 6, 6) : "—"}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Balance
            </p>
            <p className="mt-1 text-2xl font-semibold tracking-tight">
              {balance === null ? "…" : formatSol(balance)}
            </p>
          </div>
          <button
            type="button"
            onClick={onAirdrop}
            disabled={busy}
            className="rounded-xl border border-zinc-700 px-4 py-2 text-sm font-medium hover:border-zinc-500 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Airdrop 1 SOL
          </button>
        </div>
      </section>

      {/* Stake card */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-6">
        <h2 className="text-lg font-semibold">Stake SOL</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Create a new stake account and delegate it to a devnet validator.
          Activation takes one epoch.
        </p>

        <div className="mt-5 grid gap-4 md:grid-cols-[1fr_auto]">
          <label className="grid gap-1.5">
            <span className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              Validator (vote account)
            </span>
            <select
              value={selectedVoter}
              onChange={(e) => setSelectedVoter(e.target.value)}
              disabled={busy || validatorOptions.length === 0}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 font-mono text-sm focus:border-zinc-500 focus:outline-none"
            >
              {validatorOptions.length === 0 ? (
                <option>Loading validators…</option>
              ) : (
                validatorOptions.map((v) => (
                  <option key={v.votePubkey} value={v.votePubkey}>
                    {shortAddress(v.votePubkey, 6, 6)} · stake{" "}
                    {formatSol(v.activatedStake, 0)} · {v.commission}% fee
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="grid gap-1.5">
            <span className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              Amount (SOL)
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={stakeAmount}
              onChange={(e) => setStakeAmount(e.target.value)}
              disabled={busy}
              className="w-40 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-right font-mono text-sm focus:border-zinc-500 focus:outline-none"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={onStake}
          disabled={busy || !selectedVoter}
          className="mt-5 w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "Working…" : "Stake to Validator"}
        </button>
      </section>

      {/* Stake accounts */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Your stake accounts</h2>
          <button
            type="button"
            onClick={triggerRefresh}
            className="text-xs text-zinc-400 hover:text-zinc-200"
          >
            Refresh
          </button>
        </div>

        {stakeAccounts === null ? (
          <p className="mt-4 text-sm text-zinc-500">Loading…</p>
        ) : stakeAccounts.length === 0 ? (
          <p className="mt-4 text-sm text-zinc-500">
            No stake accounts yet. Stake some SOL above to get started.
          </p>
        ) : (
          <ul className="mt-4 grid gap-3">
            {stakeAccounts.map((acc) => (
              <StakeAccountRow
                key={acc.pubkey}
                account={acc}
                busy={busy}
                onDeactivate={() => onDeactivate(acc.pubkey)}
                onWithdraw={() => onWithdraw(acc)}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function StakeAccountRow({
  account,
  busy,
  onDeactivate,
  onWithdraw,
}: {
  account: StakeAccountSummary;
  busy: boolean;
  onDeactivate: () => void;
  onWithdraw: () => void;
}) {
  const stateColor: Record<StakeAccountSummary["state"], string> = {
    activating: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    active: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    deactivating: "bg-orange-500/15 text-orange-300 border-orange-500/30",
    inactive: "bg-zinc-700/40 text-zinc-300 border-zinc-600",
  };

  return (
    <li className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <a
            href={explorerAccount(account.pubkey)}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-sm hover:underline"
          >
            {shortAddress(account.pubkey, 6, 6)}
          </a>
          {account.voter ? (
            <p className="mt-1 text-xs text-zinc-500">
              → validator{" "}
              <a
                href={explorerAccount(account.voter)}
                target="_blank"
                rel="noreferrer"
                className="font-mono hover:underline"
              >
                {shortAddress(account.voter, 6, 6)}
              </a>
            </p>
          ) : (
            <p className="mt-1 text-xs text-zinc-500">undelegated</p>
          )}
        </div>
        <div className="text-right">
          <p className="font-semibold">{formatSol(account.lamports)}</p>
          <span
            className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-xs ${stateColor[account.state]}`}
          >
            {account.state}
          </span>
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onDeactivate}
          disabled={
            busy ||
            account.state === "deactivating" ||
            account.state === "inactive"
          }
          className="flex-1 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium hover:border-zinc-500 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Deactivate
        </button>
        <button
          type="button"
          onClick={onWithdraw}
          disabled={busy || account.state !== "inactive"}
          className="flex-1 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium hover:border-zinc-500 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Withdraw
        </button>
      </div>
    </li>
  );
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return "unknown error";
}
