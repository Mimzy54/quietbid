import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { QuietBid } from "../types";

const State = { Open: 0, Closed: 1, Finalized: 2, Paid: 3, NoWinner: 4 };

type Signers = {
  deployer: HardhatEthersSigner;
  client: HardhatEthersSigner;
  ada: HardhatEthersSigner;
  ben: HardhatEthersSigner;
  cy: HardhatEthersSigner;
  stranger: HardhatEthersSigner;
};

describe("QuietBid", function () {
  let signers: Signers;
  let qb: QuietBid;
  let qbAddress: string;

  before(async function () {
    const s = await ethers.getSigners();
    signers = { deployer: s[0], client: s[1], ada: s[2], ben: s[3], cy: s[4], stranger: s[5] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("QuietBid tests run on the local FHEVM mock only");
      this.skip();
    }
    const factory = await ethers.getContractFactory("QuietBid");
    qb = (await factory.deploy()) as unknown as QuietBid;
    qbAddress = await qb.getAddress();
  });

  async function enc64(user: HardhatEthersSigner, value: bigint) {
    const input = fhevm.createEncryptedInput(qbAddress, user.address);
    input.add64(value);
    const encrypted = await input.encrypt();
    return { handle: encrypted.handles[0], proof: encrypted.inputProof };
  }

  async function createJob(budget: bigint, seconds = 3600): Promise<bigint> {
    const deadline = (await time.latest()) + seconds;
    const { handle, proof } = await enc64(signers.client, budget);
    const tx = await qb
      .connect(signers.client)
      .createJob("Logo design for a bakery", "Design", deadline, handle, proof);
    await tx.wait();
    return qb.jobCount();
  }

  async function bid(jobId: bigint, bidder: HardhatEthersSigner, amount: bigint) {
    const { handle, proof } = await enc64(bidder, amount);
    await (await qb.connect(bidder).submitBid(jobId, handle, proof)).wait();
  }

  async function closeAndFinalize(jobId: bigint) {
    await (await qb.connect(signers.client).closeJob(jobId)).wait();
    const handle = await qb.winnerIndexHandle(jobId);
    const res = await fhevm.publicDecrypt([handle]);
    const clearIndex = BigInt(res.clearValues[handle] as bigint);
    await (await qb.finalizeWinner(jobId, clearIndex, res.decryptionProof)).wait();
    return clearIndex;
  }

  async function decrypt64(handle: string, user: HardhatEthersSigner): Promise<bigint> {
    return fhevm.userDecryptEuint(FhevmType.euint64, handle, qbAddress, user);
  }

  it("creates a job with public metadata and an encrypted budget only the client can read", async function () {
    const jobId = await createJob(500n);
    const job = await qb.getJob(jobId);
    expect(job.client).to.eq(signers.client.address);
    expect(job.title).to.eq("Logo design for a bakery");
    expect(job.category).to.eq("Design");
    expect(job.state).to.eq(State.Open);
    expect(job.bidCount).to.eq(0n);

    const budgetHandle = await qb.maxBudgetHandle(jobId);
    expect(await decrypt64(budgetHandle, signers.client)).to.eq(500n);
    await expect(decrypt64(budgetHandle, signers.ada)).to.be.rejected;
    await expect(decrypt64(budgetHandle, signers.stranger)).to.be.rejected;
  });

  it("lowest eligible bid wins; winning amount revealed only to client and winner", async function () {
    const jobId = await createJob(500n);
    await bid(jobId, signers.ada, 420n);
    await bid(jobId, signers.ben, 350n);
    await bid(jobId, signers.cy, 480n);

    // Before closing, nobody outside the contract can read the best bid.
    const bestHandle = await qb.bestBidHandle(jobId);
    await expect(decrypt64(bestHandle, signers.client)).to.be.rejected;
    await expect(decrypt64(bestHandle, signers.ben)).to.be.rejected;

    const clearIndex = await closeAndFinalize(jobId);
    expect(clearIndex).to.eq(1n); // Ben, the second bidder
    const job = await qb.getJob(jobId);
    expect(job.state).to.eq(State.Finalized);
    expect(job.winner).to.eq(signers.ben.address);

    const finalBest = await qb.bestBidHandle(jobId);
    expect(await decrypt64(finalBest, signers.client)).to.eq(350n);
    expect(await decrypt64(finalBest, signers.ben)).to.eq(350n);
    // Losers and strangers still cannot read the winning amount.
    await expect(decrypt64(finalBest, signers.ada)).to.be.rejected;
    await expect(decrypt64(finalBest, signers.cy)).to.be.rejected;
    await expect(decrypt64(finalBest, signers.stranger)).to.be.rejected;
  });

  it("losing bids stay encrypted; each bidder can read only their own bid", async function () {
    const jobId = await createJob(500n);
    await bid(jobId, signers.ada, 420n);
    await bid(jobId, signers.ben, 350n);
    await closeAndFinalize(jobId);

    const adaBid = await qb.myBidHandle(jobId, signers.ada.address);
    expect(await decrypt64(adaBid, signers.ada)).to.eq(420n);
    await expect(decrypt64(adaBid, signers.client)).to.be.rejected;
    await expect(decrypt64(adaBid, signers.ben)).to.be.rejected;
    await expect(decrypt64(adaBid, signers.stranger)).to.be.rejected;
  });

  it("over-budget and zero bids silently lose; budget cap is enforced under encryption", async function () {
    const jobId = await createJob(300n);
    await bid(jobId, signers.ada, 250n); // eligible
    await bid(jobId, signers.ben, 900n); // over the hidden cap
    await bid(jobId, signers.cy, 0n); // zero is not a real bid

    const clearIndex = await closeAndFinalize(jobId);
    expect(clearIndex).to.eq(0n);
    const job = await qb.getJob(jobId);
    expect(job.winner).to.eq(signers.ada.address);
    expect(await decrypt64(await qb.bestBidHandle(jobId), signers.client)).to.eq(250n);
  });

  it("a cheaper bid that arrives later replaces the leader; ties keep the earlier bidder", async function () {
    const jobId = await createJob(500n);
    await bid(jobId, signers.ada, 400n);
    await bid(jobId, signers.ben, 400n); // tie: Ada stays ahead
    await bid(jobId, signers.cy, 399n); // strictly lower: Cy takes the lead

    const clearIndex = await closeAndFinalize(jobId);
    expect(clearIndex).to.eq(2n);
    expect((await qb.getJob(jobId)).winner).to.eq(signers.cy.address);
  });

  it("no eligible bid closes as NoWinner and reveals no amount", async function () {
    const jobId = await createJob(100n);
    await bid(jobId, signers.ada, 150n); // over budget
    await bid(jobId, signers.ben, 0n);

    await (await qb.connect(signers.client).closeJob(jobId)).wait();
    const handle = await qb.winnerIndexHandle(jobId);
    const res = await fhevm.publicDecrypt([handle]);
    const clearIndex = BigInt(res.clearValues[handle] as bigint);
    expect(clearIndex).to.eq(2n ** 64n - 1n); // sentinel
    await (await qb.finalizeWinner(jobId, clearIndex, res.decryptionProof)).wait();

    const job = await qb.getJob(jobId);
    expect(job.state).to.eq(State.NoWinner);
    expect(job.winner).to.eq(ethers.ZeroAddress);
    await expect(decrypt64(await qb.bestBidHandle(jobId), signers.client)).to.be.rejected;
  });

  it("escrow release credits winner the bid and refunds the client, all encrypted", async function () {
    const jobId = await createJob(500n);
    const fund = await enc64(signers.client, 500n);
    await (await qb.connect(signers.client).fundEscrow(jobId, fund.handle, fund.proof)).wait();
    expect(await decrypt64(await qb.escrowHandle(jobId), signers.client)).to.eq(500n);
    await expect(decrypt64(await qb.escrowHandle(jobId), signers.ada)).to.be.rejected;

    await bid(jobId, signers.ada, 420n);
    await bid(jobId, signers.ben, 350n);
    await closeAndFinalize(jobId);
    await (await qb.releasePayment(jobId)).wait();

    expect((await qb.getJob(jobId)).state).to.eq(State.Paid);
    expect(await decrypt64(await qb.creditHandle(signers.ben.address), signers.ben)).to.eq(350n);
    expect(await decrypt64(await qb.creditHandle(signers.client.address), signers.client)).to.eq(150n);
    await expect(decrypt64(await qb.creditHandle(signers.ben.address), signers.ada)).to.be.rejected;
    await expect(qb.releasePayment(jobId)).to.be.revertedWithCustomError(qb, "AlreadyPaid");
  });

  it("enforces bidding rules: no client bids, no duplicates, no bids after close/deadline", async function () {
    const jobId = await createJob(500n, 600);
    const clientBid = await enc64(signers.client, 100n);
    await expect(
      qb.connect(signers.client).submitBid(jobId, clientBid.handle, clientBid.proof),
    ).to.be.revertedWithCustomError(qb, "ClientCannotBid");

    await bid(jobId, signers.ada, 400n);
    const dup = await enc64(signers.ada, 300n);
    await expect(qb.connect(signers.ada).submitBid(jobId, dup.handle, dup.proof)).to.be.revertedWithCustomError(
      qb,
      "AlreadyBid",
    );

    // A stranger cannot close early; the client can.
    await expect(qb.connect(signers.stranger).closeJob(jobId)).to.be.revertedWithCustomError(qb, "NotClient");
    await (await qb.connect(signers.client).closeJob(jobId)).wait();
    const late = await enc64(signers.ben, 200n);
    await expect(qb.connect(signers.ben).submitBid(jobId, late.handle, late.proof)).to.be.revertedWithCustomError(
      qb,
      "JobNotOpen",
    );
    await expect(qb.connect(signers.client).closeJob(jobId)).to.be.revertedWithCustomError(qb, "JobNotOpen");
  });

  it("anyone may close after the deadline; bids after the deadline revert", async function () {
    const jobId = await createJob(500n, 120);
    await bid(jobId, signers.ada, 400n);
    await time.increase(180);

    const late = await enc64(signers.ben, 200n);
    await expect(qb.connect(signers.ben).submitBid(jobId, late.handle, late.proof)).to.be.revertedWithCustomError(
      qb,
      "DeadlinePassed",
    );

    await (await qb.connect(signers.stranger).closeJob(jobId)).wait();
    expect((await qb.getJob(jobId)).state).to.eq(State.Closed);
  });

  it("rejects invalid jobs and forged winner finalization", async function () {
    const past = (await time.latest()) - 10;
    const enc = await enc64(signers.client, 500n);
    await expect(
      qb.connect(signers.client).createJob("", "Design", past + 7200, enc.handle, enc.proof),
    ).to.be.revertedWithCustomError(qb, "EmptyTitle");
    const enc2 = await enc64(signers.client, 500n);
    await expect(
      qb.connect(signers.client).createJob("Job", "Design", past, enc2.handle, enc2.proof),
    ).to.be.revertedWithCustomError(qb, "DeadlineInPast");
    await expect(qb.getJob(999n)).to.be.revertedWithCustomError(qb, "JobNotFound");

    const jobId = await createJob(500n);
    await bid(jobId, signers.ada, 400n);
    await bid(jobId, signers.ben, 350n);
    // Cannot finalize before closing.
    await expect(qb.finalizeWinner(jobId, 1n, "0x")).to.be.revertedWithCustomError(qb, "JobNotClosed");

    await (await qb.connect(signers.client).closeJob(jobId)).wait();
    const handle = await qb.winnerIndexHandle(jobId);
    const res = await fhevm.publicDecrypt([handle]);
    // Forged index with the real proof must revert in checkSignatures.
    await expect(qb.finalizeWinner(jobId, 0n, res.decryptionProof)).to.be.reverted;
    // Real index + proof succeeds exactly once.
    await (await qb.finalizeWinner(jobId, 1n, res.decryptionProof)).wait();
    await expect(qb.finalizeWinner(jobId, 1n, res.decryptionProof)).to.be.revertedWithCustomError(
      qb,
      "AlreadyFinalized",
    );
  });
});
