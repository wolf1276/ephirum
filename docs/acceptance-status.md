> Historical 8×8 deployment snapshot. For the separately deployed 6×6 release, owner review, live match and current test evidence, see [six-player-release.md](six-player-release.md).

# Interim acceptance map — objective NOT achieved

Objective: deliver the six-player Ephirum game built on Zama described in `implementation-plan.md` (owner-renamed from `migration.md`), use Gemini terminal subagents, review their artifacts and push small logical commits. Completion means an externally reproducible Sepolia match and payout, authorized private browser gameplay, deployment/source evidence, hosting, video and X publication—not simply passing local tests.

This is an **interim** evidence map, not an exhaustive final audit or approval. The detailed rule/security test matrix in plan §14 remains unchecked until item-by-item evidence review. Missing/uncertain coverage stays incomplete.

## Plan §2 success criteria

| Requirement | Actual artifacts/evidence | Remaining / verdict |
|---|---|---|
| Six independent wallets finish a round/full Sepolia match | `zama/test/engine.test.ts` runs local complete winner/draw matches with six signers | **Incomplete:** no real Sepolia wallet lifecycle |
| Moves encrypted before submission; positions/HP encrypted during play | Arena and encrypted action/combat/visibility libraries; local input/ACL tests | Local evidence only; browser submission + live validation missing |
| Rules execute through Zama FHE, not plaintext referee | Production Solidity engine and local FHEVM suite; no plaintext server | Live protocol/resource compatibility still unverified |
| Authorized own views; deny raw/opponent state | Visibility/spawn/submission tests; strict view decoder/reader; WebGL hiding tests | Actual wallet-signature/user-decrypt/renderer chain and live denial matrix missing |
| Onchain encrypted spawn RNG, no client RNG | `EphirumArena.startArena`, `zama/test/spawn.test.ts` | Local evidence; real execution pending |
| Verified outcome controls ERC-7984 payout | Engine/escrow tests and actual local winner payout | Real proof acceptance and Sepolia payout missing |
| Insufficient balances cannot fund/drain pool | Token/escrow/operator/security tests | Live financial matrix missing; local security is not an independent audit |
| Expiry/draw/abandonment refunds | Escrow/engine/replay tests, production recovery paths | Local evidence; real timeout/refund matrix missing |
| Voxel wallet/funding/join/planning/decrypt/results/payout without console | Wallet controls, experimental read-only viewer, separate action controller/renderer | **Incomplete:** gated lobby/settlement and tactical controls exist, but deposits remain disabled without a reviewed deployment; full live onboarding/results flow is unproven |
| Contract/client checks + real Sepolia report | 89 local contract tests, 49 frontend unit tests, 26 Chromium tests | Local checks pass; real lifecycle report missing |
| Addresses, verified source, privacy boundaries, reproduction | Evidence docs, deployment script/journal design, ABI export | Real deployment journal, addresses and Sourcify exact-match links now exist; full live reproduction remains incomplete |
| Three-minute demo and X introduction | No claimed artifact | **Incomplete:** recording, hosting/publication access and approval needed |

## Phase gates and named artifacts

- Phases 0–3: local contracts/escrow/FHE engine/replay exist with bounded evidence under `docs/*-evidence.md`; live latency/protocol proof is not supplied by those tests. Do not reinterpret earlier checked implementation tasks as live acceptance.
- Phase 4: wallet/session/SDK/view/action/transaction modules exist under `app/src/lib/zama/`. Gated lobby/settlement controls and encrypted tactical submissions are wired; writes fail closed without a build-reviewed deployment trust anchor. Six real browser wallet contexts completing a match is **not demonstrated**.
- Phase 5: `app/src/game/arena-view.ts` uses retained `character.ts` and textures. Tactical controls, staged round operations, arena-only invites and opt-in keyboard onboarding exist. Browser tests cover mobile scrolling/touch layout and keyboard safeguards. The browser can collect an already fully revealed terminal replay using the shared contract-bound proof/rule verifier and offers copyable JSON. Automatic reveal scheduling, replay playback, sound, comprehensive accessibility and full live state-machine integration remain incomplete. Mocked UI tests cover success, failure and identity-change suppression; they do not establish live proof acceptance. Synthetic WebGL snapshots are not network privacy evidence.
- Phase 6: `zama/scripts/deploy.ts` exists and its helper is locally tested. Production contracts are deployed on Sepolia with exact Sourcify creation/runtime matches. Independent deployment trust review, real-wallet matrix, frontend hosting, video and X publication remain open.
- Proposed contract paths `zama/contracts/EphirumArena.sol` and `EphirumTestToken.sol` exist. Plan's proposed `arena.test.ts`/`privacy.test.ts` are instead split across named engine, spawn, visibility, submission, escrow and replay suites; this naming difference alone neither proves nor disproves individual requirements.
- `zama/scripts/export-abi.ts` exists; published ABIs are under `app/src/lib/zama/abi/`. `zama/scripts/sepolia-e2e.ts` does not exist. A real `zama/deployments/sepolia.json` now records the authorized Sepolia deployment and Sourcify source URLs. No manifest is fabricated from infrastructure bytecode probes.
- Existing Hardhat/TypeScript/package/env files are pinned/configured; `docs/dependency-security.md` records 11 low contract-development findings. Latest full frontend audit has zero findings. Neither audit establishes application security.
- Gemini/Antigravity terminal delegation produced encrypted helper/replay work and the renderer; SDK declaration findings were independently checked. Renderer timeout output was not accepted as verification: the primary agent reviewed/fixed it and ran build/WebGL tests. Other timed-out security reviews are not approvals.
- Work is pushed directly in small commits to `origin/main`; no PR-based completion claim is made. Remote push success is version-control evidence, not functional acceptance.

## Latest concrete verification surface

```sh
cd zama
npm test                    # 89 passing local tests
npm run typecheck           # pass
cd ../app
npm test                    # 49 passing isolated unit tests
npm run test:browser         # production build + 26 Chromium tests pass
```

Contract tests/typecheck were rerun successfully against implementation commit `d3c8e2e`. The 49 frontend unit tests, production build and 26 browser tests were rerun after adding consent-gated expiry/inactivity recovery buttons and human-readable public settlement results. The two added recovery tests use mocked actions and do not establish live deadline enforcement. Public results reject phase/outcome/prize-status inconsistencies but remain explicitly labeled RPC-reported, not replay-verified. Arena edits/invites clear stale public results; browser tests verify that late success and failure responses cannot overwrite a changed arena selection. Editing an arena ID also clears the private viewer immediately, without waiting for input blur. Creation now displays the unique `ArenaCreated` ID from the confirmed arena-address-bound receipt; absent/ambiguous IDs produce a confirmed-but-unidentified warning, never an automatic retry. Unit tests reject foreign, duplicate and malformed logs; mocked browser tests cover known and missing IDs. This does not cover receipt recovery after refresh or real chain events. The deployment trust checker now accepts exact identity-bound Sourcify full-match source links as well as Etherscan links; tests reject wrong chains/addresses, partial matches and URL substitutions. The build trust anchor remains null pending independent review; source links cannot enable writes themselves. The browser build emits SDK browser-externalization and IIFE-name warnings; a successful build is not live SDK compatibility evidence.

The browser suite checks mock-wallet handling, real WebGL scene cleanup, mocked-RPC viewer rejection, identity changes during initialization, encrypted action planning rechecks, pending-write warnings, fail-closed escrow controls, invites, mobile/keyboard onboarding and consent-gated recovery dispatch. Expired-lobby cancellation and whole-arena inactivity recovery are now exposed through the gated panel; contracts enforce eligibility, and refunds remain separate claims. It does **not** exercise an actual extension, funded signer, real user decryption, a live match, financial UI or publication links. The browser SDK dummy-input probe records actual encryption, not contract-side proof acceptance.

Graphify is navigation/state maintenance, not a verifier of any acceptance requirement. Documentation-only updates do not semantically index this prose in the code-only graph.

## Next blockers and implementation work

1. Complete funding and results/replay UX, then expand full state-machine/failure coverage. Preserve the reviewed-deployment gate: existing revocation, lobby/settlement and tactical controls do not authorize enabling deposits against unreviewed addresses.
2. The owner funded and authorized dedicated deployer `0x9eED122F6BeCad0c9F8dA69a59Fd7a425b30cb48`. Both contracts are deployed on chain `11155111` with successful receipts, runtime hashes and checked immutable token binding; Sourcify reports exact creation/runtime matches for both. Evidence: `zama/deployments/sepolia.json` and the two `verification-*.json` responses. No private key is stored in source. Complete independent trust review and validate actual encryption/authorization/proofs across six wallets; source matching alone does not establish any live gameplay criterion.
3. Execute and record the plan's complete live privacy/liveness/escrow/frontend test matrix; audit every unchecked requirement against real artifacts before any completion decision.
4. Host frontend and produce/publish the requested demo/introduction only with account access and approval.

The active goal remains open. No completion tool should be called on this evidence.
