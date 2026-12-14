import { AbiCoder, type BigNumberish } from "ethers";

export const PLAYER_COUNT = 6;
export const INITIAL_HP = 3;
export const MIN_COORD = 0;
export const MAX_COORD = 5;
export const MAX_VALID_ACTION = 5;
export const ATTACK_ACTION = 5;
export const ATTACK_RANGE = 1;
export const MAX_INCOMING_DAMAGE = 5;
export const SUDDEN_DEATH_ROUND = 8;
export const SUDDEN_DEATH_DAMAGE = 1;
export const MAX_REPLAY_ROUND = 10;
export const MAX_REPLAY_BATCH_SIZE = 12;
export const MAX_RESOLVED_MASK = 63;

export const INITIAL_HANDLE_COUNT = 18;
export const ABORTED_HANDLE_COUNT = 42;
export const COMPLETE_HANDLE_COUNT = 43;

export const OUTCOME_ONGOING = 0;
export const OUTCOME_DRAW = 7;

export const REPLAY_PHASE = {
  Lobby: 0,
  Cancelled: 1,
  Planning: 2,
  PreparingViews: 3,
  ResolvingMoves: 4,
  ResolvingDamage: 5,
  AwaitingOutcome: 6,
  Finished: 7,
  Draw: 8,
} as const;

export interface ReplayBatch {
  start: number;
  handles: string[];
  values: number[];
  abiEncodedClearValues: string;
  decryptionProof: string;
}

export interface ReplayRecord {
  round: number;
  batches: ReplayBatch[];
}

export interface ReplayDocument {
  arenaId: string;
  records: ReplayRecord[];
}

export interface ReplayStatus {
  phase: number;
  round: bigint;
  result: number;
  hasInitial: boolean;
}

export interface TranscriptInfo {
  exists: boolean;
  complete: boolean;
  finalized: boolean;
  handleCount: bigint;
  revealedMask: bigint;
  abortedPhase: number;
  resolvedMask: number;
}

export interface ReplayReader {
  getReplayStatus(id: bigint): Promise<ReplayStatus>;
  getTranscriptInfo(id: bigint, round: bigint): Promise<TranscriptInfo>;
  getReplayHandles(id: bigint, round: bigint, start: number, count: number): Promise<readonly string[]>;
  verifyReplayBatch(
    id: bigint,
    round: bigint,
    start: number,
    count: number,
    cleartexts: string,
    proof: string,
  ): Promise<boolean>;
}

export interface ReplayVerificationReport {
  roundsVerified: number;
  proofBatchesVerified: number;
  terminalPhase: number;
  outcome: number;
  abortedRound?: number;
}

export class ReplayVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReplayVerificationError";
  }
}

interface SeatState {
  x: number;
  y: number;
  hp: number;
}

type WorldState = [SeatState, SeatState, SeatState, SeatState, SeatState, SeatState];

const MAX_UINT256 = (1n << 256n) - 1n;
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const NON_EMPTY_HEX_BYTES_RE = /^0x(?:[0-9a-fA-F]{2})+$/;
const DECIMAL_UINT_RE = /^[0-9]+$/;
const HEX_UINT_RE = /^0x[0-9a-fA-F]+$/;

const abiCoder = AbiCoder.defaultAbiCoder();

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new ReplayVerificationError(message);
  }
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function normalizeArenaId(id: BigNumberish): bigint {
  let normalized: bigint;
  if (typeof id === "bigint") {
    normalized = id;
  } else if (typeof id === "number") {
    assert(Number.isSafeInteger(id) && id > 0, `Invalid arenaId: ${String(id)}`);
    normalized = BigInt(id);
  } else if (typeof id === "string") {
    assert(id.length <= 78, "arenaId exceeds bounded uint256 representation");
    assert(
      DECIMAL_UINT_RE.test(id) || HEX_UINT_RE.test(id),
      `Invalid arenaId format: ${JSON.stringify(id)}`,
    );
    normalized = BigInt(id);
  } else {
    throw new ReplayVerificationError("Invalid arenaId type");
  }
  assert(normalized > 0n && normalized <= MAX_UINT256, `arenaId out of uint256 range: ${normalized.toString()}`);
  return normalized;
}

function assertValidReader(reader: ReplayReader): void {
  assert(isRecordObject(reader), "ReplayReader must be an object");
  assert(typeof reader.getReplayStatus === "function", "ReplayReader.getReplayStatus must be a function");
  assert(typeof reader.getTranscriptInfo === "function", "ReplayReader.getTranscriptInfo must be a function");
  assert(typeof reader.getReplayHandles === "function", "ReplayReader.getReplayHandles must be a function");
  assert(typeof reader.verifyReplayBatch === "function", "ReplayReader.verifyReplayBatch must be a function");
}

function validateReplayStatus(status: ReplayStatus): {
  phase: number;
  round: number;
  result: number;
  hasInitial: boolean;
} {
  assert(isRecordObject(status), "getReplayStatus returned invalid object");
  assert(
    status.phase === REPLAY_PHASE.Cancelled ||
      status.phase === REPLAY_PHASE.Finished ||
      status.phase === REPLAY_PHASE.Draw,
    `Replay verification requires a terminal phase (1=Cancelled, 7=Finished, 8=Draw); got ${String(status.phase)}`,
  );
  assert(
    typeof status.round === "bigint" && status.round >= 0n && status.round <= BigInt(MAX_REPLAY_ROUND),
    `Invalid terminal round: ${String(status.round)}`,
  );
  assert(typeof status.hasInitial === "boolean", "status.hasInitial must be a boolean");
  assert(isSafeIntInRange(status.result, 0, OUTCOME_DRAW), `Invalid status.result: ${String(status.result)}`);

  const round = Number(status.round);
  if (status.phase === REPLAY_PHASE.Finished) {
    assert(status.hasInitial, "Finished arena must have initial spawn transcript");
    assert(round >= 1, "Finished arena must have round >= 1");
    assert(
      status.result >= 1 && status.result <= PLAYER_COUNT,
      `Finished arena must have winner result 1..6; got ${status.result}`,
    );
  } else if (status.phase === REPLAY_PHASE.Draw) {
    assert(status.hasInitial, "Draw arena must have initial spawn transcript");
    assert(round >= 1, "Draw arena must have round >= 1");
    assert(status.result === OUTCOME_DRAW, `Draw arena must have result 7; got ${status.result}`);
  } else {
    assert(status.result === OUTCOME_ONGOING, `Cancelled arena must have result 0; got ${status.result}`);
    if (!status.hasInitial) {
      assert(round === 0, `Cancelled arena without initial spawn must have round 0; got ${round}`);
    }
  }

  return {
    phase: status.phase,
    round,
    result: status.result,
    hasInitial: status.hasInitial,
  };
}

function validateTranscriptInfoShape(round: number, info: TranscriptInfo): void {
  assert(isRecordObject(info), `getTranscriptInfo(round=${round}) returned invalid object`);
  assert(typeof info.exists === "boolean", `round ${round}: info.exists must be boolean`);
  assert(typeof info.complete === "boolean", `round ${round}: info.complete must be boolean`);
  assert(typeof info.finalized === "boolean", `round ${round}: info.finalized must be boolean`);
  assert(
    typeof info.handleCount === "bigint" && info.handleCount >= 0n,
    `round ${round}: info.handleCount must be a non-negative bigint`,
  );
  assert(
    typeof info.revealedMask === "bigint" && info.revealedMask >= 0n,
    `round ${round}: info.revealedMask must be a non-negative bigint`,
  );
  assert(
    isSafeIntInRange(info.abortedPhase, 0, 255),
    `round ${round}: info.abortedPhase must be uint8; got ${String(info.abortedPhase)}`,
  );
  assert(
    isSafeIntInRange(info.resolvedMask, 0, MAX_RESOLVED_MASK),
    `round ${round}: info.resolvedMask must be 0..${MAX_RESOLVED_MASK}; got ${String(info.resolvedMask)}`,
  );

  if (!info.exists) {
    assert(
      !info.complete &&
        !info.finalized &&
        info.handleCount === 0n &&
        info.revealedMask === 0n &&
        info.abortedPhase === 0 &&
        info.resolvedMask === 0,
      `round ${round}: non-existent transcript has non-zero metadata`,
    );
  }
}

function fullMask(handleCount: number): bigint {
  return (1n << BigInt(handleCount)) - 1n;
}

function indexDocumentRecords(document: ReplayDocument, maxRound: number): Map<number, ReplayRecord> {
  assert(isRecordObject(document), "ReplayDocument must be an object");
  assert(Array.isArray(document.records), "ReplayDocument.records must be an array");

  const byRound = new Map<number, ReplayRecord>();
  let previousRound = -1;
  for (let i = 0; i < document.records.length; i++) {
    const record = document.records[i];
    assert(isRecordObject(record), `records[${i}] must be an object`);
    assert(
      isSafeIntInRange(record.round, 0, MAX_REPLAY_ROUND),
      `records[${i}].round must be an integer 0..${MAX_REPLAY_ROUND}; got ${String(record.round)}`,
    );
    assert(
      record.round <= maxRound,
      `Unexpected extra record for round ${record.round} beyond arena round ${maxRound}`,
    );
    assert(!byRound.has(record.round), `Duplicate replay record for round ${record.round}`);
    assert(record.round > previousRound, `Replay records must be sorted by round; got ${record.round} after ${previousRound}`);
    assert(Array.isArray(record.batches), `round ${record.round}: batches must be an array`);
    byRound.set(record.round, record);
    previousRound = record.round;
  }
  return byRound;
}

async function verifyRecordBatches(
  reader: ReplayReader,
  arenaId: bigint,
  round: number,
  record: ReplayRecord,
  expectedHandleCount: number,
): Promise<{ values: number[]; batchCount: number }> {
  assert(record.batches.length > 0, `round ${round}: batches must not be empty`);

  const verifiedValues: number[] = [];
  let expectedStart = 0;

  for (let batchIndex = 0; batchIndex < record.batches.length; batchIndex++) {
    const batch = record.batches[batchIndex];
    assert(isRecordObject(batch), `round ${round} batch[${batchIndex}]: must be an object`);
    assert(
      isSafeIntInRange(batch.start, 0, expectedHandleCount - 1),
      `round ${round} batch[${batchIndex}]: invalid start ${String(batch.start)}`,
    );
    assert(
      batch.start === expectedStart,
      `round ${round} batch[${batchIndex}]: expected contiguous start ${expectedStart}, got ${batch.start}`,
    );
    assert(Array.isArray(batch.handles), `round ${round} batch[${batchIndex}]: handles must be an array`);
    assert(Array.isArray(batch.values), `round ${round} batch[${batchIndex}]: values must be an array`);

    const count = batch.handles.length;
    assert(
      count >= 1 && count <= MAX_REPLAY_BATCH_SIZE,
      `round ${round} batch[${batchIndex}]: batch length must be 1..${MAX_REPLAY_BATCH_SIZE}, got ${count}`,
    );
    assert(
      batch.values.length === count,
      `round ${round} batch[${batchIndex}]: handles length (${count}) != values length (${batch.values.length})`,
    );
    assert(
      expectedStart + count <= expectedHandleCount,
      `round ${round} batch[${batchIndex}]: range [${expectedStart}, ${expectedStart + count}) exceeds handleCount ${expectedHandleCount}`,
    );

    for (let i = 0; i < count; i++) {
      const handle = batch.handles[i];
      assert(
        typeof handle === "string" && BYTES32_RE.test(handle),
        `round ${round} batch[${batchIndex}]: handle[${i}] is not a valid bytes32 hex string`,
      );
      const value = batch.values[i];
      assert(
        isSafeIntInRange(value, 0, 255),
        `round ${round} batch[${batchIndex}]: value[${i}] must be integer 0..255; got ${String(value)}`,
      );
    }

    assert(
      typeof batch.abiEncodedClearValues === "string" && batch.abiEncodedClearValues.length <= 2 + MAX_REPLAY_BATCH_SIZE * 64 && NON_EMPTY_HEX_BYTES_RE.test(batch.abiEncodedClearValues),
      `round ${round} batch[${batchIndex}]: abiEncodedClearValues must use bounded canonical flat uint8 ABI encoding`,
    );
    // Public-decryption SDK maps are keyed by ciphertext handle. Verify a unique,
    // first-occurrence-ordered proof list, but preserve every transcript slot.
    const valuesByHandle = new Map<string, number>();
    const uniqueValues: number[] = [];
    for (let i = 0; i < count; i++) {
      const handle = batch.handles[i].toLowerCase();
      if (valuesByHandle.has(handle)) {
        assert(valuesByHandle.get(handle) === batch.values[i],
          `round ${round} batch[${batchIndex}]: duplicate handle has inconsistent plaintext values`);
      } else {
        valuesByHandle.set(handle, batch.values[i]);
        uniqueValues.push(batch.values[i]);
      }
    }
    const canonicalEncoded = abiCoder.encode(new Array<string>(uniqueValues.length).fill("uint8"), uniqueValues);
    assert(
      batch.abiEncodedClearValues.toLowerCase() === canonicalEncoded,
      `round ${round} batch[${batchIndex}]: abiEncodedClearValues does not match canonical flat uint8 ABI encoding`,
    );

    assert(
      typeof batch.decryptionProof === "string" && batch.decryptionProof.length <= 65_538 && NON_EMPTY_HEX_BYTES_RE.test(batch.decryptionProof),
      `round ${round} batch[${batchIndex}]: decryptionProof must be non-empty hex bytes`,
    );

    const onChainHandles = await reader.getReplayHandles(arenaId, BigInt(round), batch.start, count);
    assert(
      Array.isArray(onChainHandles) && onChainHandles.length === count,
      `round ${round} batch[${batchIndex}]: reader returned ${Array.isArray(onChainHandles) ? onChainHandles.length : "non-array"} handles, expected ${count}`,
    );
    for (let i = 0; i < count; i++) {
      const onChainHandle = onChainHandles[i];
      assert(
        typeof onChainHandle === "string" && BYTES32_RE.test(onChainHandle),
        `round ${round} batch[${batchIndex}]: on-chain handle[${i}] is not valid bytes32`,
      );
      assert(
        batch.handles[i].toLowerCase() === onChainHandle.toLowerCase(),
        `round ${round} batch[${batchIndex}]: handle[${i}] mismatch against on-chain transcript handle`,
      );
    }

    const proofValid = await reader.verifyReplayBatch(
      arenaId,
      BigInt(round),
      batch.start,
      count,
      canonicalEncoded,
      batch.decryptionProof,
    );
    assert(
      proofValid === true,
      `round ${round} batch[${batchIndex}]: on-chain proof verification returned ${String(proofValid)}`,
    );

    for (let i = 0; i < count; i++) {
      verifiedValues.push(batch.values[i]);
    }
    expectedStart += count;
  }

  assert(
    expectedStart === expectedHandleCount,
    `round ${round}: batches covered ${expectedStart} handles, expected ${expectedHandleCount}`,
  );

  return { values: verifiedValues, batchCount: record.batches.length };
}

function parseTriples(values: readonly number[], offset: number): WorldState {
  const seats: SeatState[] = [];
  for (let seat = 0; seat < PLAYER_COUNT; seat++) {
    const base = offset + seat * 3;
    seats.push({
      x: values[base],
      y: values[base + 1],
      hp: values[base + 2],
    });
  }
  return seats as WorldState;
}

function validateInitialSpawns(state: WorldState): void {
  for (let seat = 0; seat < PLAYER_COUNT; seat++) {
    const { x, y, hp } = state[seat];
    const column = seat % 3;
    const minX = column * 2;
    const maxX = minX + 1;
    const minY = seat < 3 ? 0 : 4;
    const maxY = seat < 3 ? 3 : 5;

    assert(
      x >= minX && x <= maxX,
      `round 0 seat ${seat}: spawn x=${x} outside allowed column [${minX}..${maxX}]`,
    );
    assert(
      y >= minY && y <= maxY,
      `round 0 seat ${seat}: spawn y=${y} outside allowed half [${minY}..${maxY}]`,
    );
    assert(hp === INITIAL_HP, `round 0 seat ${seat}: initial hp must be ${INITIAL_HP}, got ${hp}`);
  }
}

function assertWorldStatesEqual(label: string, actual: WorldState, expected: WorldState): void {
  for (let seat = 0; seat < PLAYER_COUNT; seat++) {
    const a = actual[seat];
    const e = expected[seat];
    assert(
      a.x === e.x && a.y === e.y && a.hp === e.hp,
      `${label} seat ${seat}: expected (${e.x},${e.y},${e.hp}), got (${a.x},${a.y},${a.hp})`,
    );
  }
}

function validateActions(round: number, actions: readonly number[]): void {
  assert(actions.length === PLAYER_COUNT, `round ${round}: expected ${PLAYER_COUNT} actions`);
  for (let seat = 0; seat < PLAYER_COUNT; seat++) {
    const action = actions[seat];
    assert(
      isSafeIntInRange(action, 0, MAX_VALID_ACTION),
      `round ${round} seat ${seat}: invalid stored action ${action} (expected normalized 0..${MAX_VALID_ACTION})`,
    );
  }
}

function computeMovedCoords(pre: WorldState, actions: readonly number[]): Array<{ x: number; y: number }> {
  const moved: Array<{ x: number; y: number }> = [];
  for (let seat = 0; seat < PLAYER_COUNT; seat++) {
    const { x, y, hp } = pre[seat];
    if (hp === 0) {
      moved.push({ x, y });
      continue;
    }
    const action = actions[seat];
    let nx = x;
    let ny = y;
    if (action === 1) {
      ny = y > MIN_COORD ? y - 1 : MIN_COORD;
    } else if (action === 2) {
      nx = x < MAX_COORD ? x + 1 : MAX_COORD;
    } else if (action === 3) {
      ny = y < MAX_COORD ? y + 1 : MAX_COORD;
    } else if (action === 4) {
      nx = x > MIN_COORD ? x - 1 : MIN_COORD;
    }
    moved.push({ x: nx, y: ny });
  }
  return moved;
}

function computePostHP(
  pre: WorldState,
  moved: ReadonlyArray<{ x: number; y: number }>,
  actions: readonly number[],
  round: number,
): number[] {
  const postHP: number[] = [];
  for (let target = 0; target < PLAYER_COUNT; target++) {
    const targetPreHP = pre[target].hp;
    let incoming = 0;
    if (targetPreHP > 0) {
      for (let attacker = 0; attacker < PLAYER_COUNT; attacker++) {
        if (attacker === target) continue;
        if (pre[attacker].hp === 0 || actions[attacker] !== ATTACK_ACTION) continue;
        const dist =
          Math.abs(moved[attacker].x - moved[target].x) + Math.abs(moved[attacker].y - moved[target].y);
        if (dist <= ATTACK_RANGE) {
          incoming += 1;
        }
      }
    }
    const cappedIncoming = Math.min(incoming, MAX_INCOMING_DAMAGE);
    const afterCombat = Math.max(0, targetPreHP - cappedIncoming);
    const afterSuddenDeath =
      round >= SUDDEN_DEATH_ROUND ? Math.max(0, afterCombat - SUDDEN_DEATH_DAMAGE) : afterCombat;
    postHP.push(afterSuddenDeath);
  }
  return postHP;
}

function computeOutcome(hp: readonly number[]): number {
  let aliveCount = 0;
  let survivor = 0;
  for (let seat = 0; seat < PLAYER_COUNT; seat++) {
    if (hp[seat] > 0) {
      aliveCount += 1;
      survivor = seat + 1;
    }
  }
  if (aliveCount === 0) return OUTCOME_DRAW;
  if (aliveCount === 1) return survivor;
  return OUTCOME_ONGOING;
}

/**
 * Verifies a postgame replay document for a terminal Ephirum arena built on Zama FHEVM.
 *
 * Every plaintext batch is checked against the caller-bound trusted contract reader
 * (stored ciphertext handles + on-chain decryption proof verification) before deterministic
 * six-player game rules, state continuity, and terminal outcome consistency are checked.
 *
 * `roundsVerified` counts verified gameplay rounds (1..N, excluding round 0 initial spawn).
 */
export async function verifyReplay(
  reader: ReplayReader,
  document: ReplayDocument,
): Promise<ReplayVerificationReport> {
  assertValidReader(reader);
  assert(isRecordObject(document), "ReplayDocument must be an object");

  const arenaId = normalizeArenaId(document.arenaId);
  const rawStatus = await reader.getReplayStatus(arenaId);
  const status = validateReplayStatus(rawStatus);
  const recordsByRound = indexDocumentRecords(document, status.round);

  let proofBatchesVerified = 0;
  let roundsVerified = 0;
  let abortedRound: number | undefined;
  let previousPostState: WorldState | null = null;

  for (let round = 0; round <= status.round; round++) {
    const info = await reader.getTranscriptInfo(arenaId, BigInt(round));
    validateTranscriptInfoShape(round, info);

    const record = recordsByRound.get(round);
    const isLastRound = round === status.round;

    if (round === 0) {
      if (!status.hasInitial) {
        assert(!info.exists, "round 0: transcript exists despite status.hasInitial=false");
        assert(record === undefined, "round 0: unexpected record when lobby was cancelled before spawn");
        continue;
      }

      assert(info.exists, "round 0: initial spawn transcript missing on-chain");
      assert(info.complete, "round 0: initial spawn transcript must be complete");
      assert(
        info.handleCount === BigInt(INITIAL_HANDLE_COUNT),
        `round 0: expected handleCount ${INITIAL_HANDLE_COUNT}, got ${info.handleCount.toString()}`,
      );
      assert(
        info.revealedMask === fullMask(INITIAL_HANDLE_COUNT),
        `round 0: transcript handles not fully revealed (mask=${info.revealedMask.toString()})`,
      );
      assert(info.abortedPhase === 0, `round 0: abortedPhase must be 0, got ${info.abortedPhase}`);
      assert(info.resolvedMask === 0, `round 0: resolvedMask must be 0, got ${info.resolvedMask}`);
      assert(record !== undefined, "round 0: missing initial spawn record in ReplayDocument");

      const { values, batchCount } = await verifyRecordBatches(
        reader,
        arenaId,
        0,
        record,
        INITIAL_HANDLE_COUNT,
      );
      proofBatchesVerified += batchCount;

      const initialState = parseTriples(values, 0);
      validateInitialSpawns(initialState);
      previousPostState = initialState;
      continue;
    }

    assert(previousPostState !== null, `round ${round}: missing prior state from round ${round - 1}`);

    if (!info.exists) {
      assert(
        status.phase === REPLAY_PHASE.Cancelled && isLastRound,
        `round ${round}: missing transcript only allowed on current round of a Cancelled arena`,
      );
      assert(record === undefined, `round ${round}: document contains record for non-existent transcript`);
      continue;
    }

    assert(record !== undefined, `round ${round}: missing record in ReplayDocument`);

    if (info.complete) {
      assert(
        info.handleCount === BigInt(COMPLETE_HANDLE_COUNT),
        `round ${round}: complete record must have handleCount ${COMPLETE_HANDLE_COUNT}, got ${info.handleCount.toString()}`,
      );
      assert(
        info.revealedMask === fullMask(COMPLETE_HANDLE_COUNT),
        `round ${round}: transcript handles not fully revealed (mask=${info.revealedMask.toString()})`,
      );
      assert(info.abortedPhase === 0, `round ${round}: complete record must have abortedPhase 0`);
      assert(info.resolvedMask === 0, `round ${round}: complete record must have resolvedMask 0`);

      if (!isLastRound) {
        assert(info.finalized, `round ${round}: non-terminal complete record must be finalized`);
      } else if (status.phase === REPLAY_PHASE.Cancelled) {
        assert(!info.finalized, `round ${round}: current complete record of Cancelled arena must have finalized=false`);
      } else {
        assert(info.finalized, `round ${round}: terminal record of Finished/Draw arena must be finalized`);
      }

      const { values, batchCount } = await verifyRecordBatches(
        reader,
        arenaId,
        round,
        record,
        COMPLETE_HANDLE_COUNT,
      );
      proofBatchesVerified += batchCount;

      const pre = parseTriples(values, 0);
      const actions = values.slice(18, 24);
      const post = parseTriples(values, 24);
      const recordedOutcome = values[42];

      assertWorldStatesEqual(`round ${round} pre-state`, pre, previousPostState);
      validateActions(round, actions);

      const moved = computeMovedCoords(pre, actions);
      const expectedPostHP = computePostHP(pre, moved, actions, round);
      const expectedPost: WorldState = moved.map((coord, seat) => ({
        x: coord.x,
        y: coord.y,
        hp: expectedPostHP[seat],
      })) as WorldState;

      assertWorldStatesEqual(`round ${round} post-state`, post, expectedPost);

      const expectedOutcome = computeOutcome(expectedPostHP);
      assert(
        recordedOutcome === expectedOutcome,
        `round ${round}: outcome mismatch (expected ${expectedOutcome}, got ${recordedOutcome})`,
      );

      if (!isLastRound) {
        assert(
          recordedOutcome === OUTCOME_ONGOING,
          `round ${round}: non-terminal round produced terminal outcome ${recordedOutcome}`,
        );
      } else if (status.phase === REPLAY_PHASE.Finished) {
        assert(
          recordedOutcome >= 1 && recordedOutcome <= PLAYER_COUNT && recordedOutcome === status.result,
          `round ${round}: Finished outcome ${recordedOutcome} does not match status.result ${status.result}`,
        );
      } else if (status.phase === REPLAY_PHASE.Draw) {
        assert(
          recordedOutcome === OUTCOME_DRAW && recordedOutcome === status.result,
          `round ${round}: Draw outcome ${recordedOutcome} does not match status.result ${status.result}`,
        );
      }

      previousPostState = post;
      roundsVerified += 1;
      continue;
    }

    // Aborted partial record (complete === false).
    assert(
      status.phase === REPLAY_PHASE.Cancelled && isLastRound,
      `round ${round}: aborted record is only allowed on the current round of a Cancelled arena`,
    );
    assert(!info.finalized, `round ${round}: aborted record must have finalized=false`);
    assert(
      info.handleCount === BigInt(ABORTED_HANDLE_COUNT),
      `round ${round}: aborted record must have handleCount ${ABORTED_HANDLE_COUNT}, got ${info.handleCount.toString()}`,
    );
    assert(
      info.revealedMask === fullMask(ABORTED_HANDLE_COUNT),
      `round ${round}: aborted transcript handles not fully revealed (mask=${info.revealedMask.toString()})`,
    );
    assert(
      info.abortedPhase === REPLAY_PHASE.Planning ||
        info.abortedPhase === REPLAY_PHASE.ResolvingMoves ||
        info.abortedPhase === REPLAY_PHASE.ResolvingDamage,
      `round ${round}: invalid abortedPhase ${info.abortedPhase} (expected 2=Planning, 4=ResolvingMoves, or 5=ResolvingDamage)`,
    );

    const { values, batchCount } = await verifyRecordBatches(
      reader,
      arenaId,
      round,
      record,
      ABORTED_HANDLE_COUNT,
    );
    proofBatchesVerified += batchCount;

    const pre = parseTriples(values, 0);
    const actions = values.slice(18, 24);
    const post = parseTriples(values, 24);

    assertWorldStatesEqual(`round ${round} aborted pre-state`, pre, previousPostState);
    validateActions(round, actions);

    let expectedPost: WorldState;
    if (info.abortedPhase === REPLAY_PHASE.Planning) {
      expectedPost = pre;
    } else if (info.abortedPhase === REPLAY_PHASE.ResolvingMoves) {
      const moved = computeMovedCoords(pre, actions);
      expectedPost = pre.map((seatState, seat) => {
        const resolved = ((info.resolvedMask >> seat) & 1) === 1;
        return {
          x: resolved ? moved[seat].x : seatState.x,
          y: resolved ? moved[seat].y : seatState.y,
          hp: seatState.hp,
        };
      }) as WorldState;
    } else {
      const moved = computeMovedCoords(pre, actions);
      const damagedHP = computePostHP(pre, moved, actions, round);
      expectedPost = moved.map((coord, seat) => {
        const resolved = ((info.resolvedMask >> seat) & 1) === 1;
        return {
          x: coord.x,
          y: coord.y,
          hp: resolved ? damagedHP[seat] : pre[seat].hp,
        };
      }) as WorldState;
    }

    assertWorldStatesEqual(`round ${round} aborted post-state`, post, expectedPost);

    abortedRound = round;
    roundsVerified += 1;
  }

  const report: ReplayVerificationReport = {
    roundsVerified,
    proofBatchesVerified,
    terminalPhase: status.phase,
    outcome: status.result,
  };
  if (abortedRound !== undefined) {
    report.abortedRound = abortedRound;
  }
  return report;
}
