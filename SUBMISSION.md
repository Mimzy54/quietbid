# QuietBid — submission pack (BNB Privacy Hackathon, Zama track)

Prepared 18 Dec 2026. **Nothing here has been registered, submitted, or
posted.** Diana approves exact words and posts/submits herself (or gives
explicit say-so per step).

- **Deadline:** 15 Jan 2027 23:59 UTC = **16 Jan 2027 00:59 WAT**
- **Workshop:** 22 Dec 2026 11:00–12:00 WAT, online, $0 — https://luma.com/zama-bnb-workshop
  (register only with Diana's say-so)
- **Prize:** 10,000 cUSDT, up to five winners (Zama track): 3,500 / 2,500 /
  2,000 / 1,000 / 1,000, adjustable by submission quality. Extra: previous-season
  Zama submitters who win with a Zama-integrated project under the same GitHub
  account share a separate 10,000 cUSDT bonus pool — Diana's Season 5 GitHub
  account must match the one used here (Mimzy54) to qualify.
- **Contract:** 0xF2FEae255257e2B4E97a10aF6913986F43D7a6C1 (BSC testnet, chain 97)
  https://testnet.bscscan.com/address/0xF2FEae255257e2B4E97a10aF6913986F43D7a6C1
- **Deployment tx:** 0x0b1e6555e8c07ce7f26dc7ee39eee063aae45abcb7b8eb31ef3375908d9bfe99
- **Repo:** https://github.com/Mimzy54/quietbid
- **Demo:** https://mimzy54.github.io/quietbid/

## Checklist

- [x] Contract deployed on BSC testnet, verified onchain (protocolId 10001)
- [x] Public repo + live demo with contract address/explorer links
- [x] README: privacy model, architecture, deployment proof, 10/10 tests
- [ ] Live end-to-end testnet flow with tx hashes (create job → 3 sealed
      bids → close → finalize → reveal winner amount to client+winner).
      Script built 18 Dec: `scripts/live-flow.ts` (@fhevm/sdk 0.14.10 aliased
      as @fhevm/sdk-next for BSC testnet preset; relayer live, typechecks,
      tests still 10/10). Run `--check` first (read-only), then `--execute`
      only on Diana's go-ahead. Est. ~0.0096 tBNB at 1 gwei vs ~0.0098 held;
      script preflight aborts with exact shortfall if gas price is higher.
- [ ] HackQuest registration (steps below) — Diana's say-so first
- [ ] X post (draft below) — Diana approves exact words, posts herself,
      record the post link immediately
- [ ] Video pitch (script below) — real live run, real tx hashes on screen
- [ ] Submit on HackQuest before 16 Jan 00:59 WAT; screenshot confirmation

## HackQuest registration steps (Diana, phone)

1. Open the BNB Privacy Hackathon page on HackQuest:
   https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon
   (confirmed 18 Dec from BNB Chain + Zama official announcements).
2. Sign up / log in with miraclechukwu624@gmail.com (Google sign-in if
   offered). Stop if a card/payment is demanded — entry should be free.
3. Register for the hackathon, choose the **Zama track**, solo participant.
4. Create project "QuietBid" and fill: repo link, demo link, contract
   address + explorer link, description (use README problem/privacy text),
   X post link, video pitch link.
5. Save as draft first; crosscheck every field against this pack; submit
   only on Diana's explicit yes. Screenshot the confirmation.

Eligibility note: Nigeria/solo not expressly confirmed in rules found so
far, no ban found. Confirm on the HackQuest page at registration; if a
country list excludes Nigeria, stop and report before doing more work.

## X thread draft (Diana approves exact words; Zama asks for a thread or
## article, encourages tagging @zama and @BNBCHAIN + #ZamaDeveloperProgram)

Option A:
> Nobody sees your price. The best price still wins. 🔒
>
> QuietBid: sealed freelancer bids with Zama FHE on BNB Chain testnet. Budgets and bids stay encrypted — only the winner is revealed, losing bids stay private forever.
>
> Demo: https://mimzy54.github.io/quietbid/
> Contract: https://testnet.bscscan.com/address/0xF2FEae255257e2B4E97a10aF6913986F43D7a6C1

Expand Option A into a short thread (problem → how FHE sealing works →
live proof links) and add @zama @BNBCHAIN #ZamaDeveloperProgram, which
Zama encourages. Diana approves exact words and posts herself.

## Video pitch script (3 minutes — Zama requirement, Diana's voice, phone screen recording)

Show a real live run — real wallet, real testnet tx hashes on screen.
Never slides or demo-mode as proof.

1. (0:00) Hook: "On freelance sites, everyone sees everyone's price. So
   people undercut by a dollar, and clients overpay. QuietBid fixes that."
2. (0:10) Open demo, show live contract panel + BscScan address.
   "This is live on BNB Smart Chain testnet, built with Zama FHE."
3. (0:20) Create a job with a sealed budget. Show the tx on BscScan —
   title public, budget is ciphertext.
4. (0:40) Three sealed bids from different wallets. Show bid count rising;
   no amounts anywhere onchain.
5. (1:00) Close bidding. Winner is named; winning amount unlocks only for
   client and winner. Show a losing bidder failing to read it.
6. (1:20) Close: "Losing bids stay private forever. Nobody sees your
   price — the best price still wins. That's QuietBid."

Record after the live end-to-end flow works; keep each tx hash visible
long enough to read. Diana approves the final cut before upload. The
beats above are the spine — stretch to ~3 minutes with the loser-cannot-
decrypt moment, escrow release, and a short architecture/mainnet-readiness
close (judging includes UX, documentation, testing, mainnet readiness).

## Live proof completed 21 Dec 2026
Job #2 Paid, winner Ben 350, loser rejected decrypt.
createJob https://testnet.bscscan.com/tx/0x79f087a904554ee637bf856eb44eb71166e9b9b2a1a8c72e2a4dee7b126d3c3c
finalize https://testnet.bscscan.com/tx/0xd2dec69c3c0e79069604b465c118ca4cb7d413fbe3f87938db15e826d3716ec2
releasePayment https://testnet.bscscan.com/tx/0x89f231f62bcbfb236ff187f3015c419a6f3ce545a7054aada41d2e317dabe167
Full txs in live-flow-state.json. Remaining: HackQuest registration (Diana sign-in), 3-min video, X thread approval/post, submit before 16 Jan 00:59 WAT.
