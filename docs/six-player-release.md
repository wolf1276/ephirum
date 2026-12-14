# Ephirum 6×6 Sepolia release

The original checkout remains at `ef67d2a`; its 24×24 Offline Practice engine/maps and the original 8×8 deployment are preserved. Work is isolated in `codex/six-player-sepolia`.

Hosted production: https://ephirum.vercel.app

The main Vercel project now builds from the repository root with both `app` and `zama` dependencies and Node 22. A fresh remote production build completed successfully (`dpl_3w8N73Grx7kXG3vSsBfxeBqpuGvd`), rather than relying only on a local prebuilt upload. The separate six-player hostname remains a validation deployment.

## Deployment and review

| Contract | Sepolia address | Verified source |
|---|---|---|
| EphirumArena | `0x168339078Cb3A31196C732Db6252218836749f78` | [exact creation/runtime match](https://repo.sourcify.dev/contracts/full_match/11155111/0x168339078Cb3A31196C732Db6252218836749f78/) |
| EphirumTestToken | `0x211F010f2bC0A747b6387778366eC2Aa95984428` | [exact creation/runtime match](https://repo.sourcify.dev/contracts/full_match/11155111/0x211F010f2bC0A747b6387778366eC2Aa95984428/) |

Contract source commit: `a05089b99c6c87f5502204a1927f1dfe16d4a9f1`. Runtime identity checks confirm chain 11155111, both receipts/addresses/runtime hashes, `BOARD_SIZE() == 6`, and the immutable token binding. The owner separately reviewed this pair and approved public activation after live checks. Activation followed the first real six-seat round, not just local tests. This is owner source review and runtime/source correspondence, not a claim of an independent security audit.

## Completed live demo

- Arena **1**, invite code **`E6-1-01`**.
- Six distinct fresh owner-approved player addresses joined and confirmed funding before lobby expiry.
- All six submitted encrypted actions in round 1; movement, damage and the verified outcome advanced the arena to the next round.
- Two authorized snapshots were decrypted independently. Hidden rivals have no coordinates in the renderer input. A cross-player decrypt request was rejected; separate onchain ACL reads showed owner allowed, other player denied, and arena allowed.
- The match ended in a verified draw after **5 rounds**. Round 4 used deadline-default Wait actions after a relayer interruption; it is not described as six explicit round-4 submissions.
- Terminal replay: **5 rounds and 22 proof batches verified** against the configured onchain verifier and 6×6 rule checker. [Replay JSON](../zama/deployments/replay-six.json).

| Step | Receipt |
|---|---|
| deploy-EphirumTestToken | [Sepolia receipt](https://sepolia.etherscan.io/tx/0x9390d9febadb21d560d0f87113973c8be92d6d1a1c90a8b51e3f536abcf79efd) |
| deploy-EphirumArena | [Sepolia receipt](https://sepolia.etherscan.io/tx/0xe070e5ce3e104113de15ec96e6cd403681500f20ca4da16be6f7b6c11a336384) |
| create-live-lobby | [Sepolia receipt](https://sepolia.etherscan.io/tx/0x9d15e4f4efb5a7676ab21b6ed4ef55303f2ad7f38bc060595115a1500f170ae6) |
| start-live-match | [Sepolia receipt](https://sepolia.etherscan.io/tx/0xd162c17192816e2bd26ee704775a9142c3499aa6bdda737afec205d5ad0e7a06) |
| round-1-submit-0 | [Sepolia receipt](https://sepolia.etherscan.io/tx/0x8e6f464afe1e5f55c2a4907d71a384f7d91d8e3add79e75a33a362fc83c5b0e8) |
| round-1-submit-1 | [Sepolia receipt](https://sepolia.etherscan.io/tx/0xd6551e9a2f5265a62d81dde21c996d86fdd92569e2d5845e8af6f670abf63d7d) |
| round-1-submit-2 | [Sepolia receipt](https://sepolia.etherscan.io/tx/0xc32e07b9931dd5cd9f23afda1203d168fdd70f8b442d215c8e4cf82784fb43de) |
| round-1-submit-3 | [Sepolia receipt](https://sepolia.etherscan.io/tx/0xb56470ba7920d7efb764e228f76fcc5c38ccd82ea24c8073af296b767fb1ecb7) |
| round-1-submit-4 | [Sepolia receipt](https://sepolia.etherscan.io/tx/0x12ba94731de4ea5dd94046bfdd28c14f94c3d57b264c5d8bd18e7f9813594746) |
| round-1-submit-5 | [Sepolia receipt](https://sepolia.etherscan.io/tx/0xe8bbb9409f8b7db9536dbe39b6dc4a8323af5638bc9086687c8c769f1272c6ad) |
| round-1-finalize | [Sepolia receipt](https://sepolia.etherscan.io/tx/0x6afa747b31e9aa4035b506cf41fea4f20fc734ac4cf79bc92fc6dbd466eefa54) |
| round-5-finalize | [Sepolia receipt](https://sepolia.etherscan.io/tx/0x2fdd8a0654e9181c3acefc5601611f77aa9eb411452c4263391960d3f9346ed0) |

The complete nonce/hash/receipt journal is [sepolia-six.json](../zama/deployments/sepolia-six.json). One concurrent damage transaction has a confirmed reverted receipt. Its original gas limit excluded the final seat’s outcome calculation; after a read-only estimate established the higher requirement, only that known-reverted stage was explicitly retried. Browser and CLI damage dispatch now reserve 8 million gas. No unknown-inclusion transaction was blindly resent.

## Play flow and checks

- Play vs Bots starts the preserved 24×24 game immediately without wallet requests or a mandatory form/trial. Move/attack/wait coaching appears inside the match.
- Play with Code uses one Create Room / code + Join panel. Created IDs come only from the unique arena-bound confirmed receipt; codes cannot select deployment, RPC, or credentials. Selection preserves the skin. Lobby metadata determines the connected player’s seat and required wallet action.
- The online scene uses 36 traversable tiles, a full-screen voxel canvas and a bottom HUD. Only authorized masked snapshots reach the renderer.
- Automatic start is idempotent onchain. The first connected funded player coordinates later stages; another player can continue through the wallet action button. Uncertain transactions remain blocked pending receipt reconciliation.
- Stale snapshots refresh without resending transactions. Temporary decryption/ACL propagation failures have bounded read-only retries. Background RPC reads no longer discard copy-button clicks.

### Exact local commands

```sh
npm --prefix zama test                 # 89 local FHEVM tests
npm --prefix zama run typecheck        # contract/tooling TypeScript
npm --prefix app test                  # 69 unit tests
npm --prefix app run test:browser      # 60 passing in the last full run
cd app && node --test test/browser/room-flow.test.mjs  # 11 passing, including 2 added HUD layout checks
```

Browser coverage includes desktop and 390px mobile, both Play choices, bot results, code parsing/copy/invite prefill, invalid/full/expired rooms, wallet errors, identity changes, uncertain creation, stale decrypts and responsive copying during a pending background read. Contract tests include all movement edges/corners at 0–5, spawn regions, combat, visibility/ACLs, encrypted submissions, funding/expiry/recovery and replay proofs/rules. Local mocks are not the live-match evidence above.

### Hosted execution

`app/scripts/check-hosted-six.mjs` ran against the hosted URL at 1280px and 390px. Both reached bot results with a full-viewport canvas, no horizontal overflow, invite prefill and inline invalid-code feedback.

`app/scripts/check-create-room-six.mjs` created arena **2** through the real hosted wallet flow. Both clipboard operations and a separate friend page’s prefill passed at 390px; see [browser-six-creation.json](../zama/deployments/browser-six-creation.json). The browser signer bridge keeps keys in the local Node process, checks Sepolia and the exact allowed action, and journals the signed transaction hash before broadcast. This is not a browser extension test.

Arena **2**, code **E6-2-02**, is also finished: eight real rounds, sole survivor seat 5, and a verified **60 test-token** prize transfer. Its terminal replay verified **8 rounds and 34 proof batches**. [Winner replay JSON](../zama/deployments/replay-six-arena-2.json). The controlled acceptance inputs let the other seats converge and wait while seat 5 attacks; these are real encrypted moves and the unchanged simultaneous-turn rules. [Transaction journal and encrypted-balance payout evidence](../zama/deployments/sepolia-six-browser.json).

- [Round 8 terminal receipt](https://sepolia.etherscan.io/tx/0x770ada1589803bb30b1a374e2b7693e12be48f76952f7a8daaf318bbd6c90177)
- [Winner prize receipt](https://sepolia.etherscan.io/tx/0xf32419e7efbeca63962954a3651070da07347642b923f3961814f544d7bdd355)
- Winner: `0xACDD6f4D9Bc382a9b46685180699bC2b870A4F1E`; authorized token balance rose from 180,000,000 to 240,000,000 base units; onchain `prizeClaimed` is true.

## Limits and reproduction

- Public RPC and the Zama relayer remain dependencies. Source matching and proof/rule checks do not establish an independent security audit or an independent RPC audit.
- No private keys, typed-data credentials or transport keys are committed. The seven fresh signer keys remain in the owner’s private local file store outside Git (0700 directory / 0600 file). No old deployer/seat key was reused, no mainnet transaction was sent, and the approved test budget is 0.05 ETH total.
- No X post or hackathon form was published/submitted.
- Graphify is local AST navigation/state maintenance, not gameplay verification. Documentation prose is not semantically indexed by the code-only graph.

### Real hosted private-view acceptance

Two separate browser contexts on the hosted build connected approved test seats 4 and 5 to arena 2. Both returned a valid Sepolia decryption signature and rendered a real 36-tile authorized canvas in round 4 on the main production site: 1280px desktop and 390px mobile. The bridge returned real public-RPC data and signed only the arena-scoped `UserDecryptRequestVerification`; it rejected transaction dispatch. Both contexts recorded zero writes. This is real relayer/onchain/view rendering evidence, not a mocked chain state, but it does not test a wallet extension. [Structured result](../zama/deployments/browser-six-views.json).

The unedited live captures below show the compact HUD on the main production site. CSS layout checks verify all six action buttons remain in the viewport at both widths, with touch targets at least 44px and a HUD under 240px high.

- [Desktop authorized capture](evidence/six-live-view-1280.png)
- [390px authorized capture](evidence/six-live-view-390.png)

Live browser execution exposed two bugs that local mocks had missed: SDK uint8 values can be small numbers rather than only bigints, and clearing the board as soon as all six actions arrived hid the authorized scene before resolution. Scalar normalization now accepts bounded integer numbers/bigints/canonical decimal strings, with strict coordinate/HP/visibility checks afterward; the board stays visible while resolution is pending and expired/submitted action buttons are disabled. Unit and browser regressions cover both fixes.

### Budget and remaining limits

At Sepolia block 12337925, the seven approved test wallets retained **0.048984463957664523 ETH total** from the original 0.05 ETH budget, including internal funding transfers. Total gas spent is **0.001015536042335477 ETH**. [Balance snapshot](../zama/deployments/six-test-balances.json). No further match transaction worker is running.

Winner payout was exercised in arena 2. Wallet-extension UX was not exercised; browser signing used the local signer bridge.

### Hosted replay verification

The main production site’s arena-1 Replay button completed the same proof/rule verification in a real browser: five rounds, 22 proof batches, terminal draw, zero transaction requests. [Structured browser result](../zama/deployments/browser-six-replay.json). This check used the already revealed terminal transcripts and did not submit redundant reveal transactions.

Final source validation: 89 contract tests and contract typecheck; 70 frontend unit tests and frontend typecheck/build; the final full browser run passed 62 tests, followed by 11 focused room tests covering the final compact desktop/390px HUD layout. Final hosted HTTP/bot-results/invite/inline-invalid checks passed at both widths.


Exact validation commands:

- `npm --prefix zama test` — 89 passed; `npm --prefix zama run typecheck` passed.
- `npm --prefix app test` — 70 passed; `cd app && npm exec tsc -- --noEmit` passed.
- `npm --prefix app run test:browser` — final full suite 62 passed; `cd app && node --test test/browser/room-flow.test.mjs` — final focused suite 11 passed.
- `vercel deploy --prod --yes` — fresh remote install, typecheck and production build READY; Node 22, repository-root configuration.
- `node app/scripts/check-hosted-six.mjs https://ephirum.vercel.app` — bot results, invite prefill, invalid-code feedback, no overflow at 1280px and 390px.
- `EPHIRUM_HOSTED_URL=https://ephirum.vercel.app EPHIRUM_TEST_ROOM_CODE=E6-2-02 node app/scripts/check-live-browser-six.mjs` — real authorized views for two distinct seats, zero writes.
- `EPHIRUM_HOSTED_URL=https://ephirum.vercel.app EPHIRUM_TEST_ROOM_CODE=E6-1-01 EPHIRUM_REPLAY_CHECK=1 node app/scripts/check-live-browser-six.mjs` — real browser replay proof/rule verification, zero writes.

[Main production build evidence](../zama/deployments/main-production-six.json) and [terminal winner/runtime/receipt verification](../zama/deployments/winner-six-runtime.json).

Graphify refreshed successfully after the final source/configuration/documentation batch: local update, cluster-only and tree generation all exited successfully; `chooseDemoAction` resolved to its new source file.
