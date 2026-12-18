# QuietBid — submission pack (BNB Privacy Hackathon, Zama track)

Prepared 18 Dec 2026. **Nothing here has been registered, submitted, or
posted.** Diana approves exact words and posts/submits herself (or gives
explicit say-so per step).

- **Deadline:** 15 Jan 2027 23:59 UTC = **16 Jan 2027 00:59 WAT**
- **Workshop:** 22 Dec 2026 11:00 WAT — https://luma.com/zama-bnb-workshop
  (register only with Diana's say-so)
- **Prize:** $10,000 in cUSDT, up to five winners (Zama track)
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
      Needs Zama relayer SDK encrypted inputs; do before video pitch so the
      demo shows real live numbers, not slides.
- [ ] HackQuest registration (steps below) — Diana's say-so first
- [ ] X post (draft below) — Diana approves exact words, posts herself,
      record the post link immediately
- [ ] Video pitch (script below) — real live run, real tx hashes on screen
- [ ] Submit on HackQuest before 16 Jan 00:59 WAT; screenshot confirmation

## HackQuest registration steps (Diana, phone)

1. Open the BNB Privacy Hackathon page on HackQuest (link to confirm live
   at registration time — do not guess the URL).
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

## X post draft (Diana approves exact words; keep short for unverified account)

Option A:
> Nobody sees your price. The best price still wins. 🔒
>
> QuietBid: sealed freelancer bids with Zama FHE on BNB Chain testnet. Budgets and bids stay encrypted — only the winner is revealed, losing bids stay private forever.
>
> Demo: https://mimzy54.github.io/quietbid/
> Contract: https://testnet.bscscan.com/address/0xF2FEae255257e2B4E97a10aF6913986F43D7a6C1

Check length and required tags/handles against the official hackathon
announcement before posting; add only tags the rules require.

## Video pitch script (~90 seconds, Diana's voice, phone screen recording)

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
long enough to read. Diana approves the final cut before upload.
