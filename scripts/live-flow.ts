/**
 * QuietBid live end-to-end flow on BSC testnet (chain 97).
 *
 *   create job (sealed budget 500) -> fund escrow (500) -> 3 sealed bids
 *   (420 / 350 / 900-over-budget) -> close -> public-decrypt winner index
 *   -> finalize -> client + winner user-decrypt the winning amount (350),
 *   a loser tries and is rejected -> release payment.
 *
 * SAFETY: default mode is --check (read-only preflight + one offchain
 * relayer encryption probe; NO transaction is sent). Sending the flow
 * requires the explicit --execute flag AND Diana's go-ahead.
 *
 * Wallets: the existing throwaway testnet deployer doubles as the client
 * (saves funding a separate client wallet). The 3 bidders are throwaway
 * wallets derived deterministically from the deployer key, so an
 * interrupted run can be resumed/recovered; keys are never printed or
 * written to disk. Testnet only — never reuse this pattern with a key
 * that holds real funds.
 *
 * SDK note: the installed @fhevm/sdk 0.13.9 (Hardhat plugin peer) has no
 * BSC chain definition. This script uses the aliased devDependency
 * "@fhevm/sdk-next" = @fhevm/sdk@0.14.10 (the `next` dist-tag), whose
 * official `bscTestnet` preset matches the deployed contract's
 * ZamaMultiChainConfig (ACL 0x9Adac8..., KMSVerifier 0x1F7CAD...).
 * The alias keeps the Hardhat mock tests on 0.13.9 (10/10 passing).
 * Because BSC is not Ethereum, the SDK also needs a Sepolia client
 * (`keyVerification`) to verify the FHE public key/CRS against
 * Sepolia's KMSGeneration contract; that is a read-only RPC use.
 *
 * Usage:
 *   npx ts-node scripts/live-flow.ts --check      (default, no txs)
 *   DEPLOYER_PRIVATE_KEY=... npx ts-node scripts/live-flow.ts --execute
 *   ... --execute --bidders 2        (cheapest variant: drops the
 *                                     over-budget third bid)
 *   ... --execute --no-payment       (skips fundEscrow + releasePayment)
 *
 * Env: BSC_TESTNET_RPC_URL, SEPOLIA_RPC_URL, DEPLOYER_PRIVATE_KEY
 *      (execute only; supply via secure entry / environment, never commit)
 */
import { ethers } from "ethers";
import { writeFileSync } from "fs";
import { join } from "path";
import {
  createFhevmClient,
  initFhevmRuntime,
  setFhevmRuntimeConfig,
} from "@fhevm/sdk-next/ethers";
import { bscTestnet, sepolia } from "@fhevm/sdk-next/chains";

const CONTRACT = "0xF2FEae255257e2B4E97a10aF6913986F43D7a6C1";
const DEPLOYER = "0x06488A25aC1CC7567236b664c5abc8F980096174";
const BSC_RPC = process.env.BSC_TESTNET_RPC_URL || "https://bsc-testnet-dataseed.bnbchain.org";
const SEPOLIA_RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const EXPLORER = "https://testnet.bscscan.com";

// Minimal ABI (selectors verified against artifacts/contracts/QuietBid.sol).
const ABI = [
  "function jobCount() view returns (uint256)",
  "function confidentialProtocolId() view returns (uint256)",
  "function createJob(string,string,uint64,bytes32,bytes) returns (uint256)",
  "function fundEscrow(uint256,bytes32,bytes)",
  "function submitBid(uint256,bytes32,bytes)",
  "function closeJob(uint256)",
  "function finalizeWinner(uint256,uint64,bytes)",
  "function releasePayment(uint256)",
  "function getJob(uint256) view returns (address,string,string,uint64,uint8,uint256,address)",
  "function winnerIndexHandle(uint256) view returns (bytes32)",
  "function bestBidHandle(uint256) view returns (bytes32)",
  "event JobCreated(uint256 indexed jobId, address indexed client, string title, string category, uint64 deadline)",
];

// Gas units measured on the local FHEVM mock (18 Dec 2026). Real-chain
// FHE calls may differ, so funding/preflight apply a safety factor and
// the script aborts before sending anything if the balance is short.
const GAS = {
  createJob: 867_001n,
  fundEscrow: 505_738n,
  submitBid: 1_320_000n, // max of the three measured bids, rounded up
  closeJob: 87_899n,
  finalizeWinner: 359_034n,
  releasePayment: 730_806n,
  fundingTransfer: 21_000n,
};
// Bidder wallets are funded at 1.6x their estimated bid cost (buffer for
// real-chain gas variance; leftover dust stays recoverable because the
// bidder keys are deterministic). Client-side gas gets a 1.25x buffer.
const BIDDER_FUND_NUM = 8n;
const BIDDER_FUND_DEN = 5n;

const BIDS = [
  { name: "Ada", amount: 420n },
  { name: "Ben", amount: 350n }, // expected winner
  { name: "Cy (over the sealed 500 budget)", amount: 900n },
];
const BUDGET = 500n;

const args = process.argv.slice(2);
const EXECUTE = args.includes("--execute");
const BIDDER_COUNT = args.includes("--bidders")
  ? Number(args[args.indexOf("--bidders") + 1])
  : 3;
const WITH_PAYMENT = !args.includes("--no-payment");
if (![2, 3].includes(BIDDER_COUNT)) throw new Error("--bidders must be 2 or 3");

const fmt = (wei: bigint) => `${ethers.formatEther(wei)} tBNB`;

function estimateGasUnits(): { client: bigint; perBidder: bigint; total: bigint } {
  const client =
    GAS.createJob +
    (WITH_PAYMENT ? GAS.fundEscrow + GAS.releasePayment : 0n) +
    GAS.closeJob +
    GAS.finalizeWinner +
    GAS.fundingTransfer * BigInt(BIDDER_COUNT);
  const perBidder = GAS.submitBid;
  const total = client + perBidder * BigInt(BIDDER_COUNT);
  return { client, perBidder, total };
}

async function makeFhevmClient(provider: ethers.JsonRpcProvider) {
  setFhevmRuntimeConfig({}); // shared testnet relayer: no API key
  await initFhevmRuntime();
  const sepoliaProvider = new ethers.JsonRpcProvider(SEPOLIA_RPC, 11155111, {
    staticNetwork: true,
  });
  const client = createFhevmClient({
    provider,
    chain: bscTestnet,
    options: { keyVerification: { chain: sepolia, client: sepoliaProvider } },
  });
  await client.ready;
  return client;
}

type FhevmClient = Awaited<ReturnType<typeof makeFhevmClient>>;

async function encrypt64(client: FhevmClient, userAddress: string, value: bigint) {
  const enc = await client.encryptValue({
    value: { type: "uint64", value },
    contractAddress: CONTRACT,
    userAddress,
  });
  return { handle: enc.encryptedValue as string, proof: enc.inputProof as string };
}

async function userDecrypt64(
  client: FhevmClient,
  wallet: ethers.Wallet,
  handle: string,
): Promise<bigint> {
  const transportKeyPair = await client.generateTransportKeyPair();
  const signedPermit = await client.signDecryptionPermit({
    contractAddresses: [CONTRACT],
    startTimestamp: Math.floor(Date.now() / 1000),
    durationSeconds: 86400,
    signerAddress: wallet.address,
    signer: wallet,
    transportKeyPair,
  });
  const clear = await client.decryptValue({
    encryptedValue: handle,
    contractAddress: CONTRACT,
    transportKeyPair,
    signedPermit,
  });
  return BigInt(clear.value as bigint);
}

async function withRetry<T>(label: string, fn: () => Promise<T>, tries = 12): Promise<T> {
  let last: unknown;
  for (let i = 1; i <= tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      console.log(`  ${label}: attempt ${i}/${tries} not ready yet, waiting 10s...`);
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }
  throw last;
}

async function preflight(provider: ethers.JsonRpcProvider) {
  const net = await provider.getNetwork();
  if (net.chainId !== 97n) throw new Error(`Wrong chain ${net.chainId}, expected 97`);
  const code = await provider.getCode(CONTRACT);
  if (code === "0x") throw new Error("No contract code at " + CONTRACT);
  const qb = new ethers.Contract(CONTRACT, ABI, provider);
  const [jobCount, protocolId, balance, fee] = await Promise.all([
    qb.jobCount() as Promise<bigint>,
    qb.confidentialProtocolId() as Promise<bigint>,
    provider.getBalance(DEPLOYER),
    provider.getFeeData(),
  ]);
  const gasPrice = fee.gasPrice ?? 1_000_000_000n;
  const est = estimateGasUnits();
  const required =
    ((est.client * 5n) / 4n + (est.perBidder * BigInt(BIDDER_COUNT) * BIDDER_FUND_NUM) / BIDDER_FUND_DEN) *
    gasPrice;
  console.log(`Chain 97 OK, block ${await provider.getBlockNumber()}`);
  console.log(`Contract ${CONTRACT} (${(code.length - 2) / 2} bytes)`);
  console.log(`jobCount=${jobCount} confidentialProtocolId=${protocolId}`);
  console.log(`Deployer/client ${DEPLOYER} balance ${fmt(balance)}`);
  console.log(`Gas price ${ethers.formatUnits(gasPrice, "gwei")} gwei`);
  console.log(
    `Flow: ${BIDDER_COUNT} bidders, payment=${WITH_PAYMENT}; est. ${est.total} gas units` +
      ` (mock-measured), deployer outlay incl. buffers: ${fmt(required)}`,
  );
  if (balance < required) {
    console.log(
      `SHORTFALL: need ${fmt(required - balance)} more tBNB ` +
        `(cheapest variant: --bidders 2 --no-payment).`,
    );
  } else {
    console.log(`Balance covers the flow with ${fmt(balance - required)} to spare.`);
  }
  return { qb, jobCount, balance, gasPrice, required, est };
}

async function main() {
  console.log(EXECUTE ? "=== EXECUTE mode: transactions WILL be sent ===" : "=== CHECK mode: no transactions ===");
  const provider = new ethers.JsonRpcProvider(BSC_RPC, 97, { staticNetwork: true });
  let pre: Awaited<ReturnType<typeof preflight>> | undefined;
  try {
    pre = await preflight(provider);
  } catch (e) {
    if (EXECUTE) throw e;
    console.log(`RPC preflight FAILED (${(e as Error).message.slice(0, 160)})`);
    console.log("Try another BSC_TESTNET_RPC_URL. Continuing with SDK/relayer checks...");
  }

  console.log("Initialising Zama SDK (bscTestnet preset, relayer " +
    `${bscTestnet.fhevm.relayerUrl})...`);
  const fhevm = await makeFhevmClient(provider);
  const probe = await encrypt64(fhevm, ethers.Wallet.createRandom().address, BUDGET);
  console.log(
    `Relayer encryption probe OK: handle ${probe.handle.slice(0, 18)}..., ` +
      `input proof ${(probe.proof.length - 2) / 2} bytes (offchain only, nothing sent onchain)`,
  );
  if (!pre) throw new Error("RPC preflight failed; fix BSC_TESTNET_RPC_URL before --execute");

  if (!EXECUTE) {
    console.log("CHECK complete. To run the live flow (Diana's go-ahead first):");
    console.log("  DEPLOYER_PRIVATE_KEY=<secure entry> npx ts-node scripts/live-flow.ts --execute");
    return;
  }

  const key = process.env.DEPLOYER_PRIVATE_KEY;
  if (!key) throw new Error("DEPLOYER_PRIVATE_KEY not set (supply via secure entry / env)");
  const client = new ethers.Wallet(key, provider);
  if (client.address !== DEPLOYER) {
    throw new Error(`Key derives ${client.address}, expected deployer ${DEPLOYER}. Refusing.`);
  }
  if (pre.balance < pre.required) {
    throw new Error(`Insufficient balance: short ${fmt(pre.required - pre.balance)}. Nothing sent.`);
  }

  const bidders = BIDS.slice(0, BIDDER_COUNT).map((b, i) => ({
    ...b,
    wallet: new ethers.Wallet(
      ethers.keccak256(ethers.concat([key, ethers.toUtf8Bytes(`quietbid-bidder-${i}`)])),
      provider,
    ),
  }));
  const qb = new ethers.Contract(CONTRACT, ABI, client);
  const state: Record<string, unknown> = {
    contract: CONTRACT,
    client: client.address,
    bidders: bidders.map((b) => ({ name: b.name, address: b.wallet.address, bid: b.amount.toString() })),
    budget: BUDGET.toString(),
    txs: {} as Record<string, string>,
  };
  const record = (label: string, hash: string) => {
    (state.txs as Record<string, string>)[label] = hash;
    console.log(`${label}: ${EXPLORER}/tx/${hash}`);
    writeFileSync(join(__dirname, "..", "live-flow-state.json"), JSON.stringify(state, null, 2));
  };
  const send = async (label: string, txp: Promise<ethers.TransactionResponse>) => {
    const tx = await txp;
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error(`${label} failed: ${tx.hash}`);
    record(label, tx.hash);
    console.log(`  gasUsed=${receipt.gasUsed}`);
    return receipt;
  };

  // Fund bidders (1.6x their estimated bid cost; leftover dust is
  // recoverable later via the deterministic bidder keys).
  const perBidderFund = (GAS.submitBid * pre.gasPrice * BIDDER_FUND_NUM) / BIDDER_FUND_DEN;
  for (const b of bidders) {
    const bal = await provider.getBalance(b.wallet.address);
    if (bal < perBidderFund) {
      await send(`fund ${b.name}`, client.sendTransaction({ to: b.wallet.address, value: perBidderFund - bal }));
    } else {
      console.log(`${b.name} already funded (${fmt(bal)}), skipping`);
    }
  }

  const deadline = Math.floor(Date.now() / 1000) + 3600;
  const budget = await encrypt64(fhevm, client.address, BUDGET);
  const createReceipt = await send(
    "createJob (sealed budget 500)",
    qb.createJob("Logo design for a bakery", "Design", deadline, budget.handle, budget.proof),
  );
  const jobId = (await qb.jobCount()) as bigint;
  state.jobId = jobId.toString();
  console.log(`Job #${jobId} created (block ${createReceipt.blockNumber})`);

  if (WITH_PAYMENT) {
    const escrow = await encrypt64(fhevm, client.address, BUDGET);
    await send("fundEscrow (sealed 500)", qb.fundEscrow(jobId, escrow.handle, escrow.proof));
  }

  for (const b of bidders) {
    const enc = await encrypt64(fhevm, b.wallet.address, b.amount);
    await send(
      `sealed bid ${b.name}`,
      (qb.connect(b.wallet) as ethers.Contract).submitBid(jobId, enc.handle, enc.proof),
    );
  }

  await send("closeJob", qb.closeJob(jobId));

  const winnerHandle = (await qb.winnerIndexHandle(jobId)) as string;
  const pub = await withRetry("public-decrypt winner index", () =>
    fhevm.decryptPublicValuesWithSignatures({ encryptedValues: [winnerHandle] }),
  );
  const clearIndex = BigInt(pub.clearValues[0].value as bigint);
  console.log(`Winner index publicly decrypted: ${clearIndex} (${bidders[Number(clearIndex)].name})`);
  await send(
    "finalizeWinner",
    qb.finalizeWinner(jobId, clearIndex, pub.checkSignaturesArgs.decryptionProof),
  );

  const job = await qb.getJob(jobId);
  const winner = bidders[Number(clearIndex)];
  console.log(`Onchain winner: ${job[6]} (expected ${winner.wallet.address})`);
  if (job[6] !== winner.wallet.address) throw new Error("Winner mismatch!");

  const bestHandle = (await qb.bestBidHandle(jobId)) as string;
  const asClient = await withRetry("client user-decrypt", () => userDecrypt64(fhevm, client, bestHandle));
  const asWinner = await withRetry("winner user-decrypt", () => userDecrypt64(fhevm, winner.wallet, bestHandle));
  console.log(`Winning amount: client reads ${asClient}, winner reads ${asWinner} (expected 350)`);
  const loser = bidders.find((b) => b !== winner)!;
  try {
    const leaked = await userDecrypt64(fhevm, loser.wallet, bestHandle);
    throw new Error(`PRIVACY FAILURE: loser ${loser.name} read winning amount ${leaked}`);
  } catch (e) {
    if ((e as Error).message.startsWith("PRIVACY FAILURE")) throw e;
    console.log(`Loser ${loser.name} correctly REJECTED reading the winning amount.`);
  }

  if (WITH_PAYMENT) await send("releasePayment", qb.releasePayment(jobId));
  const finalJob = await qb.getJob(jobId);
  console.log(`Final job state: ${finalJob[4]} (3=Paid, 2=Finalized), bidCount=${finalJob[5]}`);
  state.result = {
    winner: winner.name,
    winnerAddress: winner.wallet.address,
    winningAmount: asClient.toString(),
    finalState: Number(finalJob[4]),
  };
  writeFileSync(join(__dirname, "..", "live-flow-state.json"), JSON.stringify(state, null, 2));
  console.log("LIVE FLOW COMPLETE. Proof saved to live-flow-state.json");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("FAILED:", e instanceof Error ? e.message : e);
    process.exit(1);
  });
