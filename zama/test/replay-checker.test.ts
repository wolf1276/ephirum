import { expect } from "chai";
import { AbiCoder, keccak256, toUtf8Bytes } from "ethers";
import {
  REPLAY_PHASE,
  ReplayBatch,
  ReplayDocument,
  ReplayReader,
  ReplayRecord,
  ReplayStatus,
  ReplayVerificationError,
  TranscriptInfo,
  verifyReplay,
} from "../lib/replay";

const abiCoder = AbiCoder.defaultAbiCoder();

type Triple = [number, number, number];

const LEGIT_WINNER_SPAWNS: Triple[] = [
  [1, 3, 3],
  [2, 3, 3],
  [4, 3, 3],
  [1, 4, 3],
  [2, 4, 3],
  [4, 4, 3],
];

const LEGIT_WINNER_ACTIONS: number[][] = [
  [2, 0, 4, 1, 1, 4],
  [0, 0, 4, 2, 0, 1],
  [5, 0, 0, 0, 0, 0],
  [5, 0, 0, 0, 0, 0],
  [5, 0, 0, 0, 0, 0],
];

function fullMask(count: number): bigint {
  return (1n << BigInt(count)) - 1n;
}

function flattenTriples(triples: readonly Triple[]): number[] {
  const out: number[] = [];
  for (const [x, y, hp] of triples) out.push(x, y, hp);
  return out;
}

function makeHandle(arenaId: bigint, round: number, slot: number): string {
  return keccak256(toUtf8Bytes(`ephirum-zama-mock-handle:${arenaId}:${round}:${slot}`));
}

function makeMockProof(
  arenaId: bigint,
  round: number,
  start: number,
  handles: readonly string[],
  cleartexts: string,
): string {
  return keccak256(
    toUtf8Bytes(`mock-proof:${arenaId}:${round}:${start}:${handles.join(",")}:${cleartexts.toLowerCase()}`),
  );
}

function chunkValuesIntoBatches(
  arenaId: bigint,
  round: number,
  values: readonly number[],
  batchSize = 12,
): { handles: string[]; batches: ReplayBatch[] } {
  const handles = values.map((_, slot) => makeHandle(arenaId, round, slot));
  const batches: ReplayBatch[] = [];
  for (let start = 0; start < values.length; start += batchSize) {
    const sliceValues = values.slice(start, start + batchSize);
    const sliceHandles = handles.slice(start, start + batchSize);
    const abiEncodedClearValues = abiCoder.encode(new Array<string>(sliceValues.length).fill("uint8"), sliceValues);
    const decryptionProof = makeMockProof(arenaId, round, start, sliceHandles, abiEncodedClearValues);
    batches.push({
      start,
      handles: sliceHandles,
      values: sliceValues,
      abiEncodedClearValues,
      decryptionProof,
    });
  }
  return { handles, batches };
}

function stepMove(pre: readonly Triple[], actions: readonly number[]): Array<[number, number]> {
  return pre.map(([x, y, hp], seat) => {
    if (hp === 0) return [x, y];
    const action = actions[seat];
    if (action === 1) return [x, y > 0 ? y - 1 : 0];
    if (action === 2) return [x < 5 ? x + 1 : 5, y];
    if (action === 3) return [x, y < 5 ? y + 1 : 5];
    if (action === 4) return [x > 0 ? x - 1 : 0, y];
    return [x, y];
  });
}

function stepDamage(
  pre: readonly Triple[],
  moved: ReadonlyArray<[number, number]>,
  actions: readonly number[],
  round: number,
): number[] {
  return pre.map(([, , targetHP], target) => {
    let incoming = 0;
    if (targetHP > 0) {
      for (let attacker = 0; attacker < 6; attacker++) {
        if (attacker === target) continue;
        if (pre[attacker][2] === 0 || actions[attacker] !== 5) continue;
        const dist =
          Math.abs(moved[attacker][0] - moved[target][0]) + Math.abs(moved[attacker][1] - moved[target][1]);
        if (dist <= 1) incoming += 1;
      }
    }
    const afterCombat = Math.max(0, targetHP - Math.min(incoming, 5));
    return round >= 8 ? Math.max(0, afterCombat - 1) : afterCombat;
  });
}

function stepOutcome(hp: readonly number[]): number {
  let alive = 0;
  let survivor = 0;
  for (let i = 0; i < 6; i++) {
    if (hp[i] > 0) {
      alive += 1;
      survivor = i + 1;
    }
  }
  if (alive === 0) return 7;
  if (alive === 1) return survivor;
  return 0;
}

interface StoredMockRound {
  info: TranscriptInfo;
  handles: string[];
  values: number[];
}

class MockReplayReader implements ReplayReader {
  public verifyCalls = 0;
  public handleCalls = 0;
  public failVerifyAtCall?: number;
  public throwVerifyAtCall?: number;

  constructor(
    public readonly expectedArenaId: bigint,
    public status: ReplayStatus,
    public rounds: Map<number, StoredMockRound>,
  ) {}

  async getReplayStatus(id: bigint): Promise<ReplayStatus> {
    if (id !== this.expectedArenaId) {
      throw new Error(`MockReplayReader: unknown arenaId ${id.toString()}`);
    }
    return { ...this.status };
  }

  async getTranscriptInfo(id: bigint, round: bigint): Promise<TranscriptInfo> {
    if (id !== this.expectedArenaId) {
      throw new Error(`MockReplayReader: unknown arenaId ${id.toString()}`);
    }
    const stored = this.rounds.get(Number(round));
    if (!stored) {
      return {
        exists: false,
        complete: false,
        finalized: false,
        handleCount: 0n,
        revealedMask: 0n,
        abortedPhase: 0,
        resolvedMask: 0,
      };
    }
    return { ...stored.info };
  }

  async getReplayHandles(id: bigint, round: bigint, start: number, count: number): Promise<readonly string[]> {
    if (id !== this.expectedArenaId) {
      throw new Error(`MockReplayReader: unknown arenaId ${id.toString()}`);
    }
    this.handleCalls += 1;
    const stored = this.rounds.get(Number(round));
    if (!stored) {
      throw new Error(`MockReplayReader: missing round ${round.toString()}`);
    }
    return stored.handles.slice(start, start + count);
  }

  async verifyReplayBatch(
    id: bigint,
    round: bigint,
    start: number,
    count: number,
    cleartexts: string,
    proof: string,
  ): Promise<boolean> {
    if (id !== this.expectedArenaId) {
      throw new Error(`MockReplayReader: unknown arenaId ${id.toString()}`);
    }
    this.verifyCalls += 1;
    if (this.throwVerifyAtCall === this.verifyCalls) {
      throw new Error("Mock RPC verifier unavailable");
    }
    if (this.failVerifyAtCall === this.verifyCalls) {
      return false;
    }
    const stored = this.rounds.get(Number(round));
    if (!stored) return false;
    const sliceHandles = stored.handles.slice(start, start + count);
    const sliceValues = stored.values.slice(start, start + count);
    if (sliceHandles.length !== count) return false;
    const expectedCleartexts = abiCoder.encode(new Array<string>(count).fill("uint8"), sliceValues);
    const expectedProof = makeMockProof(id, Number(round), start, sliceHandles, expectedCleartexts);
    return (
      cleartexts.toLowerCase() === expectedCleartexts &&
      proof.toLowerCase() === expectedProof.toLowerCase()
    );
  }
}

function buildCompleteMatchFixture(
  arenaId: bigint,
  spawns: readonly Triple[],
  roundActions: readonly number[][],
  batchSize = 12,
): { reader: MockReplayReader; document: ReplayDocument } {
  const rounds = new Map<number, StoredMockRound>();
  const records: ReplayRecord[] = [];

  const spawnValues = flattenTriples(spawns);
  const spawnChunked = chunkValuesIntoBatches(arenaId, 0, spawnValues, batchSize);
  rounds.set(0, {
    info: {
      exists: true,
      complete: true,
      finalized: true,
      handleCount: 18n,
      revealedMask: fullMask(18),
      abortedPhase: 0,
      resolvedMask: 0,
    },
    handles: spawnChunked.handles,
    values: spawnValues,
  });
  records.push({ round: 0, batches: spawnChunked.batches });

  let state: Triple[] = spawns.map(([x, y, hp]) => [x, y, hp]);
  let lastOutcome = 0;

  for (let i = 0; i < roundActions.length; i++) {
    const round = i + 1;
    const actions = roundActions[i];
    const moved = stepMove(state, actions);
    const nextHP = stepDamage(state, moved, actions, round);
    const post: Triple[] = moved.map(([x, y], seat) => [x, y, nextHP[seat]]);
    const outcome = stepOutcome(nextHP);
    lastOutcome = outcome;

    const values = [...flattenTriples(state), ...actions, ...flattenTriples(post), outcome];
    const chunked = chunkValuesIntoBatches(arenaId, round, values, batchSize);

    rounds.set(round, {
      info: {
        exists: true,
        complete: true,
        finalized: true,
        handleCount: 43n,
        revealedMask: fullMask(43),
        abortedPhase: 0,
        resolvedMask: 0,
      },
      handles: chunked.handles,
      values,
    });
    records.push({ round, batches: chunked.batches });
    state = post;
  }

  const phase =
    lastOutcome === 7 ? REPLAY_PHASE.Draw : lastOutcome >= 1 ? REPLAY_PHASE.Finished : REPLAY_PHASE.Cancelled;

  const reader = new MockReplayReader(
    arenaId,
    {
      phase,
      round: BigInt(roundActions.length),
      result: lastOutcome,
      hasInitial: true,
    },
    rounds,
  );
  return {
    reader,
    document: {
      arenaId: arenaId.toString(),
      records,
    },
  };
}

function replaceRoundValuesInMock(
  reader: MockReplayReader,
  document: ReplayDocument,
  round: number,
  newValues: number[],
  batchSize = 12,
): void {
  const arenaId = BigInt(document.arenaId);
  const stored = reader.rounds.get(round);
  if (!stored) throw new Error(`missing round ${round}`);
  const chunked = chunkValuesIntoBatches(arenaId, round, newValues, batchSize);
  stored.handles = chunked.handles;
  stored.values = newValues;
  stored.info.handleCount = BigInt(newValues.length);
  stored.info.revealedMask = fullMask(newValues.length);
  const record = document.records.find((r) => r.round === round);
  if (!record) throw new Error(`missing document record ${round}`);
  record.batches = chunked.batches;
}

async function expectReplayReject(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught, "expected verifyReplay to reject").to.be.an("error");
  expect((caught as Error).message).to.match(pattern);
}

describe("Postgame replay checker (unit proof plumbing with mock ReplayReader — NOT real cryptographic FHEVM verification)", function () {
  describe("valid complete matches and deterministic game semantics", function () {
    it("verifies an all-wait 10-round sudden-death draw", async function () {
      const actions = Array.from({ length: 10 }, () => [0, 0, 0, 0, 0, 0]);
      const { reader, document } = buildCompleteMatchFixture(1n, LEGIT_WINNER_SPAWNS, actions, 12);

      const report = await verifyReplay(reader, document);

      expect(report).to.deep.equal({
        roundsVerified: 10,
        proofBatchesVerified: 2 + 10 * 4,
        terminalPhase: REPLAY_PHASE.Draw,
        outcome: 7,
      });
      expect(reader.verifyCalls).to.equal(42);
      expect(reader.handleCalls).to.equal(42);
    });

    it("verifies the 5-round sole-winner fixture with hex arenaId normalization", async function () {
      const { reader, document } = buildCompleteMatchFixture(7n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS, 10);
      document.arenaId = "0x07";
      // Round 0 finalized=false is also valid since startArena does not invoke finalizeRound.
      reader.rounds.get(0)!.info.finalized = false;

      const report = await verifyReplay(reader, document);

      expect(report).to.deep.equal({
        roundsVerified: 5,
        proofBatchesVerified: 2 + 5 * 5,
        terminalPhase: REPLAY_PHASE.Finished,
        outcome: 1,
      });
      expect(reader.verifyCalls).to.equal(27);
    });

    it("enforces simultaneous moves, simultaneous frozen-preHP combat, bounds clamping, and dead-seat immobility", async function () {
      // Spawn seats 0 & 1 near top-left; seats 2,3,4,5 clustered near (3,3)/(4,3)/(3,4) to die first or mutually.
      const spawns: Triple[] = [
        [0, 0, 3], // seat 0: col 0 [0..1], y [0..3]
        [2, 0, 3], // seat 1: col 1 [2..3], y [0..3]
        [5, 0, 3], // seat 2: col 2 [4..7], y [0..3] (corner bounds check)
        [0, 5, 3], // seat 3: col 0 [0..1], y [4..7] (corner bounds check)
        [2, 5, 3], // seat 4: col 1 [2..3], y [4..7]
        [5, 5, 3], // seat 5: col 2 [4..7], y [4..7] (corner bounds check)
      ];
      // Round 1: seat 0 moves west/north clamped at (0,0) via north(1); seat 1 moves west(4) to (1,0) adjacent to seat 0;
      // seat 2 moves east(2) clamped at (7,0); seat 3 moves west(4) clamped at (0,7); seat 4 moves west(4) to (1,7);
      // seat 5 moves south(3) clamped at (7,7).
      // Wait — let's make seat 0 attack on round 1 while seat 1 moves into adjacency on round 1 (proves move-before-attack!).
      const actions: number[][] = [
        [5, 4, 2, 4, 4, 3], // R1: seat 1 moves to (1,0), seat 0 attacks (0,0) -> hits seat 1 (hp 3->2)! bounds clamped on 2,3,5.
        [5, 5, 1, 3, 5, 2], // R2: seat 0 & 1 mutually hit (hp 2 & 1); seat 4 hits seat 3 (hp 3->2); bounds clamped on 2,3,5.
        [5, 5, 0, 0, 5, 0], // R3: seat 0 (2->1), seat 1 (1->0 dies, STILL deals 1 simultaneous damage to seat 0!). seat 3 (2->1).
        [0, 2, 0, 0, 5, 0], // R4: dead seat 1 tries move east(2) -> stays at (1,0)! seat 3 dies (1->0).
        [0, 5, 0, 5, 0, 0], // R5: dead seats 1 & 3 try attacking -> deal 0 damage!
        [0, 0, 0, 0, 0, 0], // R6
        [0, 0, 0, 0, 0, 0], // R7
        [0, 0, 0, 0, 0, 0], // R8: sudden death -> seat 0 dies (1->0); seats 2,4,5 (3->2)
        [0, 0, 0, 0, 0, 0], // R9: sudden death -> seats 2,4,5 (2->1)
        [0, 0, 0, 0, 0, 0], // R10: sudden death -> seats 2,4,5 (1->0) -> Draw
      ];
      const { reader, document } = buildCompleteMatchFixture(42n, spawns, actions, 12);

      const report = await verifyReplay(reader, document);
      expect(report.terminalPhase).to.equal(REPLAY_PHASE.Draw);
      expect(report.outcome).to.equal(7);
      expect(report.roundsVerified).to.equal(10);

      // Verify dead seat moving is rejected even with valid mock proof.
      const deadMove = buildCompleteMatchFixture(42n, spawns, actions, 12);
      const r4Values = [...deadMove.reader.rounds.get(4)!.values];
      // Seat 1 postX is at offset 24 + 1*3 = 27 (should stay 1, tamper to 2 as if dead seat moved east).
      r4Values[27] = 2;
      replaceRoundValuesInMock(deadMove.reader, deadMove.document, 4, r4Values);
      await expectReplayReject(verifyReplay(deadMove.reader, deadMove.document), /round 4 post-state seat 1/);

      // Verify breaking simultaneous combat (omitting dying seat 1's counter-hit on seat 0 in round 3) is rejected.
      const seqCombat = buildCompleteMatchFixture(42n, spawns, actions, 12);
      const r3Values = [...seqCombat.reader.rounds.get(3)!.values];
      // Seat 0 postHP is at offset 24 + 0*3 + 2 = 26 (should be 1, tamper to 2).
      r3Values[26] = 2;
      replaceRoundValuesInMock(seqCombat.reader, seqCombat.document, 3, r3Values);
      await expectReplayReject(verifyReplay(seqCombat.reader, seqCombat.document), /round 3 post-state seat 0/);
    });
  });

  describe("cancelled and aborted arena scenarios", function () {
    it("verifies a lobby-cancelled arena with no initial spawn and empty records", async function () {
      const reader = new MockReplayReader(
        3n,
        { phase: REPLAY_PHASE.Cancelled, round: 0n, result: 0, hasInitial: false },
        new Map(),
      );
      const report = await verifyReplay(reader, { arenaId: "3", records: [] });
      expect(report).to.deep.equal({
        roundsVerified: 0,
        proofBatchesVerified: 0,
        terminalPhase: REPLAY_PHASE.Cancelled,
        outcome: 0,
      });
    });

    it("verifies cancellation after spawn during initial PreparingViews (round 0 only)", async function () {
      const { reader, document } = buildCompleteMatchFixture(4n, LEGIT_WINNER_SPAWNS, [], 12);
      reader.status = { phase: REPLAY_PHASE.Cancelled, round: 0n, result: 0, hasInitial: true };

      const report = await verifyReplay(reader, document);
      expect(report).to.deep.equal({
        roundsVerified: 0,
        proofBatchesVerified: 2,
        terminalPhase: REPLAY_PHASE.Cancelled,
        outcome: 0,
      });
    });

    it("verifies cancellation during Planning/PreparingViews with no current-round record", async function () {
      const { reader, document } = buildCompleteMatchFixture(5n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS.slice(0, 2));
      reader.status = { phase: REPLAY_PHASE.Cancelled, round: 3n, result: 0, hasInitial: true };

      const report = await verifyReplay(reader, document);
      expect(report).to.deep.equal({
        roundsVerified: 2,
        proofBatchesVerified: 2 + 2 * 4,
        terminalPhase: REPLAY_PHASE.Cancelled,
        outcome: 0,
      });
    });

    it("verifies cancellation in AwaitingOutcome with a complete unfinalized current record (hypothetical winner)", async function () {
      const { reader, document } = buildCompleteMatchFixture(6n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      reader.status = { phase: REPLAY_PHASE.Cancelled, round: 5n, result: 0, hasInitial: true };
      reader.rounds.get(5)!.info.finalized = false;

      const report = await verifyReplay(reader, document);
      expect(report).to.deep.equal({
        roundsVerified: 5,
        proofBatchesVerified: 2 + 5 * 4,
        terminalPhase: REPLAY_PHASE.Cancelled,
        outcome: 0,
      });
    });

    it("rejects a Cancelled arena whose current complete record claims finalized=true", async function () {
      const { reader, document } = buildCompleteMatchFixture(6n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      reader.status = { phase: REPLAY_PHASE.Cancelled, round: 5n, result: 0, hasInitial: true };
      reader.rounds.get(5)!.info.finalized = true;

      await expectReplayReject(verifyReplay(reader, document), /finalized=false/);
    });

    it("verifies aborted Planning record (abortedPhase=2, 42 handles, post === pre)", async function () {
      const { reader, document } = buildCompleteMatchFixture(8n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS.slice(0, 1));
      const r1Post = reader.rounds.get(1)!.values.slice(24, 42);
      const r2Actions = [1, 2, 0, 5, 0, 4]; // submitted actions revealed but not applied
      const abortedValues = [...r1Post, ...r2Actions, ...r1Post];
      const chunked = chunkValuesIntoBatches(8n, 2, abortedValues, 12);

      reader.status = { phase: REPLAY_PHASE.Cancelled, round: 2n, result: 0, hasInitial: true };
      reader.rounds.set(2, {
        info: {
          exists: true,
          complete: false,
          finalized: false,
          handleCount: 42n,
          revealedMask: fullMask(42),
          abortedPhase: REPLAY_PHASE.Planning,
          resolvedMask: 0,
        },
        handles: chunked.handles,
        values: abortedValues,
      });
      document.records.push({ round: 2, batches: chunked.batches });

      const report = await verifyReplay(reader, document);
      expect(report).to.deep.equal({
        roundsVerified: 2,
        proofBatchesVerified: 2 + 4 + 4,
        terminalPhase: REPLAY_PHASE.Cancelled,
        outcome: 0,
        abortedRound: 2,
      });

      // Applying a move during Planning abort must fail.
      const tamperedValues = [...abortedValues];
      tamperedValues[25] = r1Post[1] - 1; // seat 0 y moved north
      replaceRoundValuesInMock(reader, document, 2, tamperedValues);
      await expectReplayReject(verifyReplay(reader, document), /round 2 aborted post-state seat 0/);
    });

    it("verifies aborted ResolvingMoves record (abortedPhase=4, 6-bit resolvedMask)", async function () {
      const { reader, document } = buildCompleteMatchFixture(9n, LEGIT_WINNER_SPAWNS, []);
      const r1Actions = LEGIT_WINNER_ACTIONS[0]; // [2, 0, 4, 1, 1, 4]
      const moved = stepMove(LEGIT_WINNER_SPAWNS, r1Actions);
      const resolvedMask = 0b001011; // seats 0, 1, 3 resolved; seats 2, 4, 5 not yet moved

      const post: Triple[] = LEGIT_WINNER_SPAWNS.map(([x, y, hp], seat) =>
        ((resolvedMask >> seat) & 1) === 1 ? [moved[seat][0], moved[seat][1], hp] : [x, y, hp],
      );
      const abortedValues = [...flattenTriples(LEGIT_WINNER_SPAWNS), ...r1Actions, ...flattenTriples(post)];
      const chunked = chunkValuesIntoBatches(9n, 1, abortedValues, 12);

      reader.status = { phase: REPLAY_PHASE.Cancelled, round: 1n, result: 0, hasInitial: true };
      reader.rounds.set(1, {
        info: {
          exists: true,
          complete: false,
          finalized: false,
          handleCount: 42n,
          revealedMask: fullMask(42),
          abortedPhase: REPLAY_PHASE.ResolvingMoves,
          resolvedMask,
        },
        handles: chunked.handles,
        values: abortedValues,
      });
      document.records.push({ round: 1, batches: chunked.batches });

      const report = await verifyReplay(reader, document);
      expect(report).to.deep.equal({
        roundsVerified: 1,
        proofBatchesVerified: 2 + 4,
        terminalPhase: REPLAY_PHASE.Cancelled,
        outcome: 0,
        abortedRound: 1,
      });

      // Moving an unresolved seat (seat 2) must fail.
      const badPost = post.map((t) => [...t] as Triple);
      badPost[2] = [moved[2][0], moved[2][1], badPost[2][2]];
      replaceRoundValuesInMock(reader, document, 1, [
        ...flattenTriples(LEGIT_WINNER_SPAWNS),
        ...r1Actions,
        ...flattenTriples(badPost),
      ]);
      await expectReplayReject(verifyReplay(reader, document), /round 1 aborted post-state seat 2/);
    });

    it("verifies aborted ResolvingDamage record (abortedPhase=5, partial damage from frozen preHP)", async function () {
      // Build rounds 1 & 2 complete (positions converge), then abort round 3 during ResolvingDamage.
      const { reader, document } = buildCompleteMatchFixture(10n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS.slice(0, 2));
      const r2PostValues = reader.rounds.get(2)!.values.slice(24, 42);
      const preTriples: Triple[] = [];
      for (let i = 0; i < 6; i++) {
        preTriples.push([r2PostValues[i * 3], r2PostValues[i * 3 + 1], r2PostValues[i * 3 + 2]]);
      }
      const r3Actions = [5, 5, 0, 0, 0, 0]; // seat 0 and seat 1 both attack
      const moved = stepMove(preTriples, r3Actions);
      const damagedHP = stepDamage(preTriples, moved, r3Actions, 3);
      const resolvedMask = 0b100101; // seats 0, 2, 5 damaged; seats 1, 3, 4 keep preHP

      const post: Triple[] = moved.map(([x, y], seat) => [
        x,
        y,
        ((resolvedMask >> seat) & 1) === 1 ? damagedHP[seat] : preTriples[seat][2],
      ]);
      const abortedValues = [...flattenTriples(preTriples), ...r3Actions, ...flattenTriples(post)];
      const chunked = chunkValuesIntoBatches(10n, 3, abortedValues, 12);

      reader.status = { phase: REPLAY_PHASE.Cancelled, round: 3n, result: 0, hasInitial: true };
      reader.rounds.set(3, {
        info: {
          exists: true,
          complete: false,
          finalized: false,
          handleCount: 42n,
          revealedMask: fullMask(42),
          abortedPhase: REPLAY_PHASE.ResolvingDamage,
          resolvedMask,
        },
        handles: chunked.handles,
        values: abortedValues,
      });
      document.records.push({ round: 3, batches: chunked.batches });

      const report = await verifyReplay(reader, document);
      expect(report).to.deep.equal({
        roundsVerified: 3,
        proofBatchesVerified: 2 + 4 + 4 + 4,
        terminalPhase: REPLAY_PHASE.Cancelled,
        outcome: 0,
        abortedRound: 3,
      });

      // Applying damage to unresolved seat 1 must fail.
      const badPost = post.map((t) => [...t] as Triple);
      badPost[1][2] = damagedHP[1];
      replaceRoundValuesInMock(reader, document, 3, [
        ...flattenTriples(preTriples),
        ...r3Actions,
        ...flattenTriples(badPost),
      ]);
      await expectReplayReject(verifyReplay(reader, document), /round 3 aborted post-state seat 1/);
    });

    it("rejects invalid abortedPhase, resolvedMask > 63, wrong handleCount, or aborted record on Finished arena", async function () {
      const makeAborted = () => {
        const { reader, document } = buildCompleteMatchFixture(11n, LEGIT_WINNER_SPAWNS, []);
        const abortedValues = [...flattenTriples(LEGIT_WINNER_SPAWNS), 0, 0, 0, 0, 0, 0, ...flattenTriples(LEGIT_WINNER_SPAWNS)];
        const chunked = chunkValuesIntoBatches(11n, 1, abortedValues, 12);
        reader.status = { phase: REPLAY_PHASE.Cancelled, round: 1n, result: 0, hasInitial: true };
        reader.rounds.set(1, {
          info: {
            exists: true,
            complete: false,
            finalized: false,
            handleCount: 42n,
            revealedMask: fullMask(42),
            abortedPhase: REPLAY_PHASE.Planning,
            resolvedMask: 0,
          },
          handles: chunked.handles,
          values: abortedValues,
        });
        document.records.push({ round: 1, batches: chunked.batches });
        return { reader, document };
      };

      const badPhase = makeAborted();
      badPhase.reader.rounds.get(1)!.info.abortedPhase = REPLAY_PHASE.PreparingViews;
      await expectReplayReject(verifyReplay(badPhase.reader, badPhase.document), /invalid abortedPhase/);

      const badMask = makeAborted();
      badMask.reader.rounds.get(1)!.info.resolvedMask = 64;
      await expectReplayReject(verifyReplay(badMask.reader, badMask.document), /resolvedMask/);

      const badCount = makeAborted();
      badCount.reader.rounds.get(1)!.info.handleCount = 43n;
      badCount.reader.rounds.get(1)!.info.revealedMask = fullMask(43);
      await expectReplayReject(verifyReplay(badCount.reader, badCount.document), /handleCount 42/);

      const finalizedAborted = makeAborted();
      finalizedAborted.reader.rounds.get(1)!.info.finalized = true;
      await expectReplayReject(verifyReplay(finalizedAborted.reader, finalizedAborted.document), /finalized=false/);

      const finishedAborted = makeAborted();
      finishedAborted.reader.status = { phase: REPLAY_PHASE.Finished, round: 1n, result: 1, hasInitial: true };
      await expectReplayReject(verifyReplay(finishedAborted.reader, finishedAborted.document), /only allowed on the current round of a Cancelled/);
    });
  });

  describe("tampered cleartexts, ABI encoding, handles, proofs, and RPC failures", function () {
    it("rejects tampered cleartext value against abiEncodedClearValues", async function () {
      const { reader, document } = buildCompleteMatchFixture(20n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      document.records[0].batches[0].values[0] = 0; // conflicts with abiEncodedClearValues
      await expectReplayReject(verifyReplay(reader, document), /canonical flat uint8 ABI encoding/);
    });

    it("rejects non-canonical ABI encoding (uint8[] dynamic array instead of flat tuple)", async function () {
      const { reader, document } = buildCompleteMatchFixture(21n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      const batch = document.records[0].batches[0];
      batch.abiEncodedClearValues = abiCoder.encode(["uint8[]"], [batch.values]);
      await expectReplayReject(verifyReplay(reader, document), /canonical flat uint8 ABI encoding/);
    });

    it("rejects tampered handle not matching reader.getReplayHandles", async function () {
      const { reader, document } = buildCompleteMatchFixture(22n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      document.records[1].batches[0].handles[0] = "0x" + "ff".repeat(32);
      await expectReplayReject(verifyReplay(reader, document), /mismatch against on-chain transcript handle/);
    });

    it("rejects malformed non-bytes32 handle", async function () {
      const { reader, document } = buildCompleteMatchFixture(23n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      document.records[0].batches[0].handles[0] = "0x1234";
      await expectReplayReject(verifyReplay(reader, document), /valid bytes32/);
    });

    it("rejects invalid decryption proof when reader.verifyReplayBatch returns false", async function () {
      const { reader, document } = buildCompleteMatchFixture(24n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      document.records[1].batches[0].decryptionProof = "0x" + "aa".repeat(32);
      await expectReplayReject(verifyReplay(reader, document), /proof verification returned false/);
    });

    it("rejects empty decryptionProof (0x)", async function () {
      const { reader, document } = buildCompleteMatchFixture(25n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      document.records[0].batches[0].decryptionProof = "0x";
      await expectReplayReject(verifyReplay(reader, document), /decryptionProof must be non-empty hex bytes/);
    });

    it("propagates RPC / verifier errors and never treats an unavailable verifier as success", async function () {
      const { reader, document } = buildCompleteMatchFixture(26n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      reader.throwVerifyAtCall = 3;
      await expectReplayReject(verifyReplay(reader, document), /Mock RPC verifier unavailable/);
    });

    it("ignores untrusted self-certification fields injected into JSON document", async function () {
      const { reader, document } = buildCompleteMatchFixture(27n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      reader.failVerifyAtCall = 1;
      const forged = {
        ...document,
        verified: true,
        skipProof: true,
        trusted: true,
        contractAddress: "0x000000000000000000000000000000000000dead",
      } as ReplayDocument;
      await expectReplayReject(verifyReplay(reader, forged), /proof verification returned false/);
      expect(reader.verifyCalls).to.equal(1);
    });
  });

  describe("missing, duplicate, truncated, unsorted, and out-of-phase data", function () {
    it("rejects non-terminal phases and rounds > 10", async function () {
      for (const phase of [
        REPLAY_PHASE.Lobby,
        REPLAY_PHASE.Planning,
        REPLAY_PHASE.PreparingViews,
        REPLAY_PHASE.ResolvingMoves,
        REPLAY_PHASE.ResolvingDamage,
        REPLAY_PHASE.AwaitingOutcome,
      ]) {
        const { reader, document } = buildCompleteMatchFixture(30n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
        reader.status.phase = phase;
        await expectReplayReject(verifyReplay(reader, document), /terminal phase/);
      }

      const overMax = buildCompleteMatchFixture(31n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      overMax.reader.status.round = 11n;
      await expectReplayReject(verifyReplay(overMax.reader, overMax.document), /Invalid terminal round/);
    });

    it("rejects phase/result mismatches", async function () {
      const finishedDraw = buildCompleteMatchFixture(32n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      finishedDraw.reader.status.result = 7;
      await expectReplayReject(verifyReplay(finishedDraw.reader, finishedDraw.document), /winner result 1\.\.6/);

      const drawWinner = buildCompleteMatchFixture(33n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      drawWinner.reader.status.phase = REPLAY_PHASE.Draw;
      drawWinner.reader.status.result = 1;
      await expectReplayReject(verifyReplay(drawWinner.reader, drawWinner.document), /Draw arena must have result 7/);

      const cancelledWithResult = buildCompleteMatchFixture(34n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      cancelledWithResult.reader.status.phase = REPLAY_PHASE.Cancelled;
      cancelledWithResult.reader.status.result = 1;
      await expectReplayReject(verifyReplay(cancelledWithResult.reader, cancelledWithResult.document), /Cancelled arena must have result 0/);
    });

    it("rejects missing, duplicate, unsorted, and extra records", async function () {
      const missingRound0 = buildCompleteMatchFixture(35n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      missingRound0.document.records.shift();
      await expectReplayReject(verifyReplay(missingRound0.reader, missingRound0.document), /round 0: missing/);

      const missingMiddle = buildCompleteMatchFixture(36n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      missingMiddle.document.records.splice(2, 1);
      await expectReplayReject(verifyReplay(missingMiddle.reader, missingMiddle.document), /round 2: missing/);

      const duplicateRecord = buildCompleteMatchFixture(37n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      duplicateRecord.document.records.push({ ...duplicateRecord.document.records[1] });
      await expectReplayReject(verifyReplay(duplicateRecord.reader, duplicateRecord.document), /Duplicate replay record/);

      const extraRecord = buildCompleteMatchFixture(38n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      extraRecord.document.records.push({ ...extraRecord.document.records[5], round: 6 });
      await expectReplayReject(verifyReplay(extraRecord.reader, extraRecord.document), /Unexpected extra record/);

      const extraOnLobbyCancel = new MockReplayReader(
        39n,
        { phase: REPLAY_PHASE.Cancelled, round: 0n, result: 0, hasInitial: false },
        new Map(),
      );
      await expectReplayReject(
        verifyReplay(extraOnLobbyCancel, { arenaId: "39", records: [{ round: 0, batches: [] }] }),
        /unexpected record/,
      );
    });

    it("rejects truncated batches, invalid batch sizes (0 or >12), non-contiguous starts, and length mismatches", async function () {
      const truncated = buildCompleteMatchFixture(40n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      truncated.document.records[1].batches.pop();
      await expectReplayReject(verifyReplay(truncated.reader, truncated.document), /covered 36 handles, expected 43/);

      const emptyBatch = buildCompleteMatchFixture(41n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      emptyBatch.document.records[0].batches.unshift({
        start: 0,
        handles: [],
        values: [],
        abiEncodedClearValues: "0x",
        decryptionProof: "0x01",
      });
      await expectReplayReject(verifyReplay(emptyBatch.reader, emptyBatch.document), /batch length must be 1\.\.12/);

      const oversized = buildCompleteMatchFixture(42n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS, 13);
      await expectReplayReject(verifyReplay(oversized.reader, oversized.document), /batch length must be 1\.\.12/);

      const unsortedBatches = buildCompleteMatchFixture(43n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      unsortedBatches.document.records[0].batches.reverse();
      await expectReplayReject(verifyReplay(unsortedBatches.reader, unsortedBatches.document), /expected contiguous start 0/);

      const unequalLen = buildCompleteMatchFixture(44n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      unequalLen.document.records[0].batches[0].values.pop();
      await expectReplayReject(verifyReplay(unequalLen.reader, unequalLen.document), /handles length .* != values length/);
    });

    it("rejects any round occurring after a terminal result or an unfinalized non-terminal round", async function () {
      // Round 5 produces outcome 1 (winner); append a round 6 and claim status.round = 6.
      const { reader, document } = buildCompleteMatchFixture(45n, LEGIT_WINNER_SPAWNS, [
        ...LEGIT_WINNER_ACTIONS,
        [0, 0, 0, 0, 0, 0],
      ]);
      await expectReplayReject(verifyReplay(reader, document), /non-terminal round produced terminal outcome/);

      const unfinalizedMid = buildCompleteMatchFixture(46n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      unfinalizedMid.reader.rounds.get(2)!.info.finalized = false;
      await expectReplayReject(verifyReplay(unfinalizedMid.reader, unfinalizedMid.document), /non-terminal complete record must be finalized/);
    });
  });

  describe("invalid actions, spawn bounds, value ranges, continuity, and premature reveal", function () {
    it("rejects invalid stored actions (>5) even when proofs match the stored ciphertext", async function () {
      const { reader, document } = buildCompleteMatchFixture(50n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      const r1Values = [...reader.rounds.get(1)!.values];
      r1Values[18 + 1] = 6; // seat 1 had action 0 (wait), tamper stored action to 6
      replaceRoundValuesInMock(reader, document, 1, r1Values);
      await expectReplayReject(verifyReplay(reader, document), /invalid stored action 6/);
    });

    it("rejects out-of-range uint8 values (-1, 256, non-integer)", async function () {
      for (const badVal of [-1, 256, 1.5]) {
        const { reader, document } = buildCompleteMatchFixture(51n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
        document.records[0].batches[0].values[0] = badVal;
        await expectReplayReject(verifyReplay(reader, document), /must be integer 0\.\.255/);
      }
    });

    it("rejects invalid initial spawn regions and non-3 initial HP", async function () {
      const badCol = buildCompleteMatchFixture(52n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      const vCol = [...badCol.reader.rounds.get(0)!.values];
      vCol[0] = 2; // seat 0 must have x in [0..1]
      replaceRoundValuesInMock(badCol.reader, badCol.document, 0, vCol);
      await expectReplayReject(verifyReplay(badCol.reader, badCol.document), /spawn x=2 outside allowed column/);

      const badHalf = buildCompleteMatchFixture(53n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      const vHalf = [...badHalf.reader.rounds.get(0)!.values];
      vHalf[1] = 4; // seat 0 must have y in [0..3]
      replaceRoundValuesInMock(badHalf.reader, badHalf.document, 0, vHalf);
      await expectReplayReject(verifyReplay(badHalf.reader, badHalf.document), /spawn y=4 outside allowed half/);

      const badHP = buildCompleteMatchFixture(54n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      const vHP = [...badHP.reader.rounds.get(0)!.values];
      vHP[2] = 2; // seat 0 initial hp must be 3
      replaceRoundValuesInMock(badHP.reader, badHP.document, 0, vHP);
      await expectReplayReject(verifyReplay(badHP.reader, badHP.document), /initial hp must be 3/);
    });

    it("rejects broken cross-round pre/post state continuity and invalid arenaId strings", async function () {
      const broken = buildCompleteMatchFixture(55n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      const r2Values = [...broken.reader.rounds.get(2)!.values];
      r2Values[0] = 0; // seat 0 preX tampered from 2 to 0
      replaceRoundValuesInMock(broken.reader, broken.document, 2, r2Values);
      await expectReplayReject(verifyReplay(broken.reader, broken.document), /round 2 pre-state seat 0/);

      for (const badId of ["", "0", "-1", " 1 ", "abc", "1.5"]) {
        const { reader, document } = buildCompleteMatchFixture(56n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
        document.arenaId = badId;
        await expectReplayReject(verifyReplay(reader, document), /arenaId/);
      }
    });

    it("rejects premature or incomplete revealedMask (missing bit or stray high bit)", async function () {
      const missingBitR0 = buildCompleteMatchFixture(60n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      missingBitR0.reader.rounds.get(0)!.info.revealedMask = fullMask(18) ^ 1n;
      await expectReplayReject(verifyReplay(missingBitR0.reader, missingBitR0.document), /not fully revealed/);

      const unrevealedR1 = buildCompleteMatchFixture(61n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      unrevealedR1.reader.rounds.get(1)!.info.revealedMask = 0n;
      await expectReplayReject(verifyReplay(unrevealedR1.reader, unrevealedR1.document), /not fully revealed/);

      const missingOutcomeBit = buildCompleteMatchFixture(62n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      missingOutcomeBit.reader.rounds.get(5)!.info.revealedMask = fullMask(43) ^ (1n << 42n);
      await expectReplayReject(verifyReplay(missingOutcomeBit.reader, missingOutcomeBit.document), /not fully revealed/);

      const extraHighBit = buildCompleteMatchFixture(63n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      extraHighBit.reader.rounds.get(1)!.info.revealedMask = fullMask(43) | (1n << 43n);
      await expectReplayReject(verifyReplay(extraHighBit.reader, extraHighBit.document), /not fully revealed/);
    });

    it("throws ReplayVerificationError instances on verification failures", async function () {
      const { reader, document } = buildCompleteMatchFixture(64n, LEGIT_WINNER_SPAWNS, LEGIT_WINNER_ACTIONS);
      document.records[0].batches[0].decryptionProof = "0x";
      let err: unknown;
      try {
        await verifyReplay(reader, document);
      } catch (caught) {
        err = caught;
      }
      expect(err).to.be.instanceOf(ReplayVerificationError);
    });
  });
});
