# Graph Report - ephirum-six-player  (2026-12-15)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 1381 nodes · 2756 edges · 78 communities (68 shown, 10 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 41 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `af6c65e9`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- _replayRange
- character.ts
- zama/package.json
- ActionsHarness
- app/package.json
- Arena
- CombatHarness
- maps.ts
- hardhat
- WalletSession
- createArenaActions
- compilerOptions
- combat.test.ts
- EncryptedCombat
- RoundState
- overrides
- Phase
- compilerOptions
- session.ts
- Transcript
- replay.test.ts
- devDependencies
- Seat
- View
- escrow-operators.test.ts
- deploy.ts
- replay-checker.test.ts
- vercel.json
- maps-practice.test.ts
- replay.ts
- bot.ts
- six-match.mjs
- mountEscrowPanel
- main.ts
- replay-reader.ts
- authorized-viewer.ts
- ref_node_fs
- hit
- verifyReplay
- OfflineSession
- arena-actions.ts
- MockReplayReader
- actions.test.ts
- mountRoomPanel
- PairCombatResult
- nightfall-rules.ts
- check-create-room-six.mjs
- outcome
- _arena
- EncryptedActions
- OfflineArenaEngine
- scripts
- room-panel.ts
- ZamaEthereumConfig
- createReplayReader
- TransactionTracker
- PairMoveResult
- VisibilityHarness
- ref_node_assert
- EncryptedVisibility
- _stage
- ActionResult
- playwright
- _replayRange
- map.ts
- game-lifecycle.test.mjs
- confirmJoin
- Deadline
- FallbackPracticeScene
- PracticeSceneHandle
- ArenaScene
- six-sepolia.mjs
- vercel.json
- scripts
- ArenaEngineHarness

## God Nodes (most connected - your core abstractions)
1. `EphirumArena` - 96 edges
2. `OfflineSession` - 56 edges
3. `ArenaScene` - 41 edges
4. `ArenaView` - 31 edges
5. `CombatHarness` - 30 edges
6. `FallbackPracticeScene` - 29 edges
7. `PracticeSceneHandle` - 29 edges
8. `createArenaActions()` - 28 edges
9. `WalletSession` - 26 edges
10. `mountRoomPanel()` - 25 edges

## Surprising Connections (you probably didn't know these)
- `openGameClient()` --calls--> `readVerifiedReplay()`  [EXTRACTED]
  app/src/lib/zama/game-client.ts → zama/lib/replay-reader.ts
- `openGameClient()` --calls--> `createReplayReader()`  [EXTRACTED]
  app/src/lib/zama/game-client.ts → zama/lib/replay-reader.ts
- `applyInvite()` --calls--> `roomFromInvite()`  [EXTRACTED]
  app/src/ui/room-panel.ts → app/src/lib/zama/room-code.ts
- `OfflineSession` --references--> `Character`  [EXTRACTED]
  app/src/game/session.ts → app/src/game/character.ts
- `startPractice()` --calls--> `OfflineSession`  [EXTRACTED]
  app/src/main.ts → app/src/game/session.ts

## Import Cycles
- None detected.

## Communities (78 total, 10 thin omitted)

### Community 0 - "_replayRange"
Cohesion: 0.13
Nodes (19): AlreadyRevealed, InvalidCleartext, NoTranscript, NotRevealed, ReplayBounds, ReplayRequested, ReplayVerified, _batchMask() (+11 more)

### Community 1 - "character.ts"
Cohesion: 0.06
Nodes (54): APPEARANCE_KEY, HAT_STYLES, PlayerAppearance, readAppearance(), saveAppearance(), SKIN_TONES, AXE_ROWS, CAPES (+46 more)

### Community 3 - "zama/package.json"
Cohesion: 0.11
Nodes (19): @fhevm/solidity, @openzeppelin/confidential-contracts, @openzeppelin/contracts, author, dependencies, ethers@6.17.0, @fhevm/solidity@0.11.1, @openzeppelin/confidential-contracts@0.5.3 (+11 more)

### Community 4 - "ActionsHarness"
Cohesion: 0.27
Nodes (9): move(), normalize(), _stepAxis(), ActionsHarness, evaluateAction(), evaluatePairMove(), _grantDerived(), pairResults (+1 more)

### Community 5 - "app/package.json"
Cohesion: 0.10
Nodes (22): dependencies, ethers@6.17.0, three@0.186.1, @zama-fhe/sdk@3.9.2, devDependencies, playwright@1.65.2, @types/node@26.6.5, @types/three@0.186.0 (+14 more)

### Community 6 - "Arena"
Cohesion: 0.09
Nodes (23): Arena, actions, deadline, hp, hpBeforeDamage, lastTransition, outcome, phase (+15 more)

### Community 7 - "CombatHarness"
Cohesion: 0.14
Nodes (14): CombatHarness, AlreadyResolved, InvalidSeat, NotAllResolved, NotInitialized, finalizeRound(), initRound(), resolveSeat() (+6 more)

### Community 8 - "maps.ts"
Cohesion: 0.05
Nodes (49): ArenaRendererHandle, ArenaRenderHints, ArenaView, getMaterial(), tick(), ArenaViewOptions, createCharacter(), disposeCharacter() (+41 more)

### Community 9 - "hardhat"
Cohesion: 0.10
Nodes (10): chai, @fhevm/hardhat-plugin, hardhat, chai@4.5.0, fixture(), fixture(), fixture(), fixture() (+2 more)

### Community 10 - "WalletSession"
Cohesion: 0.14
Nodes (6): SEPOLIA_CHAIN_ID, WalletProvider, WalletSession, WalletState, fixture(), fixture()

### Community 11 - "createArenaActions"
Cohesion: 0.24
Nodes (6): createArenaActions(), hexCheck(), idCheck(), roundCheck(), seatCheck(), write()

### Community 12 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, allowImportingTsExtensions, esModuleInterop, lib, module, moduleResolution, noEmit, resolveJsonModule (+5 more)

### Community 13 - "combat.test.ts"
Cohesion: 0.15
Nodes (5): Coords, DamageCase, HitCase, OutcomeCase, SixNumbers

### Community 14 - "EncryptedCombat"
Cohesion: 0.18
Nodes (14): EncryptedCombat, _absDiff(), applyDamage(), _capIncoming(), _inAttackRange(), _saturatingSub(), ACTION_ATTACK, ATTACK_RANGE (+6 more)

### Community 15 - "RoundState"
Cohesion: 0.17
Nodes (12): RoundState, actions, incoming, initialized, outcome, postHP, preHP, resolved (+4 more)

### Community 16 - "overrides"
Cohesion: 0.17
Nodes (12): ws, diff, glob, minimatch, serialize-javascript, overrides, ethers, mocha (+4 more)

### Community 17 - "Phase"
Cohesion: 0.20
Nodes (10): Phase, AwaitingOutcome, Cancelled, Draw, Finished, Lobby, Planning, PreparingViews (+2 more)

### Community 18 - "compilerOptions"
Cohesion: 0.20
Nodes (9): compilerOptions, esModuleInterop, module, outDir, resolveJsonModule, strict, target, types (+1 more)

### Community 19 - "session.ts"
Cohesion: 0.08
Nodes (24): CAUSE_BORDER, CAUSE_BOW, CHEST_LOOT_NAMES, DAY_FLARE_R2, DAY_R2, FLARE_R2, MAX_HP, MODE_DAY (+16 more)

### Community 20 - "Transcript"
Cohesion: 0.13
Nodes (15): Transcript, abortedPhase, actions, complete, exists, finalized, outcome, postHP (+7 more)

### Community 22 - "devDependencies"
Cohesion: 0.12
Nodes (18): @nomicfoundation/hardhat-chai-matchers, @nomicfoundation/hardhat-ethers, solc, ts-node, @types/chai, @types/mocha, config, devDependencies (+10 more)

### Community 23 - "Seat"
Cohesion: 0.29
Nodes (7): Seat, confirmed, funded, fundingSuccess, player, receipt, refunded

### Community 24 - "View"
Cohesion: 0.29
Nodes (7): View, enemyVisible, enemyXOr255, enemyYOr255, ownHP, ownX, ownY

### Community 26 - "deploy.ts"
Cohesion: 0.38
Nodes (5): Artifact, deployArenaPair(), DeploymentRecord, readDeploymentEnvironment(), main()

### Community 27 - "replay-checker.test.ts"
Cohesion: 0.16
Nodes (17): REPLAY_PHASE, ReplayBatch, ReplayRecord, abiCoder, buildCompleteMatchFixture(), chunkValuesIntoBatches(), flattenTriples(), fullMask() (+9 more)

### Community 28 - "vercel.json"
Cohesion: 0.40
Nodes (4): buildCommand, framework, outputDirectory, rewrites

### Community 29 - "maps-practice.test.ts"
Cohesion: 0.08
Nodes (26): BOW_COOLDOWN_SLOTS, BOW_DMG, ByteStreamRng, CHEST_GOLDEN_APPLE, CHEST_HAMMER, CHEST_QUIVER, createArena(), createBroadcast() (+18 more)

### Community 30 - "replay.ts"
Cohesion: 0.10
Nodes (20): abiCoder, ABORTED_HANDLE_COUNT, ATTACK_ACTION, ATTACK_RANGE, COMPLETE_HANDLE_COUNT, INITIAL_HANDLE_COUNT, INITIAL_HP, MAX_COORD (+12 more)

### Community 31 - "bot.ts"
Cohesion: 0.13
Nodes (15): BOT_NAMES, PracticeBot, schedule(), PracticeBotOptions, ACT_BOW, ACT_MOVE, ACT_POWER, ACT_SWORD (+7 more)

### Community 32 - "six-match.mjs"
Cohesion: 0.33
Nodes (3): chooseDemoAction(), runMatch(), retryDecryption()

### Community 33 - "mountEscrowPanel"
Cohesion: 0.24
Nodes (7): mountEscrowPanel(), invalidate(), refreshState(), bindPlanningShortcuts(), listener(), planningShortcut(), shortcuts

### Community 34 - "main.ts"
Cohesion: 0.14
Nodes (24): createPracticeScene(), ac(), noise(), noiseBuffer(), out(), sfx, startAmbience(), tone() (+16 more)

### Community 35 - "replay-reader.ts"
Cohesion: 0.19
Nodes (8): MAX_REPLAY_BATCH_SIZE, MAX_REPLAY_ROUND, normalizeArenaId(), PublicReplayDecryption, readVerifiedReplay(), ReplayDocument, ReplayReader, ReplayVerificationError

### Community 36 - "authorized-viewer.ts"
Cohesion: 0.13
Nodes (14): Ethereum, openAuthorizedViewer(), Address, createFheClient(), active(), checkHandles(), Ethereum, clearUint8() (+6 more)

### Community 37 - "ref_node_fs"
Cohesion: 0.13
Nodes (9): APP_DIR, main(), OUT_DIR, PRACTICE_MAPS, mount(), Metrics, contracts, exportAbis() (+1 more)

### Community 38 - "hit"
Cohesion: 0.29
Nodes (8): _canAttack(), hit(), _decodeFour(), evaluateApplyDamage(), evaluateHit(), evaluatePairCombat(), _grantDerived(), _incomingForTarget()

### Community 39 - "verifyReplay"
Cohesion: 0.24
Nodes (17): assert(), assertValidReader(), assertWorldStatesEqual(), computeMovedCoords(), computeOutcome(), computePostHP(), fullMask(), indexDocumentRecords() (+9 more)

### Community 40 - "OfflineSession"
Cohesion: 0.10
Nodes (10): Arena, Broadcast, Vision, esc(), h(), key(), OfflineSession, syncAll() (+2 more)

### Community 41 - "arena-actions.ts"
Cohesion: 0.16
Nodes (17): createdArenaId(), Hex, PublicProof, checkDeploymentPresence(), PublicConfig, openGameClient(), describePublicResult(), loadPublicArena() (+9 more)

### Community 42 - "MockReplayReader"
Cohesion: 0.25
Nodes (4): ReplayStatus, TranscriptInfo, MockReplayReader, StoredMockRound

### Community 43 - "actions.test.ts"
Cohesion: 0.25
Nodes (3): ActionCase, Coords, PairMoveCase

### Community 44 - "mountRoomPanel"
Cohesion: 0.24
Nodes (17): mountRoomPanel(), advance(), applyInvite(), clearView(), clientForWallet(), createFresh(), creationKey(), el() (+9 more)

### Community 45 - "PairCombatResult"
Cohesion: 0.40
Nodes (5): PairCombatResult, hitAtoB, hitBtoA, postHPA, postHPB

### Community 46 - "nightfall-rules.ts"
Cohesion: 0.06
Nodes (48): act(), ActError, aliveCount(), APPLE_HEAL, BLINK_RANGE, blocksSight(), BOW_RANGE, CAUSE_SWORD (+40 more)

### Community 47 - "check-create-room-six.mjs"
Cohesion: 0.17
Nodes (7): iface, provider, root, wallet, manifest, provider, root

### Community 48 - "outcome"
Cohesion: 0.67
Nodes (3): outcome(), _decodeSix(), evaluateOutcome()

### Community 49 - "_arena"
Cohesion: 0.15
Nodes (20): AlreadySubmitted, InvalidArena, InvalidPhase, NotEntitled, ActionSubmitted, PrizeClaimed, RefundClaimed, _arena() (+12 more)

### Community 50 - "EncryptedActions"
Cohesion: 0.20
Nodes (10): EncryptedActions, ACTION_ATTACK, ACTION_EAST, ACTION_NORTH, ACTION_SOUTH, ACTION_WAIT, ACTION_WEST, MAX_COORD (+2 more)

### Community 51 - "OfflineArenaEngine"
Cohesion: 0.18
Nodes (6): broadcast(), cloneArena(), cloneBroadcast(), cloneVision(), OfflineArenaEngine, runBotMatch()

### Community 52 - "scripts"
Cohesion: 0.29
Nodes (7): scripts, benchmark:mock, compile, deploy:sepolia, export-abi, test, typecheck

### Community 53 - "room-panel.ts"
Cohesion: 0.33
Nodes (10): arenaIdFromInvite(), createArenaInvite(), parseArenaId(), PublicArena, roomCode(), roomFromInvite(), roomId(), roomInvite() (+2 more)

### Community 54 - "ZamaEthereumConfig"
Cohesion: 0.15
Nodes (4): EphirumTestToken, FAUCET_AMOUNT, FHESmoke, results

### Community 55 - "createReplayReader"
Cohesion: 0.18
Nodes (3): createReplayReader(), fixture(), revealAndVerify()

### Community 56 - "TransactionTracker"
Cohesion: 0.11
Nodes (6): PendingStorage, PendingTransaction, SubmittedTransaction, TransactionScope, TransactionTracker, fixture()

### Community 57 - "PairMoveResult"
Cohesion: 0.29
Nodes (7): PairMoveResult, normalizedActionA, normalizedActionB, nxA, nxB, nyA, nyB

### Community 58 - "VisibilityHarness"
Cohesion: 0.29
Nodes (6): VisibilityHarness, snapshots, Snapshot, visible, xOr255, yOr255

### Community 59 - "ref_node_assert"
Cohesion: 0.14
Nodes (5): readPublicConfig(), env, event, memoryStorage(), scope

### Community 60 - "EncryptedVisibility"
Cohesion: 0.40
Nodes (6): EncryptedVisibility, _absDiff(), maskEnemy(), HIDDEN_COORD, VISIBILITY_RANGE, evaluateSnapshot()

### Community 61 - "_stage"
Cohesion: 0.24
Nodes (12): AlreadyResolved, InvalidOutcome, NotReady, WrongRound, OutcomeFinalized, ResolutionStage, finalizeRound(), resolveDamage() (+4 more)

### Community 62 - "ActionResult"
Cohesion: 0.50
Nodes (4): ActionResult, normalizedAction, nx, ny

### Community 63 - "playwright"
Cohesion: 0.14
Nodes (7): evidence, provider, secrets, OUTFITS, PRACTICE_MAPS, playwright, vite

### Community 64 - "_replayRange"
Cohesion: 0.12
Nodes (21): EphirumArena, constructor(), AlreadyPrepared, InvalidToken, ArenaCreated, PlanningOpened, ViewPrepared, createArena() (+13 more)

### Community 65 - "map.ts"
Cohesion: 0.08
Nodes (25): buildSky(), buildTerrain(), mat(), Particle, CHEST_SPOTS, DEFAULT_PRACTICE_MAP_ID, DX, DY (+17 more)

### Community 68 - "confirmJoin"
Cohesion: 0.25
Nodes (8): AlreadyConfirmed, AlreadyJoined, InvalidSeat, JoinConfirmed, JoinRequested, confirmJoin(), getFundingHandle(), requestJoin()

### Community 69 - "Deadline"
Cohesion: 0.29
Nodes (8): Deadline, NotFunded, ArenaCancelled, SpawnsGenerated, cancelExpiredLobby(), _captureCancellation(), recoverInactiveArena(), startArena()

### Community 73 - "six-sepolia.mjs"
Cohesion: 0.32
Nodes (7): artifact(), expected, keepAlive, main(), provider, root, save()

### Community 74 - "vercel.json"
Cohesion: 0.33
Nodes (5): buildCommand, framework, installCommand, outputDirectory, rewrites

### Community 76 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, preview, test, test:browser

## Knowledge Gaps
- **9 isolated node(s):** `AwaitingOutcome`, `Cancelled`, `Draw`, `Finished`, `Lobby` (+4 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 544 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `hardhat` connect `hardhat` to `zama/package.json`, `ref_node_fs`, `actions.test.ts`, `combat.test.ts`, `replay.test.ts`, `devDependencies`, `createReplayReader`, `deploy.ts`?**
  _High betweenness centrality (0.071) - this node is a cross-community bridge._
- **What connects `AwaitingOutcome`, `Cancelled`, `Draw` to the rest of the system?**
  _9 weakly-connected nodes found - possible missing edges._
- **Should `_replayRange` be split into smaller, more focused modules?**
  _Cohesion score 0.1286549707602339 - nodes in this community are weakly interconnected._
- **Why does `chai` connect `hardhat` to `zama/package.json`, `ref_node_fs`, `actions.test.ts`, `combat.test.ts`, `replay.test.ts`, `createReplayReader`, `deploy.ts`, `replay-checker.test.ts`?**
  _High betweenness centrality (0.047) - this node is a cross-community bridge._
- **Should `character.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.056051587301587304 - nodes in this community are weakly interconnected._
- **Why does `Character` connect `PracticeSceneHandle` to `character.ts`, `map.ts`, `maps.ts`, `ArenaScene`, `OfflineSession`, `session.ts`?**
  _High betweenness centrality (0.046) - this node is a cross-community bridge._
- **Should `zama/package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.10822510822510822 - nodes in this community are weakly interconnected._