# QuietBid — sealed freelancer bids

**Nobody sees your price. The best price still wins.**

QuietBid is a sealed-bid marketplace for freelance work, built for the
**BNB Privacy Hackathon, Zama track** (confidential onchain finance,
$10,000 in cUSDT across up to five winners, deadline **15 Jan 2027 23:59 UTC**).
It runs on Zama FHE: budgets and bids are encrypted end-to-end, and the
contract picks the winner by computing on ciphertext.

## The problem

On ordinary freelance platforms, prices leak in both directions. Freelancers
see each other's bids and undercut by a dollar. Clients' budgets are visible,
so bids cluster just under the ceiling instead of reflecting real cost.
QuietBid removes both leaks:

1. **Seal the budget** — the client encrypts their maximum budget in their
   wallet. The contract stores ciphertext, not a number.
2. **Bid in secret** — each freelancer's bid is encrypted on their phone.
   The contract compares ciphertexts and tracks the encrypted leader.
3. **Reveal only the winner** — at close, only the winner's identity is
   revealed. The winning amount is unlocked for the client and winner only.
   Every losing bid stays sealed permanently.

A bid wins only if `0 < bid <= encrypted max budget` and it is strictly
lower than every earlier eligible bid (ties keep the earlier bidder).
Over-budget and zero bids fail silently — the transaction succeeds either
way, so observers cannot tell whether a bid was over the hidden cap.

## Privacy model

| Public by design | Encrypted with Zama FHE |
| --- | --- |
| Job title, category, deadline | Client's maximum budget (ACL: contract + client) |
| Wallet addresses, bid timing, bid count | Every freelancer's bid (ACL: contract + that bidder) |
| Winner's address, after closing | Leading price while bidding is open (ACL: contract only) |
| Job state transitions | Winning amount (ACL: client + winner, granted at finalize) |
| | Losing bids — permanently, no reveal path exists |
| | Escrow and credit amounts (ACL: contract + owner) |

Addresses and timing remain public, as with all Zama confidential
applications. QuietBid hides **amounts**, not participation.

## Architecture

```
contracts/QuietBid.sol          Core FHE contract (jobs, sealed bids, escrow)
contracts/IConfidentialToken.sol Production ERC-7984 payment integration point
test/QuietBid.ts                Hardhat tests on the local FHEVM mock
frontend/index.html             Phone-first demo + live read-only contract panel
index.html (repo root)          Same page, served by GitHub Pages
scripts/deploy.ts               BSC testnet deploy script
scripts/live-flow.ts            Relayer-SDK live end-to-end flow (Job #2)
live-flow-state.json            Job #2 transaction record
```

- **Contract**: `QuietBid` inherits `ZamaMultiChainConfig` from
  `@fhevm/solidity@0.14.9`, which selects the coprocessor config by
  `block.chainid` — including **BNB Smart Chain testnet (chain 97)** via
  `ZamaConfig.getBscCoprocessorConfig()`, and the local Hardhat mock (31337)
  used by the tests. No coprocessor addresses are hard-coded here.
  Note: BSC support is in the `next` dist-tag (0.14.9); the `latest` tag
  (0.13.4) has no chain-97 config. This project pins 0.14.9 deliberately.
- **Winner selection**: encrypted comparison (`FHE.lt` / `FHE.select`) over
  an "effective bid" that is `INF` for ineligible bids. The contract tracks
  encrypted `bestBid` and encrypted `winnerIndex`.
- **Reveal**: `closeJob` makes only `winnerIndex` publicly decryptable.
  `finalizeWinner` verifies the relayer's decryption proof with
  `FHE.checkSignatures` (a forged index reverts), names the winner, and
  ACL-grants the winning amount to exactly the client and the winner for
  user decryption. Losing bids are never made decryptable by anyone except
  their own bidder.
- **Escrow (demo)**: mock encrypted-credit ledger inside the contract.
  `fundEscrow` / `releasePayment` move encrypted amounts, capped by escrow,
  with the remainder refunded to the client. **No real token moves.**

## Honest limits

- **Deployed on BSC testnet and live flow completed** (Job #2, 21 Dec 2026,
  see proof below). Registered on HackQuest 21 Dec. X thread with the
  3-minute video pitch posted 22 Dec 2026:
  https://x.com/Mimichristoff/status/2135266254998864000
  Submitted on HackQuest 24 Dec 2026: https://www.hackquest.io/projects/QuietBid
- **Escrow is mock credit**, not cUSDT. Production payment would hold an
  ERC-7984 confidential token and `confidentialTransfer` the winning amount;
  `IConfidentialToken.sol` records that surface. The BSC testnet cUSDT
  wrapper address must come from Zama's official registry/docs at deploy
  time — it is intentionally not guessed here.
- **Frontend demo amounts are simulated** in the browser, clearly labelled.
  The page also reads the live contract (job count, protocol id, public job
  metadata) straight from BSC testnet RPC and can connect a wallet on
  chain 97 (no transaction sent). Real encrypted bidding is wired in the page via `@zama-fhe/sdk`
  `bscTestnet` preset + wallet `submitBid` (tested headless, no tx sent;
  needs an open onchain job + tBNB). Demo cards remain simulated.
- **One bid per freelancer per job**, no bid updates, no dispute flow, no
  delivery/acceptance step before payment release. These are product gaps,
  not privacy gaps.
- Amounts are `euint64` whole units (demo dollars). Production would use
  token base units.

## Setup and tests

Requires Node ≥ 20.

```bash
npm install
npx hardhat compile
npx hardhat test
```

Verified locally on 16 Dec 2026 and re-run 18 Dec 2026: **compile succeeds; 10/10 tests pass** on
the FHEVM mock, covering job creation with client-only budget decryption,
lowest-eligible-bid wins, winning-amount ACL (client + winner only, losers
and strangers rejected), losing bids readable only by their bidder,
over-budget/zero bids silently losing, tie handling, no-winner close,
encrypted escrow release + refund, bidding rules, deadline behaviour, and
forged-finalize rejection.

Frontend demo: open `frontend/index.html` in any browser (no build step), or
serve it with `npx serve frontend`. Screenshots:
`frontend/screenshot-mobile.png`, `frontend/screenshot-desktop.png`.

## Deployment proof (BSC testnet, chain 97)

Deployed 18 Dec 2026 with Diana's approval, funded with free faucet tBNB
sent by Diana herself to a throwaway testnet deployer (her main wallet was
never used for deployment and no seed/private key was shared):

- **Contract:** [`0xF2FEae255257e2B4E97a10aF6913986F43D7a6C1`](https://testnet.bscscan.com/address/0xF2FEae255257e2B4E97a10aF6913986F43D7a6C1)
- **Deployment tx:** [`0x0b1e6555e8c07ce7f26dc7ee39eee063aae45abcb7b8eb31ef3375908d9bfe99`](https://testnet.bscscan.com/tx/0x0b1e6555e8c07ce7f26dc7ee39eee063aae45abcb7b8eb31ef3375908d9bfe99) (block 149198378, status success, no constructor arguments)
- **confidentialProtocolId:** `10001` (read live from the contract)
- **Live demo:** https://mimzy54.github.io/quietbid/ — shows the contract
  address, explorer links, and live read-only chain values
  (`jobCount`, `confidentialProtocolId`, public job metadata via `getJob`).
- Verified after deployment: contract code present onchain (8,145 bytes),
  chain id 97, receipt status success.

## Live end-to-end proof — Job #2 (21 Dec 2026)

Real encrypted flow on BSC testnet via the Zama relayer SDK
(`scripts/live-flow.ts`): sealed budget **500**, sealed bids **420 / 350 /
900** (900 over budget, silently ineligible), winner **Ben at 350**,
winning amount decrypted by client + winner only, losing bidder rejected,
job state **Paid**. Escrow released is **encrypted mock credit — no real
token moved**; production swaps in a confidential token (cUSDT).

| Step | Transaction |
| --- | --- |
| createJob (sealed budget 500) | [`0x79f087a9…3c3c`](https://testnet.bscscan.com/tx/0x79f087a904554ee637bf856eb44eb71166e9b9b2a1a8c72e2a4dee7b126d3c3c) |
| fundEscrow (sealed 500 mock credit) | [`0x065ad654…6a56`](https://testnet.bscscan.com/tx/0x065ad6548dc89634d8d8827be48f57f1ac11ebae5b5cc5e8fd00e59ecb656a56) |
| sealed bid 420 | [`0x6ebf7964…fe95`](https://testnet.bscscan.com/tx/0x6ebf79641b40e79585df43812a535b91a88d732e0427ae4a21a15e29d63dfe95) |
| sealed bid 350 (winner) | [`0x358f8802…5549`](https://testnet.bscscan.com/tx/0x358f8802131029071e4f1ee7d576df4ec3fdeecc8a991bd3d750f608fc45549c) |
| sealed bid 900 (over budget) | [`0x2295a3fb…abd7`](https://testnet.bscscan.com/tx/0x2295a3fb268c95a0888340d2acba4e70494902ba34745ddeac2df57c2842abd7) |
| closeJob | [`0x92332383…2a4fa`](https://testnet.bscscan.com/tx/0x923323838e9b450eba9059b350b3c0ba669cf8d948454f8f998f244d8072a4fa) |
| finalizeWinner | [`0xd2dec69c…ec2`](https://testnet.bscscan.com/tx/0xd2dec69c3c0e79069604b465c118ca4cb7d413fbe3f87938db15e826d3716ec2) |
| releasePayment (mock credit) | [`0x89f231f6…dabe167`](https://testnet.bscscan.com/tx/0x89f231f62bcbfb236ff187f3015c419a6f3ce545a7054aada41d2e317dabe167) |

Full record: `live-flow-state.json`.

## Submission checklist (HackQuest, Zama track)

- [x] HackQuest registration (Diana registered 21 Dec 2026)
- [x] Public codebase link — https://github.com/Mimzy54/quietbid
- [x] App website link — https://mimzy54.github.io/quietbid/ (live contract panel)
- [x] X post introducing QuietBid — thread posted 22 Dec 2026:
  https://x.com/Mimichristoff/status/2135266254998864000
- [x] Video pitch (2:59, live app walkthrough + Job #2 transaction hashes)
  — attached to the X thread above
- [x] Contract address + BscScan testnet explorer link (above)
- [x] Transaction proof: Job #2 table above
- [x] README privacy model (this file) — what is encrypted, what is public
- [x] Submitted on HackQuest 24 Dec 2026 — https://www.hackquest.io/projects/QuietBid

## Tooling reuse disclosure

QuietBid is a new, original application. No Ember Duel (Season 5) code,
product, or assets were reused. Only Zama tooling versions/patterns were
inspected from that project (Hardhat + FHEVM mock test shape); this build
uses newer pinned versions (`@fhevm/solidity@0.14.9`,
`@fhevm/hardhat-plugin@0.13.0-1`) chosen for BSC testnet support.
