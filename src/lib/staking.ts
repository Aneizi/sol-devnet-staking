import {
  Authorized,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  StakeProgram,
  SystemProgram,
  Transaction,
  type ParsedAccountData,
  type VoteAccountInfo,
} from "@solana/web3.js";

export type StakeAccountState =
  | "activating"
  | "active"
  | "deactivating"
  | "inactive";

export type StakeAccountSummary = {
  pubkey: string;
  lamports: number;
  delegatedLamports: number;
  voter: string | null;
  activationEpoch: string | null;
  deactivationEpoch: string | null;
  state: StakeAccountState;
};

export type ValidatorInfo = {
  votePubkey: string;
  nodePubkey: string;
  activatedStake: number;
  commission: number;
  lastVote: number;
};

const STAKE_ACCOUNT_SIZE = StakeProgram.space;

/**
 * Build (but do not send) a transaction that creates a new stake account
 * funded with `lamports` and delegates it to `voterPubkey`. Returns the
 * transaction plus the freshly generated stake-account keypair, which must
 * also sign before the wallet broadcasts.
 */
export async function buildCreateAndDelegateTx(params: {
  connection: Connection;
  payer: PublicKey;
  voter: PublicKey;
  lamports: number;
}): Promise<{ tx: Transaction; stakeAccount: Keypair }> {
  const { connection, payer, voter, lamports } = params;
  const stakeAccount = Keypair.generate();
  const rentExempt = await connection.getMinimumBalanceForRentExemption(
    STAKE_ACCOUNT_SIZE,
  );
  const totalLamports = lamports + rentExempt;

  const create = StakeProgram.createAccount({
    fromPubkey: payer,
    stakePubkey: stakeAccount.publicKey,
    authorized: new Authorized(payer, payer),
    lamports: totalLamports,
  });

  const delegate = StakeProgram.delegate({
    stakePubkey: stakeAccount.publicKey,
    authorizedPubkey: payer,
    votePubkey: voter,
  });

  const tx = new Transaction().add(create, delegate);
  tx.feePayer = payer;
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.lastValidBlockHeight = lastValidBlockHeight;
  return { tx, stakeAccount };
}

export async function buildDeactivateTx(params: {
  connection: Connection;
  payer: PublicKey;
  stakePubkey: PublicKey;
}): Promise<Transaction> {
  const { connection, payer, stakePubkey } = params;
  const tx = StakeProgram.deactivate({
    stakePubkey,
    authorizedPubkey: payer,
  });
  tx.feePayer = payer;
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.lastValidBlockHeight = lastValidBlockHeight;
  return tx;
}

export async function buildWithdrawTx(params: {
  connection: Connection;
  payer: PublicKey;
  stakePubkey: PublicKey;
  lamports: number;
}): Promise<Transaction> {
  const { connection, payer, stakePubkey, lamports } = params;
  const tx = StakeProgram.withdraw({
    stakePubkey,
    authorizedPubkey: payer,
    toPubkey: payer,
    lamports,
  });
  tx.feePayer = payer;
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.lastValidBlockHeight = lastValidBlockHeight;
  return tx;
}

export async function fetchVoteAccounts(
  connection: Connection,
): Promise<ValidatorInfo[]> {
  const accounts = await connection.getVoteAccounts("confirmed");
  const map = (v: VoteAccountInfo): ValidatorInfo => ({
    votePubkey: v.votePubkey,
    nodePubkey: v.nodePubkey,
    activatedStake: v.activatedStake,
    commission: v.commission,
    lastVote: v.lastVote,
  });
  // Combine current + delinquent so users can still see the full set.
  return [...accounts.current.map(map), ...accounts.delinquent.map(map)].sort(
    (a, b) => b.activatedStake - a.activatedStake,
  );
}

export async function fetchStakeAccounts(params: {
  connection: Connection;
  owner: PublicKey;
}): Promise<StakeAccountSummary[]> {
  const { connection, owner } = params;
  // Stake accounts where the owner is the staker authority.
  // Layout: 12 bytes meta header + 32 bytes staker authority (offset 12).
  const response = await connection.getParsedProgramAccounts(StakeProgram.programId, {
    filters: [
      { dataSize: STAKE_ACCOUNT_SIZE },
      { memcmp: { offset: 12, bytes: owner.toBase58() } },
    ],
  });

  const epochInfo = await connection.getEpochInfo();
  const currentEpoch = BigInt(epochInfo.epoch);

  const summaries: StakeAccountSummary[] = response.map((entry) => {
    const data = entry.account.data as ParsedAccountData;
    const parsed = data.parsed as {
      type: string;
      info: {
        stake?: {
          delegation?: {
            voter: string;
            stake: string;
            activationEpoch: string;
            deactivationEpoch: string;
          };
        };
      };
    };
    const delegation = parsed.info?.stake?.delegation;
    const lamports = entry.account.lamports;

    if (!delegation) {
      return {
        pubkey: entry.pubkey.toBase58(),
        lamports,
        delegatedLamports: 0,
        voter: null,
        activationEpoch: null,
        deactivationEpoch: null,
        state: "inactive",
      };
    }

    const activation = BigInt(delegation.activationEpoch);
    const deactivation = BigInt(delegation.deactivationEpoch);
    const MAX_EPOCH = BigInt("18446744073709551615"); // u64::MAX -> "not deactivated"

    let state: StakeAccountState;
    if (deactivation !== MAX_EPOCH && currentEpoch >= deactivation) {
      state = "inactive";
    } else if (deactivation !== MAX_EPOCH) {
      state = "deactivating";
    } else if (currentEpoch <= activation) {
      state = "activating";
    } else {
      state = "active";
    }

    return {
      pubkey: entry.pubkey.toBase58(),
      lamports,
      delegatedLamports: Number(delegation.stake),
      voter: delegation.voter,
      activationEpoch: delegation.activationEpoch,
      deactivationEpoch:
        deactivation === MAX_EPOCH ? null : delegation.deactivationEpoch,
      state,
    };
  });

  return summaries.sort((a, b) => b.lamports - a.lamports);
}

export async function requestAirdrop(params: {
  connection: Connection;
  owner: PublicKey;
  sol: number;
}): Promise<string> {
  const { connection, owner, sol } = params;
  const sig = await connection.requestAirdrop(owner, sol * LAMPORTS_PER_SOL);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  await connection.confirmTransaction(
    { signature: sig, blockhash, lastValidBlockHeight },
    "confirmed",
  );
  return sig;
}

export function explorerTx(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

export function explorerAccount(address: string): string {
  return `https://explorer.solana.com/address/${address}?cluster=devnet`;
}

export { LAMPORTS_PER_SOL };
