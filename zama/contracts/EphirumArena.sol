// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE, euint8, euint64, ebool, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EncryptedVisibility} from "./EncryptedVisibility.sol";
import {EncryptedActions} from "./EncryptedActions.sol";
import {EncryptedCombat} from "./EncryptedCombat.sol";

/// @notice Six-player confidential arena with staged rules and proof-verified settlement.
contract EphirumArena is ZamaEthereumConfig, ReentrancyGuard {
    uint8 public constant PLAYER_COUNT = 6;
    uint8 public constant BOARD_SIZE = 6;
    uint64 public constant ENTRY_AMOUNT = 10_000_000;
    uint256 public constant LOBBY_WINDOW = 15 minutes;
    uint256 public constant INACTIVITY_WINDOW = 24 hours;
    uint256 public constant PLANNING_WINDOW = 90 seconds;
    uint8 public constant MAX_REPLAY_BATCH = 12;
    IERC7984 public immutable token;
    uint256 public arenaCount;

    enum Phase { Lobby, Cancelled, Planning, PreparingViews, ResolvingMoves, ResolvingDamage, AwaitingOutcome, Finished, Draw }
    struct Transcript {
        bool exists;
        bool complete;
        bool finalized;
        uint8 abortedPhase;
        uint8 resolvedMask;
        uint64 revealedMask;
        euint8[6] preX;
        euint8[6] preY;
        euint8[6] preHP;
        euint8[6] actions;
        euint8[6] postX;
        euint8[6] postY;
        euint8[6] postHP;
        euint8 outcome;
    }
    struct View {
        euint8 ownX;
        euint8 ownY;
        euint8 ownHP;
        ebool[5] enemyVisible;
        euint8[5] enemyXOr255;
        euint8[5] enemyYOr255;
    }
    struct Seat {
        address player;
        euint64 receipt;
        ebool fundingSuccess;
        bool funded;
        bool confirmed;
        bool refunded;
    }
    struct Arena {
        uint256 deadline;
        uint256 lastTransition;
        uint256 planningDeadline;
        uint256 round;
        euint8 outcome;
        euint8 waitAction;
        uint8 result;
        bool prizeClaimed;
        bool[6] stageDone;
        uint8 stageCount;
        euint8[6] hpBeforeDamage;
        euint8[6] actions;
        bool[6] submitted;
        euint8[6] x;
        euint8[6] y;
        euint8[6] hp;
        View[6] views;
        bool[6] viewPrepared;
        uint8 preparedCount;
        Phase phase;
        uint8 seats;
        Seat[6] players;
    }
    mapping(uint256 => Arena) internal arenas;
    mapping(uint256 => mapping(uint256 => Transcript)) private transcripts;

    error ReplayBounds();
    error NoTranscript();
    error AlreadyRevealed();
    error NotRevealed();
    error InvalidCleartext();
    error NotReady();
    error AlreadyResolved();
    error InvalidOutcome();
    error WrongRound();
    error AlreadySubmitted();
    error AlreadyPrepared();
    error NotFunded();
    error InvalidToken();
    error InvalidArena();
    error InvalidPhase();
    error Deadline();
    error InvalidSeat();
    error AlreadyJoined();
    error AlreadyConfirmed();
    error NotEntitled();
    event ReplayRequested(uint256 indexed arenaId, uint256 indexed round, uint8 start, uint8 count);
    event ReplayVerified(uint256 indexed arenaId, uint256 indexed round, uint8 start, uint8 count, bytes32 cleartextHash);
    event ResolutionStage(uint256 indexed arenaId, uint256 indexed round, Phase phase);
    event OutcomeFinalized(uint256 indexed arenaId, uint256 indexed round, uint8 outcome);
    event PrizeClaimed(uint256 indexed arenaId, address indexed winner);
    event ActionSubmitted(uint256 indexed arenaId, uint256 indexed round, uint8 indexed seat);
    event SpawnsGenerated(uint256 indexed arenaId);
    event ViewPrepared(uint256 indexed arenaId, uint8 indexed viewer);
    event PlanningOpened(uint256 indexed arenaId, uint256 planningDeadline);
    event ArenaCreated(uint256 indexed arenaId, uint256 deadline);
    event JoinRequested(uint256 indexed arenaId, uint8 indexed seat, address indexed player);
    event JoinConfirmed(uint256 indexed arenaId, uint8 indexed seat, bool funded);
    event ArenaCancelled(uint256 indexed arenaId);
    event RefundClaimed(uint256 indexed arenaId, uint8 indexed seat);

    constructor(address token_) {
        if (token_ == address(0) || token_.code.length == 0) revert InvalidToken();
        token = IERC7984(token_);
    }

    function createArena() external returns (uint256 id) {
        id = ++arenaCount;
        arenas[id].deadline = block.timestamp + LOBBY_WINDOW;
        arenas[id].lastTransition = block.timestamp;
        emit ArenaCreated(id, arenas[id].deadline);
    }

    function requestJoin(uint256 id) external nonReentrant {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.Lobby) revert InvalidPhase();
        if (block.timestamp >= arena.deadline) revert Deadline();
        for (uint8 i; i < arena.seats; ++i) {
            if (arena.players[i].player == msg.sender) revert AlreadyJoined();
        }
        if (arena.seats == PLAYER_COUNT) revert InvalidSeat();
        uint8 index = arena.seats++;
        Seat storage seat = arena.players[index];
        seat.player = msg.sender;
        euint64 requested = FHE.asEuint64(ENTRY_AMOUNT);
        FHE.allowTransient(requested, address(token));
        seat.receipt = token.confidentialTransferFrom(msg.sender, address(this), requested);
        // Persist actual receipt, never the requested amount; token grants transient access.
        FHE.allowThis(seat.receipt);
        seat.fundingSuccess = FHE.eq(seat.receipt, ENTRY_AMOUNT);
        FHE.allowThis(seat.fundingSuccess);
        FHE.makePubliclyDecryptable(seat.fundingSuccess);
        emit JoinRequested(id, index, msg.sender);
    }

    function confirmJoin(uint256 id, uint8 index, bool success, bytes calldata proof) external {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.Lobby) revert InvalidPhase();
        if (block.timestamp >= arena.deadline) revert Deadline();
        if (index >= arena.seats) revert InvalidSeat();
        Seat storage seat = arena.players[index];
        if (seat.confirmed) revert AlreadyConfirmed();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(seat.fundingSuccess);
        FHE.checkSignatures(handles, abi.encode(success), proof);
        // A failed receipt remains reserved and refundable, but never funded.
        seat.confirmed = true;
        seat.funded = success;
        emit JoinConfirmed(id, index, success);
    }

    function startArena(uint256 id) external {
        Arena storage arena = _arena(id);
        // Concurrent automatic starters must never re-randomize an existing match.
        if (arena.phase >= Phase.Planning) return;
        if (arena.phase != Phase.Lobby) revert InvalidPhase();
        if (block.timestamp >= arena.deadline) revert Deadline();
        if (arena.seats != PLAYER_COUNT) revert NotFunded();
        for (uint8 i; i < PLAYER_COUNT; ++i) {
            if (!arena.players[i].funded) revert NotFunded();
        }
        arena.phase = Phase.PreparingViews;
        arena.lastTransition = block.timestamp;
        arena.waitAction = FHE.asEuint8(0);
        FHE.allowThis(arena.waitAction);
        for (uint8 i; i < PLAYER_COUNT; ++i) {
            uint8 column = i % 3;
            // Six disjoint regions cover 0..5; bounded RNG uses power-of-two ranges.
            arena.x[i] = FHE.add(FHE.randEuint8(2), column * 2);
            arena.y[i] = FHE.add(FHE.randEuint8(i < 3 ? uint8(4) : uint8(2)), i < 3 ? uint8(0) : uint8(4));
            // Keep per-seat HP handles distinct; never share ACL-granted trivial constants.
            arena.hp[i] = FHE.add(FHE.sub(arena.x[i], arena.x[i]), 3);
            FHE.allowThis(arena.x[i]);
            FHE.allowThis(arena.y[i]);
            FHE.allowThis(arena.hp[i]);
        }
        transcripts[id][0].exists = true;
        transcripts[id][0].complete = true;
        transcripts[id][0].postX = arena.x;
        transcripts[id][0].postY = arena.y;
        transcripts[id][0].postHP = arena.hp;
        emit SpawnsGenerated(id);
    }

    /// @notice Fixed work per call; no hidden predicate affects slot count or ACL structure.
    function prepareView(uint256 id, uint8 index) external {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.PreparingViews) revert InvalidPhase();
        if (index >= PLAYER_COUNT) revert InvalidSeat();
        if (arena.viewPrepared[index]) revert AlreadyPrepared();
        View storage snapshot = arena.views[index];
        address player = arena.players[index].player;
        snapshot.ownX = FHE.add(arena.x[index], 0);
        snapshot.ownY = FHE.add(arena.y[index], 0);
        snapshot.ownHP = FHE.add(arena.hp[index], 0);
        _grant(snapshot.ownX, player);
        _grant(snapshot.ownY, player);
        _grant(snapshot.ownHP, player);
        uint8 slot;
        for (uint8 enemy; enemy < PLAYER_COUNT; ++enemy) {
            if (enemy == index) continue; // Public seat identity, not a secret predicate.
            (ebool visible, euint8 x, euint8 y) = EncryptedVisibility.maskEnemy(
                arena.x[index], arena.y[index], arena.x[enemy], arena.y[enemy]
            );
            visible = FHE.and(visible, FHE.and(FHE.gt(arena.hp[index], 0), FHE.gt(arena.hp[enemy], 0)));
            x = FHE.select(visible, x, FHE.asEuint8(255));
            y = FHE.select(visible, y, FHE.asEuint8(255));
            snapshot.enemyVisible[slot] = visible;
            snapshot.enemyXOr255[slot] = x;
            snapshot.enemyYOr255[slot] = y;
            FHE.allowThis(visible);
            FHE.allow(visible, player);
            _grant(x, player);
            _grant(y, player);
            ++slot;
        }
        arena.viewPrepared[index] = true;
        ++arena.preparedCount;
        emit ViewPrepared(id, index);
        if (arena.preparedCount == PLAYER_COUNT) {
            arena.phase = Phase.Planning;
            if (arena.round == 0) arena.round = 1;
            arena.planningDeadline = block.timestamp + PLANNING_WINDOW;
            arena.lastTransition = block.timestamp;
            emit PlanningOpened(id, arena.planningDeadline);
        }
    }

    function submitAction(uint256 id, uint256 expectedRound, externalEuint8 action, bytes calldata inputProof) external {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.Planning) revert InvalidPhase();
        if (block.timestamp >= arena.planningDeadline) revert Deadline();
        if (expectedRound != arena.round) revert WrongRound();
        for (uint8 i; i < PLAYER_COUNT; ++i) {
            if (arena.players[i].player != msg.sender) continue;
            if (arena.submitted[i]) revert AlreadySubmitted();
            euint8 raw = FHE.fromExternal(action, inputProof);
            arena.actions[i] = EncryptedActions.normalize(raw);
            FHE.allowThis(arena.actions[i]);
            arena.submitted[i] = true;
            emit ActionSubmitted(id, arena.round, i);
            return;
        }
        revert NotEntitled();
    }

    function getPlanningState(uint256 id) external view returns (uint256 round, uint256 deadline, bool[6] memory submitted) {
        Arena storage arena = _arena(id);
        return (arena.round, arena.planningDeadline, arena.submitted);
    }

    function resolveRound(uint256 id, uint256 expectedRound) external {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.Planning) revert InvalidPhase();
        if (expectedRound != arena.round) revert WrongRound();
        if (block.timestamp < arena.planningDeadline) {
            for (uint8 i; i < PLAYER_COUNT; ++i) {
                if (!arena.submitted[i]) revert NotReady();
            }
        }
        for (uint8 i; i < PLAYER_COUNT; ++i) {
            if (!arena.submitted[i]) {
                arena.actions[i] = arena.waitAction;
            }
        }
        arena.hpBeforeDamage = arena.hp;
        Transcript storage transcript = transcripts[id][arena.round];
        transcript.exists = true;
        transcript.preX = arena.x;
        transcript.preY = arena.y;
        transcript.preHP = arena.hp;
        transcript.actions = arena.actions;
        delete arena.stageDone;
        arena.stageCount = 0;
        _transition(arena, Phase.ResolvingMoves);
        emit ResolutionStage(id, arena.round, arena.phase);
    }

    function resolveMove(uint256 id, uint256 expectedRound, uint8 index) external {
        Arena storage arena = _stage(id, expectedRound, index, Phase.ResolvingMoves);
        (euint8 x, euint8 y) = EncryptedActions.move(arena.x[index], arena.y[index], arena.actions[index]);
        ebool alive = FHE.gt(arena.hpBeforeDamage[index], 0);
        arena.x[index] = FHE.select(alive, x, arena.x[index]);
        arena.y[index] = FHE.select(alive, y, arena.y[index]);
        FHE.allowThis(arena.x[index]);
        FHE.allowThis(arena.y[index]);
        arena.stageDone[index] = true;
        ++arena.stageCount;
        if (arena.stageCount == PLAYER_COUNT) {
            delete arena.stageDone;
            arena.stageCount = 0;
            _transition(arena, Phase.ResolvingDamage);
            emit ResolutionStage(id, arena.round, arena.phase);
        }
    }

    function resolveDamage(uint256 id, uint256 expectedRound, uint8 index) external {
        Arena storage arena = _stage(id, expectedRound, index, Phase.ResolvingDamage);
        euint8 incoming = FHE.asEuint8(0);
        for (uint8 attacker; attacker < PLAYER_COUNT; ++attacker) {
            if (attacker == index) continue;
            incoming = FHE.add(incoming, EncryptedCombat.hit(
                arena.x[attacker], arena.y[attacker], arena.hpBeforeDamage[attacker], arena.actions[attacker],
                arena.x[index], arena.y[index], arena.hpBeforeDamage[index]
            ));
        }
        arena.hp[index] = EncryptedCombat.applyDamage(arena.hpBeforeDamage[index], incoming, arena.round);
        FHE.allowThis(arena.hp[index]);
        arena.stageDone[index] = true;
        ++arena.stageCount;
        if (arena.stageCount == PLAYER_COUNT) {
            arena.outcome = EncryptedCombat.outcome(arena.hp);
            FHE.allowThis(arena.outcome);
            FHE.makePubliclyDecryptable(arena.outcome);
            Transcript storage transcript = transcripts[id][arena.round];
            transcript.postX = arena.x;
            transcript.postY = arena.y;
            transcript.postHP = arena.hp;
            transcript.outcome = arena.outcome;
            transcript.complete = true;
            _transition(arena, Phase.AwaitingOutcome);
            emit ResolutionStage(id, arena.round, arena.phase);
        }
    }

    function _stage(uint256 id, uint256 expectedRound, uint8 index, Phase phase) private view returns (Arena storage arena) {
        arena = _arena(id);
        if (arena.phase != phase) revert InvalidPhase();
        if (arena.round != expectedRound) revert WrongRound();
        if (index >= PLAYER_COUNT) revert InvalidSeat();
        if (arena.stageDone[index]) revert AlreadyResolved();
    }

    function _transition(Arena storage arena, Phase phase) private {
        arena.phase = phase;
        arena.lastTransition = block.timestamp;
    }

    function getResolutionState(uint256 id) external view returns (uint8 completed, bool[6] memory done) {
        Arena storage arena = _arena(id);
        return (arena.stageCount, arena.stageDone);
    }

    function getOutcomeHandle(uint256 id) external view returns (euint8) {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.AwaitingOutcome) revert InvalidPhase();
        return arena.outcome;
    }

    function finalizeRound(uint256 id, uint256 expectedRound, uint8 outcome, bytes calldata proof) external {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.AwaitingOutcome) revert InvalidPhase();
        if (expectedRound != arena.round) revert WrongRound();
        if (outcome > 7) revert InvalidOutcome();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint8.unwrap(arena.outcome);
        FHE.checkSignatures(handles, abi.encode(outcome), proof);
        arena.result = outcome;
        transcripts[id][arena.round].finalized = true;
        emit OutcomeFinalized(id, arena.round, outcome);
        if (outcome == 0) {
            ++arena.round;
            delete arena.submitted;
            delete arena.viewPrepared;
            arena.preparedCount = 0;
            arena.planningDeadline = 0;
            _transition(arena, Phase.PreparingViews);
        } else {
            _transition(arena, outcome == 7 ? Phase.Draw : Phase.Finished);
        }
    }

    function getResult(uint256 id) external view returns (uint8 outcome, bool prizeClaimed) {
        Arena storage arena = _arena(id);
        return (arena.result, arena.prizeClaimed);
    }

    function claimPrize(uint256 id) external nonReentrant {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.Finished) revert InvalidPhase();
        if (arena.prizeClaimed || arena.players[arena.result - 1].player != msg.sender) revert NotEntitled();
        arena.prizeClaimed = true;
        euint64 pot = FHE.asEuint64(0);
        for (uint8 i; i < PLAYER_COUNT; ++i) pot = FHE.add(pot, arena.players[i].receipt);
        FHE.allowTransient(pot, address(token));
        token.confidentialTransfer(msg.sender, pot);
        emit PrizeClaimed(id, msg.sender);
    }

    function _captureCancellation(uint256 id, Arena storage arena) private {
        Phase phase = arena.phase;
        if (phase != Phase.Planning && phase != Phase.ResolvingMoves && phase != Phase.ResolvingDamage) return;
        Transcript storage transcript = transcripts[id][arena.round];
        if (phase == Phase.Planning) {
            transcript.exists = true;
            transcript.preX = arena.x;
            transcript.preY = arena.y;
            transcript.preHP = arena.hp;
            for (uint8 i; i < PLAYER_COUNT; ++i) {
                transcript.actions[i] = arena.submitted[i] ? arena.actions[i] : arena.waitAction;
            }
        } else {
            for (uint8 i; i < PLAYER_COUNT; ++i) {
                if (arena.stageDone[i]) transcript.resolvedMask |= uint8(1 << i);
            }
        }
        transcript.postX = arena.x;
        transcript.postY = arena.y;
        transcript.postHP = arena.hp;
        transcript.abortedPhase = uint8(phase);
    }

    function _terminalArena(uint256 id) private view returns (Arena storage arena) {
        arena = _arena(id);
        if (arena.phase != Phase.Cancelled && arena.phase != Phase.Finished && arena.phase != Phase.Draw) revert InvalidPhase();
    }

    function getReplayStatus(uint256 id) external view returns (Phase phase, uint256 round, uint8 result, bool hasInitial) {
        Arena storage arena = _terminalArena(id);
        return (arena.phase, arena.round, arena.result, transcripts[id][0].exists);
    }

    function getTranscriptInfo(uint256 id, uint256 round) external view returns (
        bool exists, bool complete, bool finalized, uint256 handleCount, uint64 revealedMask, uint8 abortedPhase, uint8 resolvedMask
    ) {
        _terminalArena(id);
        Transcript storage transcript = transcripts[id][round];
        return (transcript.exists, transcript.complete, transcript.finalized,
            _handleCount(transcript, round), transcript.revealedMask, transcript.abortedPhase, transcript.resolvedMask);
    }

    function _handleCount(Transcript storage transcript, uint256 round) private view returns (uint8) {
        if (!transcript.exists) return 0;
        if (round == 0) return 18;
        return transcript.complete ? 43 : 42;
    }

    function _replayRange(uint256 id, uint256 round, uint8 start, uint8 count) private view returns (Transcript storage transcript) {
        _terminalArena(id);
        transcript = transcripts[id][round];
        if (!transcript.exists) revert NoTranscript();
        if (count == 0 || count > MAX_REPLAY_BATCH || uint256(start) + count > _handleCount(transcript, round)) revert ReplayBounds();
    }

    function _triple(euint8[6] storage x, euint8[6] storage y, euint8[6] storage hp, uint8 slot) private view returns (bytes32) {
        uint8 index = slot / 3;
        if (slot % 3 == 0) return euint8.unwrap(x[index]);
        if (slot % 3 == 1) return euint8.unwrap(y[index]);
        return euint8.unwrap(hp[index]);
    }

    function _replayHandle(Transcript storage transcript, uint256 round, uint8 slot) private view returns (bytes32) {
        if (round == 0) return _triple(transcript.postX, transcript.postY, transcript.postHP, slot);
        if (slot < 18) return _triple(transcript.preX, transcript.preY, transcript.preHP, slot);
        if (slot < 24) return euint8.unwrap(transcript.actions[slot - 18]);
        if (slot < 42) return _triple(transcript.postX, transcript.postY, transcript.postHP, slot - 24);
        return euint8.unwrap(transcript.outcome);
    }

    function getReplayHandles(uint256 id, uint256 round, uint8 start, uint8 count) public view returns (bytes32[] memory handles) {
        Transcript storage transcript = _replayRange(id, round, start, count);
        handles = new bytes32[](count);
        for (uint8 i; i < count; ++i) handles[i] = _replayHandle(transcript, round, start + i);
    }

    function _batchMask(uint8 start, uint8 count) private pure returns (uint64) {
        return ((uint64(1) << count) - 1) << start;
    }

    function requestReplayReveal(uint256 id, uint256 round, uint8 start, uint8 count) external {
        Transcript storage transcript = _replayRange(id, round, start, count);
        uint64 mask = _batchMask(start, count);
        uint64 unrevealed = mask & ~transcript.revealedMask;
        if (unrevealed == 0) revert AlreadyRevealed();
        transcript.revealedMask |= mask;
        for (uint8 i; i < count; ++i) {
            if ((unrevealed & (uint64(1) << (start + i))) != 0) {
                FHE.makePubliclyDecryptable(euint8.wrap(_replayHandle(transcript, round, start + i)));
            }
        }
        emit ReplayRequested(id, round, start, count);
    }

    function _uniqueReplayHandles(uint256 id, uint256 round, uint8 start, uint8 count) private view returns (bytes32[] memory unique) {
        bytes32[] memory handles = getReplayHandles(id, round, start, count);
        bytes32[12] memory buffer;
        uint8 length;
        for (uint8 i; i < count; ++i) {
            bool found;
            for (uint8 j; j < length; ++j) {
                if (buffer[j] == handles[i]) { found = true; break; }
            }
            if (!found) buffer[length++] = handles[i];
        }
        unique = new bytes32[](length);
        for (uint8 i; i < length; ++i) unique[i] = buffer[i];
    }

    function verifyReplayBatch(uint256 id, uint256 round, uint8 start, uint8 count, bytes calldata cleartexts, bytes calldata proof) external returns (bool) {
        Transcript storage transcript = _replayRange(id, round, start, count);
        uint64 mask = _batchMask(start, count);
        if ((transcript.revealedMask & mask) != mask) revert NotRevealed();
        bytes32[] memory handles = _uniqueReplayHandles(id, round, start, count);
        if (cleartexts.length != handles.length * 32) revert InvalidCleartext();
        FHE.checkSignatures(handles, cleartexts, proof);
        emit ReplayVerified(id, round, start, count, keccak256(cleartexts));
        return true;
    }

    function _grant(euint8 handle, address player) private {
        FHE.allowThis(handle);
        FHE.allow(handle, player);
    }

    function getView(uint256 id) external view returns (View memory snapshot, uint256 round) {
        Arena storage arena = _arena(id);
        if (arena.planningDeadline == 0) revert InvalidPhase();
        for (uint8 i; i < arena.seats; ++i) {
            if (arena.players[i].player == msg.sender) return (arena.views[i], arena.round);
        }
        revert NotEntitled();
    }

    function getViewPreparation(uint256 id) external view returns (uint8 preparedCount, bool[6] memory prepared) {
        Arena storage arena = _arena(id);
        return (arena.preparedCount, arena.viewPrepared);
    }

    /// @notice Compatibility getter for the own portion of the current planning snapshot.
    function getSpawnView(uint256 id) external view returns (euint8 x, euint8 y, euint8 hp) {
        Arena storage arena = _arena(id);
        if (arena.planningDeadline == 0) revert InvalidPhase();
        for (uint8 i; i < arena.seats; ++i) {
            if (arena.players[i].player == msg.sender) {
                View storage snapshot = arena.views[i];
                return (snapshot.ownX, snapshot.ownY, snapshot.ownHP);
            }
        }
        revert NotEntitled();
    }

    function getMatchTiming(uint256 id) external view returns (uint256 planningDeadline, uint256 recoveryDeadline) {
        Arena storage arena = _arena(id);
        return (arena.planningDeadline, arena.lastTransition + INACTIVITY_WINDOW);
    }

    function recoverInactiveArena(uint256 id) external {
        Arena storage arena = _arena(id);
        if (arena.phase == Phase.Cancelled || arena.phase == Phase.Finished || arena.phase == Phase.Draw) revert InvalidPhase();
        if (block.timestamp < arena.lastTransition + INACTIVITY_WINDOW) revert Deadline();
        _captureCancellation(id, arena);
        arena.phase = Phase.Cancelled;
        emit ArenaCancelled(id);
    }

    function cancelExpiredLobby(uint256 id) external {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.Lobby) revert InvalidPhase();
        if (block.timestamp < arena.deadline) revert Deadline();
        arena.phase = Phase.Cancelled;
        emit ArenaCancelled(id);
    }

    function claimRefund(uint256 id) external nonReentrant {
        Arena storage arena = _arena(id);
        if (arena.phase != Phase.Cancelled && arena.phase != Phase.Draw) revert InvalidPhase();
        for (uint8 i; i < arena.seats; ++i) {
            Seat storage seat = arena.players[i];
            if (seat.player != msg.sender) continue;
            if (seat.refunded) revert NotEntitled();
            seat.refunded = true;
            FHE.allowTransient(seat.receipt, address(token));
            token.confidentialTransfer(msg.sender, seat.receipt);
            emit RefundClaimed(id, i);
            return;
        }
        revert NotEntitled();
    }

    function getArena(uint256 id) external view returns (
        Phase phase, uint256 deadline, uint8 seats, address[6] memory players,
        bool[6] memory funded, bool[6] memory confirmed, bool[6] memory refunded
    ) {
        Arena storage arena = _arena(id);
        for (uint8 i; i < PLAYER_COUNT; ++i) {
            players[i] = arena.players[i].player;
            funded[i] = arena.players[i].funded;
            confirmed[i] = arena.players[i].confirmed;
            refunded[i] = arena.players[i].refunded;
        }
        return (arena.phase, arena.deadline, arena.seats, players, funded, confirmed, refunded);
    }

    function getFundingHandle(uint256 id, uint8 index) external view returns (ebool) {
        Arena storage arena = _arena(id);
        if (index >= arena.seats) revert InvalidSeat();
        return arena.players[index].fundingSuccess;
    }

    function _arena(uint256 id) private view returns (Arena storage arena) {
        if (id == 0 || id > arenaCount) revert InvalidArena();
        return arenas[id];
    }
}
