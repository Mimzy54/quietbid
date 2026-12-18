// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title QuietBid — sealed freelancer bids on Zama FHE.
/// @notice A client posts a job with a public title/category/deadline and an
///         ENCRYPTED maximum budget. Freelancers submit ENCRYPTED bids. The
///         contract compares bids under encryption, tracks the encrypted best
///         bid and encrypted winner index, and never reveals losing bids or
///         the budget. After closing, only the winner INDEX is made publicly
///         decryptable (so the winner can be named); the winning AMOUNT is
///         ACL-granted only to the client and the winner for user decryption.
/// @dev Network config: inherits ZamaMultiChainConfig from
///      fhevm-solidity 0.14.9, which routes by block.chainid and includes
///      BNB Smart Chain testnet (chain 97) via ZamaConfig.getBscCoprocessorConfig()
///      as well as the local Hardhat mock (31337). No coprocessor addresses
///      are hard-coded in this file.
///      Escrow here is MOCK encrypted credit for the testnet demo. It is not a
///      real token and holds no value. Production would swap the credit
///      ledger for an ERC-7984 confidential token (e.g. cUSDT) — see
///      IConfidentialToken.sol and README "Honest limits".
contract QuietBid is ZamaMultiChainConfig {
    enum JobState {
        Open,
        Closed, // bidding ended; winner index publicly decryptable
        Finalized, // winner named on-chain; winning amount ACL-granted
        Paid, // escrow released (mock credits)
        NoWinner // closed with no eligible bid
    }

    struct Job {
        address client;
        string title;
        string category;
        uint64 deadline;
        JobState state;
        address[] bidders; // bidder addresses are public; amounts are not
        address winner; // zero until Finalized
        euint64 maxBudget; // encrypted; ACL: this contract + client
        euint64 bestBid; // encrypted; ACL: this contract, then client+winner
        euint64 bestEffective; // encrypted comparison value (INF if ineligible)
        euint64 winnerIndex; // encrypted until close, then publicly decryptable
        euint64 escrow; // encrypted mock credit; ACL: this contract + client
    }

    /// @dev Sentinel for "no eligible bid yet". Real bids are capped far below.
    uint64 internal constant INF = type(uint64).max;

    uint256 public jobCount;
    mapping(uint256 => Job) private _jobs;
    mapping(uint256 => mapping(address => bool)) public hasBid;
    mapping(uint256 => mapping(address => euint64)) private _myBid;
    /// @dev Mock encrypted credit balances (demo only, no real value).
    mapping(address => euint64) private _credit;

    event JobCreated(uint256 indexed jobId, address indexed client, string title, string category, uint64 deadline);
    event BidSubmitted(uint256 indexed jobId, address indexed bidder, uint256 bidNumber);
    event EscrowFunded(uint256 indexed jobId, address indexed client);
    event JobClosed(uint256 indexed jobId, uint256 bidCount);
    event WinnerFinalized(uint256 indexed jobId, address indexed winner);
    event JobNoWinner(uint256 indexed jobId);
    event PaymentReleased(uint256 indexed jobId, address indexed winner);

    error JobNotFound();
    error NotClient();
    error JobNotOpen();
    error JobNotClosed();
    error DeadlinePassed();
    error DeadlineInPast();
    error EmptyTitle();
    error ClientCannotBid();
    error AlreadyBid();
    error AlreadyFinalized();
    error NotFinalized();
    error AlreadyPaid();

    // ------------------------------------------------------------------ jobs

    /// @notice Create a job. Title/category/deadline are public by design;
    ///         the maximum budget arrives encrypted and stays encrypted.
    function createJob(
        string calldata title,
        string calldata category,
        uint64 deadline,
        externalEuint64 encMaxBudget,
        bytes calldata inputProof
    ) external returns (uint256 jobId) {
        if (bytes(title).length == 0) revert EmptyTitle();
        if (deadline <= block.timestamp) revert DeadlineInPast();

        jobId = ++jobCount;
        Job storage job = _jobs[jobId];
        job.client = msg.sender;
        job.title = title;
        job.category = category;
        job.deadline = deadline;
        job.state = JobState.Open;

        job.maxBudget = FHE.fromExternal(encMaxBudget, inputProof);
        FHE.allowThis(job.maxBudget);
        FHE.allow(job.maxBudget, msg.sender); // client can user-decrypt own cap

        job.bestBid = FHE.asEuint64(INF);
        FHE.allowThis(job.bestBid);
        job.bestEffective = FHE.asEuint64(INF);
        FHE.allowThis(job.bestEffective);
        job.winnerIndex = FHE.asEuint64(INF);
        FHE.allowThis(job.winnerIndex);
        job.escrow = FHE.asEuint64(0);
        FHE.allowThis(job.escrow);
        FHE.allow(job.escrow, msg.sender);

        emit JobCreated(jobId, msg.sender, title, category, deadline);
    }

    /// @notice Submit a sealed bid. The amount is encrypted by the bidder's
    ///         wallet/SDK; the contract only ever computes on ciphertext.
    ///         A bid wins only if 0 < bid <= encrypted max budget and it is
    ///         strictly lower than every earlier eligible bid (ties keep the
    ///         earlier bidder). Ineligible bids are silently non-winning:
    ///         the transaction succeeds either way, so observers cannot tell
    ///         whether a bid was over budget.
    function submitBid(uint256 jobId, externalEuint64 encBid, bytes calldata inputProof) external {
        Job storage job = _job(jobId);
        if (job.state != JobState.Open) revert JobNotOpen();
        if (block.timestamp >= job.deadline) revert DeadlinePassed();
        if (msg.sender == job.client) revert ClientCannotBid();
        if (hasBid[jobId][msg.sender]) revert AlreadyBid();

        euint64 bid = FHE.fromExternal(encBid, inputProof);
        FHE.allowThis(bid);
        FHE.allow(bid, msg.sender); // bidder can user-decrypt their own bid
        _myBid[jobId][msg.sender] = bid;
        hasBid[jobId][msg.sender] = true;

        uint256 index = job.bidders.length;
        job.bidders.push(msg.sender);

        // Eligibility under encryption: positive and within the hidden cap.
        ebool positive = FHE.gt(bid, FHE.asEuint64(0));
        ebool withinBudget = FHE.le(bid, job.maxBudget);
        ebool eligible = FHE.and(positive, withinBudget);
        euint64 effective = FHE.select(eligible, bid, FHE.asEuint64(INF));

        ebool isBetter = FHE.lt(effective, job.bestEffective);
        job.bestEffective = FHE.select(isBetter, effective, job.bestEffective);
        FHE.allowThis(job.bestEffective);
        job.bestBid = FHE.select(isBetter, bid, job.bestBid);
        FHE.allowThis(job.bestBid);
        job.winnerIndex = FHE.select(isBetter, FHE.asEuint64(uint64(index)), job.winnerIndex);
        FHE.allowThis(job.winnerIndex);

        emit BidSubmitted(jobId, msg.sender, index + 1);
    }

    /// @notice Fund mock escrow credit for a job (client only). Demo ledger:
    ///         amounts are encrypted, but no real token moves.
    function fundEscrow(uint256 jobId, externalEuint64 encAmount, bytes calldata inputProof) external {
        Job storage job = _job(jobId);
        if (msg.sender != job.client) revert NotClient();
        if (job.state == JobState.Paid || job.state == JobState.NoWinner) revert AlreadyPaid();

        euint64 amount = FHE.fromExternal(encAmount, inputProof);
        job.escrow = FHE.add(job.escrow, amount);
        FHE.allowThis(job.escrow);
        FHE.allow(job.escrow, job.client);
        emit EscrowFunded(jobId, msg.sender);
    }

    // ------------------------------------------------------------ close/reveal

    /// @notice Close bidding. The client may close early; anyone may close
    ///         after the deadline. Closing makes ONLY the winner index
    ///         publicly decryptable — never any bid amount or the budget.
    function closeJob(uint256 jobId) external {
        Job storage job = _job(jobId);
        if (job.state != JobState.Open) revert JobNotOpen();
        if (msg.sender != job.client && block.timestamp < job.deadline) revert NotClient();

        job.state = JobState.Closed;
        FHE.makePubliclyDecryptable(job.winnerIndex);
        emit JobClosed(jobId, job.bidders.length);
    }

    /// @notice Name the winner from the publicly decrypted winner index.
    ///         `clearWinnerIndex`/`decryptionProof` come from the relayer
    ///         public-decrypt flow; FHE.checkSignatures verifies them against
    ///         the stored handle, so a forged index reverts. On success the
    ///         winning amount is ACL-granted to client + winner only.
    function finalizeWinner(uint256 jobId, uint64 clearWinnerIndex, bytes calldata decryptionProof) external {
        Job storage job = _job(jobId);
        if (job.state == JobState.Finalized || job.state == JobState.Paid) revert AlreadyFinalized();
        if (job.state != JobState.Closed) revert JobNotClosed();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint64.unwrap(job.winnerIndex);
        bytes memory cleartexts = abi.encode(clearWinnerIndex);
        FHE.checkSignatures(handles, cleartexts, decryptionProof);

        if (clearWinnerIndex >= job.bidders.length) {
            // Sentinel (INF) or out of range: no eligible bid existed.
            job.state = JobState.NoWinner;
            emit JobNoWinner(jobId);
            return;
        }

        job.winner = job.bidders[clearWinnerIndex];
        job.state = JobState.Finalized;
        // Reveal the winning amount to exactly two people.
        FHE.allow(job.bestBid, job.client);
        FHE.allow(job.bestBid, job.winner);
        emit WinnerFinalized(jobId, job.winner);
    }

    /// @notice Release mock escrow: winner is credited the winning amount
    ///         (capped by escrow), client is credited any remainder. All
    ///         amounts stay encrypted; each party can user-decrypt only
    ///         their own resulting credit balance.
    function releasePayment(uint256 jobId) external {
        Job storage job = _job(jobId);
        if (job.state == JobState.Paid) revert AlreadyPaid();
        if (job.state != JobState.Finalized) revert NotFinalized();

        ebool escrowCovers = FHE.ge(job.escrow, job.bestBid);
        euint64 pay = FHE.select(escrowCovers, job.bestBid, job.escrow);
        euint64 refund = FHE.sub(job.escrow, pay);

        _credit[job.winner] = FHE.add(_creditOrZero(job.winner), pay);
        FHE.allowThis(_credit[job.winner]);
        FHE.allow(_credit[job.winner], job.winner);

        _credit[job.client] = FHE.add(_creditOrZero(job.client), refund);
        FHE.allowThis(_credit[job.client]);
        FHE.allow(_credit[job.client], job.client);

        job.escrow = FHE.asEuint64(0);
        FHE.allowThis(job.escrow);
        FHE.allow(job.escrow, job.client);
        job.state = JobState.Paid;
        emit PaymentReleased(jobId, job.winner);
    }

    // ------------------------------------------------------------------ views

    function getJob(
        uint256 jobId
    )
        external
        view
        returns (
            address client,
            string memory title,
            string memory category,
            uint64 deadline,
            JobState state,
            uint256 bidCount,
            address winner
        )
    {
        Job storage job = _job(jobId);
        return (job.client, job.title, job.category, job.deadline, job.state, job.bidders.length, job.winner);
    }

    function getBidders(uint256 jobId) external view returns (address[] memory) {
        return _job(jobId).bidders;
    }

    /// @notice Encrypted handles (bytes32). A handle alone reveals nothing;
    ///         decryption is enforced by the ACL / public-decrypt flags.
    function maxBudgetHandle(uint256 jobId) external view returns (bytes32) {
        return euint64.unwrap(_job(jobId).maxBudget);
    }

    function bestBidHandle(uint256 jobId) external view returns (bytes32) {
        return euint64.unwrap(_job(jobId).bestBid);
    }

    function winnerIndexHandle(uint256 jobId) external view returns (bytes32) {
        return euint64.unwrap(_job(jobId).winnerIndex);
    }

    function escrowHandle(uint256 jobId) external view returns (bytes32) {
        return euint64.unwrap(_job(jobId).escrow);
    }

    function myBidHandle(uint256 jobId, address bidder) external view returns (bytes32) {
        return euint64.unwrap(_myBid[jobId][bidder]);
    }

    function creditHandle(address account) external view returns (bytes32) {
        return euint64.unwrap(_credit[account]);
    }

    // --------------------------------------------------------------- internal

    function _job(uint256 jobId) internal view returns (Job storage job) {
        job = _jobs[jobId];
        if (job.client == address(0)) revert JobNotFound();
    }

    function _creditOrZero(address account) internal returns (euint64) {
        euint64 current = _credit[account];
        if (!FHE.isInitialized(current)) {
            current = FHE.asEuint64(0);
            FHE.allowThis(current);
        }
        return current;
    }
}
