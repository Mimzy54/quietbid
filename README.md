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
frontend/index.html             Phone-first interactive demo (static, no build)
scripts/deploy.ts               BSC testnet deploy script (prepared, not run)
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

- **Not deployed.** Nothing in this build was deployed, registered, posted,
  or paid for. BSC testnet deployment still needs Diana's approval, a
  testnet wallet she controls, and faucet tBNB (see PLAN.md).
- **Escrow is mock credit**, not cUSDT. Production payment would hold an
  ERC-7984 confidential token and `confidentialTransfer` the winning amount;
  `IConfidentialToken.sol` records that surface. The BSC testnet cUSDT
  wrapper address must come from Zama's official registry/docs at deploy
  time — it is intentionally not guessed here.
- **Frontend is a labelled demo.** Amounts are simulated in the browser;
  wallet connection and relayer-SDK encryption (`@zama-fhe/sdk` `bscTestnet`
  preset) are the next wiring step, after deployment.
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

Verified locally on 16 Dec 2026: **compile succeeds; 10/10 tests pass** on
the FHEVM mock, covering job creation with client-only budget decryption,
lowest-eligible-bid wins, winning-amount ACL (client + winner only, losers
and strangers rejected), losing bids readable only by their bidder,
over-budget/zero bids silently losing, tie handling, no-winner close,
encrypted escrow release + refund, bidding rules, deadline behaviour, and
forged-finalize rejection.

Frontend demo: open `frontend/index.html` in any browser (no build step), or
serve it with `npx serve frontend`. Screenshots:
`frontend/screenshot-mobile.png`, `frontend/screenshot-desktop.png`.

## BSC testnet deployment (still needed)

1. Diana approves deployment and chooses the wallet (fresh testnet wallet;
   key via secure entry only, never in chat or in this repo).
2. Fund it with testnet tBNB from a BNB Chain faucet.
3. `DEPLOYER_PRIVATE_KEY=… npx hardhat run scripts/deploy.ts --network bscTestnet`
   (script refuses any network other than chain 97).
4. Record contract address + BscScan testnet link; run a live end-to-end
   flow (create job → 3 sealed bids → close → public-decrypt winner index →
   finalize → user-decrypt winning amount) and save transaction hashes.
5. Wire the frontend to the deployed contract with the Zama SDK
   `bscTestnet` preset and host it as the app website.

## Submission checklist (HackQuest, Zama track)

- [ ] HackQuest registration (Diana's approval; solo entry to confirm)
- [ ] Public codebase link (this repo, published with Diana's approval)
- [ ] App website link (frontend wired to BSC testnet contract)
- [ ] X post introducing QuietBid (Diana approves exact words, posts herself)
- [ ] Video pitch showing the live testnet flow with real transaction hashes
- [ ] Contract address + BscScan testnet explorer link
- [ ] Transaction proof: job creation, sealed bids, close, finalize, payment
- [ ] README privacy model (this file) — what is encrypted, what is public
- [ ] Submit before **15 Jan 2027 23:59 UTC** (16 Jan 00:59 WAT)

## Tooling reuse disclosure

QuietBid is a new, original application. No Ember Duel (Season 5) code,
product, or assets were reused. Only Zama tooling versions/patterns were
inspected from that project (Hardhat + FHEVM mock test shape); this build
uses newer pinned versions (`@fhevm/solidity@0.14.9`,
`@fhevm/hardhat-plugin@0.13.0-1`) chosen for BSC testnet support.

## Deploy (BSC Testnet)

Open the deploy page in the Trust Wallet browser and sign it yourself:
https://mimzy54.github.io/quietbid/deploy.html

Testnet only, free tBNB gas, no constructor arguments. Never enter a seed
phrase or private key anywhere — the page never asks for them.

Demo: https://mimzy54.github.io/quietbid/
