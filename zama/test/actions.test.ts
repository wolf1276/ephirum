import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";

type Coords = readonly [number, number];

const ACTION_WAIT = 0;
const ACTION_NORTH = 1;
const ACTION_EAST = 2;
const ACTION_SOUTH = 3;
const ACTION_WEST = 4;
const ACTION_ATTACK = 5;

interface ActionCase {
  label: string;
  start: Coords;
  action: number;
  expectedNormalized: number;
  expectedNext: Coords;
}

interface PairMoveCase {
  label: string;
  startA: Coords;
  actionA: number;
  expectedNormA: number;
  expectedNextA: Coords;
  startB: Coords;
  actionB: number;
  expectedNormB: number;
  expectedNextB: Coords;
}

describe("EncryptedActions helper (local mocks)", function () {
  async function deployHarness() {
    const [owner, unrelated, third] = await ethers.getSigners();
    const factory = await ethers.getContractFactory("ActionsHarness");
    const harness = await factory.deploy();
    await harness.waitForDeployment();
    await fhevm.assertCoprocessorInitialized(harness, "ActionsHarness");
    const address = await harness.getAddress();
    return { harness, address, owner, unrelated, third };
  }

  async function evaluateAndDecrypt(
    harness: Awaited<ReturnType<typeof deployHarness>>["harness"],
    address: string,
    signer: Awaited<ReturnType<typeof deployHarness>>["owner"],
    start: Coords,
    action: number,
  ) {
    const encrypted = await fhevm
      .createEncryptedInput(address, signer.address)
      .add8(start[0])
      .add8(start[1])
      .add8(action)
      .encrypt();

    await (
      await harness
        .connect(signer)
        .getFunction("evaluateAction")(
          encrypted.handles[0],
          encrypted.handles[1],
          encrypted.handles[2],
          encrypted.inputProof,
        )
    ).wait();

    const [normalizedHandle, nxHandle, nyHandle] = await harness.getResult(signer.address);
    const normalizedAction = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      normalizedHandle,
      address,
      signer,
    );
    const nx = await fhevm.userDecryptEuint(FhevmType.euint8, nxHandle, address, signer);
    const ny = await fhevm.userDecryptEuint(FhevmType.euint8, nyHandle, address, signer);

    return {
      encrypted,
      handles: { normalizedAction: normalizedHandle, nx: nxHandle, ny: nyHandle },
      clear: { normalizedAction, nx, ny },
    };
  }

  async function evaluatePairAndDecrypt(
    harness: Awaited<ReturnType<typeof deployHarness>>["harness"],
    address: string,
    signer: Awaited<ReturnType<typeof deployHarness>>["owner"],
    startA: Coords,
    actionA: number,
    startB: Coords,
    actionB: number,
  ) {
    const encrypted = await fhevm
      .createEncryptedInput(address, signer.address)
      .add8(startA[0])
      .add8(startA[1])
      .add8(actionA)
      .add8(startB[0])
      .add8(startB[1])
      .add8(actionB)
      .encrypt();

    await (
      await harness
        .connect(signer)
        .getFunction("evaluatePairMove")(
          encrypted.handles[0],
          encrypted.handles[1],
          encrypted.handles[2],
          encrypted.handles[3],
          encrypted.handles[4],
          encrypted.handles[5],
          encrypted.inputProof,
        )
    ).wait();

    const [normAHandle, nxAHandle, nyAHandle, normBHandle, nxBHandle, nyBHandle] =
      await harness.getPairResult(signer.address);

    const normalizedActionA = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      normAHandle,
      address,
      signer,
    );
    const nxA = await fhevm.userDecryptEuint(FhevmType.euint8, nxAHandle, address, signer);
    const nyA = await fhevm.userDecryptEuint(FhevmType.euint8, nyAHandle, address, signer);
    const normalizedActionB = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      normBHandle,
      address,
      signer,
    );
    const nxB = await fhevm.userDecryptEuint(FhevmType.euint8, nxBHandle, address, signer);
    const nyB = await fhevm.userDecryptEuint(FhevmType.euint8, nyBHandle, address, signer);

    return {
      encrypted,
      handles: {
        normalizedActionA: normAHandle,
        nxA: nxAHandle,
        nyA: nyAHandle,
        normalizedActionB: normBHandle,
        nxB: nxBHandle,
        nyB: nyBHandle,
      },
      clear: {
        normalizedActionA,
        nxA,
        nyA,
        normalizedActionB,
        nxB,
        nyB,
      },
    };
  }

  async function expectDecryptRejected(action: () => Promise<unknown>, reason: string) {
    let denied = false;
    try {
      await action();
    } catch {
      denied = true;
    }
    expect(denied, reason).to.equal(true);
  }

  it("handles every valid action (0..5) and normalizes invalid codes (6, 255) to wait (0)", async function () {
    const { harness, address, owner } = await deployHarness();

    const cases: ActionCase[] = [
      {
        label: "action 0 (wait)",
        start: [3, 4],
        action: ACTION_WAIT,
        expectedNormalized: ACTION_WAIT,
        expectedNext: [3, 4],
      },
      {
        label: "action 1 (north -> y-1)",
        start: [3, 4],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [3, 3],
      },
      {
        label: "action 2 (east -> x+1)",
        start: [3, 4],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [4, 4],
      },
      {
        label: "action 3 (south -> y+1)",
        start: [3, 4],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [3, 5],
      },
      {
        label: "action 4 (west -> x-1)",
        start: [3, 4],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [2, 4],
      },
      {
        label: "action 5 (attack -> stays)",
        start: [3, 4],
        action: ACTION_ATTACK,
        expectedNormalized: ACTION_ATTACK,
        expectedNext: [3, 4],
      },
      {
        label: "invalid action 6 -> wait (0)",
        start: [3, 4],
        action: 6,
        expectedNormalized: ACTION_WAIT,
        expectedNext: [3, 4],
      },
      {
        label: "invalid action 42 -> wait (0)",
        start: [3, 4],
        action: 42,
        expectedNormalized: ACTION_WAIT,
        expectedNext: [3, 4],
      },
      {
        label: "invalid action 255 -> wait (0)",
        start: [3, 4],
        action: 255,
        expectedNormalized: ACTION_WAIT,
        expectedNext: [3, 4],
      },
    ];

    for (const tc of cases) {
      const { clear } = await evaluateAndDecrypt(harness, address, owner, tc.start, tc.action);
      expect(clear.normalizedAction, `${tc.label}: normalized`).to.equal(
        BigInt(tc.expectedNormalized),
      );
      expect(clear.nx, `${tc.label}: nx`).to.equal(BigInt(tc.expectedNext[0]));
      expect(clear.ny, `${tc.label}: ny`).to.equal(BigInt(tc.expectedNext[1]));
    }
  });

  it("clamps every boundary edge and all four corners in place without underflow or wraparound", async function () {
    const { harness, address, owner } = await deployHarness();

    const boundaryCases: ActionCase[] = [
      // Top edge (y = 0)
      {
        label: "top edge north stays",
        start: [3, 0],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [3, 0],
      },
      {
        label: "top edge south moves",
        start: [3, 0],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [3, 1],
      },
      {
        label: "top edge east moves",
        start: [3, 0],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [4, 0],
      },
      {
        label: "top edge west moves",
        start: [3, 0],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [2, 0],
      },

      // Bottom edge (y = 5)
      {
        label: "bottom edge south stays",
        start: [3, 5],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [3, 5],
      },
      {
        label: "bottom edge north moves",
        start: [3, 5],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [3, 4],
      },
      {
        label: "bottom edge east moves",
        start: [3, 5],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [4, 5],
      },
      {
        label: "bottom edge west moves",
        start: [3, 5],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [2, 5],
      },

      // Left edge (x = 0)
      {
        label: "left edge west stays",
        start: [0, 3],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [0, 3],
      },
      {
        label: "left edge east moves",
        start: [0, 3],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [1, 3],
      },
      {
        label: "left edge north moves",
        start: [0, 3],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [0, 2],
      },
      {
        label: "left edge south moves",
        start: [0, 3],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [0, 4],
      },

      // Right edge (x = 5)
      {
        label: "right edge east stays",
        start: [5, 3],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [5, 3],
      },
      {
        label: "right edge west moves",
        start: [5, 3],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [4, 3],
      },
      {
        label: "right edge north moves",
        start: [5, 3],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [5, 2],
      },
      {
        label: "right edge south moves",
        start: [5, 3],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [5, 4],
      },

      // Corner (0, 0)
      {
        label: "corner (0,0) north blocked",
        start: [0, 0],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [0, 0],
      },
      {
        label: "corner (0,0) west blocked",
        start: [0, 0],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [0, 0],
      },
      {
        label: "corner (0,0) east moves",
        start: [0, 0],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [1, 0],
      },
      {
        label: "corner (0,0) south moves",
        start: [0, 0],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [0, 1],
      },
      {
        label: "corner (0,0) invalid 255 stays",
        start: [0, 0],
        action: 255,
        expectedNormalized: ACTION_WAIT,
        expectedNext: [0, 0],
      },

      // Corner (5, 0)
      {
        label: "corner (5,0) north blocked",
        start: [5, 0],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [5, 0],
      },
      {
        label: "corner (5,0) east blocked",
        start: [5, 0],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [5, 0],
      },
      {
        label: "corner (5,0) west moves",
        start: [5, 0],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [4, 0],
      },
      {
        label: "corner (5,0) south moves",
        start: [5, 0],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [5, 1],
      },

      // Corner (0, 5)
      {
        label: "corner (0,5) south blocked",
        start: [0, 5],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [0, 5],
      },
      {
        label: "corner (0,5) west blocked",
        start: [0, 5],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [0, 5],
      },
      {
        label: "corner (0,5) east moves",
        start: [0, 5],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [1, 5],
      },
      {
        label: "corner (0,5) north moves",
        start: [0, 5],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [0, 4],
      },

      // Corner (5, 5)
      {
        label: "corner (5,5) south blocked",
        start: [5, 5],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [5, 5],
      },
      {
        label: "corner (5,5) east blocked",
        start: [5, 5],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [5, 5],
      },
      {
        label: "corner (5,5) west moves",
        start: [5, 5],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [4, 5],
      },
      {
        label: "corner (5,5) north moves",
        start: [5, 5],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [5, 4],
      },
      {
        label: "corner (5,5) attack stays",
        start: [5, 5],
        action: ACTION_ATTACK,
        expectedNormalized: ACTION_ATTACK,
        expectedNext: [5, 5],
      },
    ];

    for (const tc of boundaryCases) {
      const { clear } = await evaluateAndDecrypt(harness, address, owner, tc.start, tc.action);
      expect(clear.normalizedAction, `${tc.label}: normalized`).to.equal(
        BigInt(tc.expectedNormalized),
      );
      expect(clear.nx, `${tc.label}: nx`).to.equal(BigInt(tc.expectedNext[0]));
      expect(clear.ny, `${tc.label}: ny`).to.equal(BigInt(tc.expectedNext[1]));
    }
  });

  it("preserves exact x/y axis orientation and inverse step order across asymmetric coordinates", async function () {
    const { harness, address, owner } = await deployHarness();

    const asymmetricCases: ActionCase[] = [
      // (1, 6): x != y ensures x and y are never transposed
      {
        label: "(1,6) north decrements y only",
        start: [1, 5],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [1, 4],
      },
      {
        label: "(1,6) south increments y only",
        start: [1, 5],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [1, 5],
      },
      {
        label: "(1,6) east increments x only",
        start: [1, 5],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [2, 5],
      },
      {
        label: "(1,6) west decrements x only",
        start: [1, 5],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [0, 5],
      },
      // (6, 1): reversed x/y magnitudes
      {
        label: "(6,1) north decrements y to 0",
        start: [5, 1],
        action: ACTION_NORTH,
        expectedNormalized: ACTION_NORTH,
        expectedNext: [5, 0],
      },
      {
        label: "(6,1) south increments y to 2",
        start: [5, 1],
        action: ACTION_SOUTH,
        expectedNormalized: ACTION_SOUTH,
        expectedNext: [5, 2],
      },
      {
        label: "(6,1) east increments x to 5",
        start: [5, 1],
        action: ACTION_EAST,
        expectedNormalized: ACTION_EAST,
        expectedNext: [5, 1],
      },
      {
        label: "(6,1) west decrements x to 5",
        start: [5, 1],
        action: ACTION_WEST,
        expectedNormalized: ACTION_WEST,
        expectedNext: [4, 1],
      },
    ];

    for (const tc of asymmetricCases) {
      const { clear } = await evaluateAndDecrypt(harness, address, owner, tc.start, tc.action);
      expect(clear.normalizedAction, `${tc.label}: normalized`).to.equal(
        BigInt(tc.expectedNormalized),
      );
      expect(clear.nx, `${tc.label}: nx`).to.equal(BigInt(tc.expectedNext[0]));
      expect(clear.ny, `${tc.label}: ny`).to.equal(BigInt(tc.expectedNext[1]));
    }

    // Round-trip reversibility on both axes (east/west and south/north)
    const start: Coords = [2, 5];
    const eastStep = await evaluateAndDecrypt(harness, address, owner, start, ACTION_EAST);
    const eastThenWest = await evaluateAndDecrypt(
      harness,
      address,
      owner,
      [Number(eastStep.clear.nx), Number(eastStep.clear.ny)],
      ACTION_WEST,
    );
    expect([eastThenWest.clear.nx, eastThenWest.clear.ny]).to.deep.equal([
      BigInt(start[0]),
      BigInt(start[1]),
    ]);

    const northStep = await evaluateAndDecrypt(harness, address, owner, start, ACTION_NORTH);
    const northThenSouth = await evaluateAndDecrypt(
      harness,
      address,
      owner,
      [Number(northStep.clear.nx), Number(northStep.clear.ny)],
      ACTION_SOUTH,
    );
    expect([northThenSouth.clear.nx, northThenSouth.clear.ny]).to.deep.equal([
      BigInt(start[0]),
      BigInt(start[1]),
    ]);
  });

  it("resolves simultaneous two-player moves from the same pre-state including swaps, tile sharing, and opposing directions", async function () {
    const { harness, address, owner } = await deployHarness();

    const pairCases: PairMoveCase[] = [
      {
        label: "horizontal swap (east <-> west)",
        startA: [3, 4],
        actionA: ACTION_EAST,
        expectedNormA: ACTION_EAST,
        expectedNextA: [4, 4],
        startB: [4, 4],
        actionB: ACTION_WEST,
        expectedNormB: ACTION_WEST,
        expectedNextB: [3, 4],
      },
      {
        label: "vertical swap (south <-> north)",
        startA: [2, 2],
        actionA: ACTION_SOUTH,
        expectedNormA: ACTION_SOUTH,
        expectedNextA: [2, 3],
        startB: [2, 3],
        actionB: ACTION_NORTH,
        expectedNormB: ACTION_NORTH,
        expectedNextB: [2, 2],
      },
      {
        label: "horizontal share (converging east + west)",
        startA: [2, 4],
        actionA: ACTION_EAST,
        expectedNormA: ACTION_EAST,
        expectedNextA: [3, 4],
        startB: [4, 4],
        actionB: ACTION_WEST,
        expectedNormB: ACTION_WEST,
        expectedNextB: [3, 4],
      },
      {
        label: "vertical share (converging south + north)",
        startA: [5, 1],
        actionA: ACTION_SOUTH,
        expectedNormA: ACTION_SOUTH,
        expectedNextA: [5, 2],
        startB: [5, 3],
        actionB: ACTION_NORTH,
        expectedNormB: ACTION_NORTH,
        expectedNextB: [5, 2],
      },
      {
        label: "share onto attacking player's tile",
        startA: [3, 3],
        actionA: ACTION_ATTACK,
        expectedNormA: ACTION_ATTACK,
        expectedNextA: [3, 3],
        startB: [3, 4],
        actionB: ACTION_NORTH,
        expectedNormB: ACTION_NORTH,
        expectedNextB: [3, 3],
      },
      {
        label: "share at boundary corner (blocked west + north into origin)",
        startA: [0, 0],
        actionA: ACTION_WEST,
        expectedNormA: ACTION_WEST,
        expectedNextA: [0, 0],
        startB: [0, 1],
        actionB: ACTION_NORTH,
        expectedNormB: ACTION_NORTH,
        expectedNextB: [0, 0],
      },
      {
        label: "diverging horizontal (west + east)",
        startA: [3, 3],
        actionA: ACTION_WEST,
        expectedNormA: ACTION_WEST,
        expectedNextA: [2, 3],
        startB: [4, 3],
        actionB: ACTION_EAST,
        expectedNormB: ACTION_EAST,
        expectedNextB: [5, 3],
      },
      {
        label: "diverging vertical (north + south)",
        startA: [3, 3],
        actionA: ACTION_NORTH,
        expectedNormA: ACTION_NORTH,
        expectedNextA: [3, 2],
        startB: [3, 4],
        actionB: ACTION_SOUTH,
        expectedNormB: ACTION_SOUTH,
        expectedNextB: [3, 5],
      },
      {
        label: "invalid codes 6 and 255 in simultaneous pre-state normalize to wait",
        startA: [1, 1],
        actionA: 6,
        expectedNormA: ACTION_WAIT,
        expectedNextA: [1, 1],
        startB: [5, 5],
        actionB: 255,
        expectedNormB: ACTION_WAIT,
        expectedNextB: [5, 5],
      },
    ];

    for (const tc of pairCases) {
      const { clear } = await evaluatePairAndDecrypt(
        harness,
        address,
        owner,
        tc.startA,
        tc.actionA,
        tc.startB,
        tc.actionB,
      );

      expect(clear.normalizedActionA, `${tc.label}: normA`).to.equal(BigInt(tc.expectedNormA));
      expect(clear.nxA, `${tc.label}: nxA`).to.equal(BigInt(tc.expectedNextA[0]));
      expect(clear.nyA, `${tc.label}: nyA`).to.equal(BigInt(tc.expectedNextA[1]));

      expect(clear.normalizedActionB, `${tc.label}: normB`).to.equal(BigInt(tc.expectedNormB));
      expect(clear.nxB, `${tc.label}: nxB`).to.equal(BigInt(tc.expectedNextB[0]));
      expect(clear.nyB, `${tc.label}: nyB`).to.equal(BigInt(tc.expectedNextB[1]));
    }
  });

  it("allows owner output decryption, rejects other wallets, and never grants ACL on raw inputs", async function () {
    const { harness, address, owner, unrelated, third } = await deployHarness();

    for (const scenario of [
      { label: "valid move", start: [2, 3] as Coords, action: ACTION_EAST, expNorm: 2, expNext: [3, 3] as Coords },
      { label: "blocked boundary", start: [0, 0] as Coords, action: ACTION_NORTH, expNorm: 1, expNext: [0, 0] as Coords },
      { label: "invalid action 255", start: [4, 5] as Coords, action: 255, expNorm: 0, expNext: [4, 5] as Coords },
    ]) {
      const { encrypted, handles, clear } = await evaluateAndDecrypt(
        harness,
        address,
        owner,
        scenario.start,
        scenario.action,
      );

      expect(clear.normalizedAction).to.equal(BigInt(scenario.expNorm));
      expect(clear.nx).to.equal(BigInt(scenario.expNext[0]));
      expect(clear.ny).to.equal(BigInt(scenario.expNext[1]));

      // Derived outputs must be distinct handles, never raw external input handles.
      const rawX = ethers.hexlify(encrypted.handles[0]);
      const rawY = ethers.hexlify(encrypted.handles[1]);
      const rawAction = ethers.hexlify(encrypted.handles[2]);
      expect(handles.normalizedAction).to.not.equal(rawAction);
      expect(handles.nx).to.not.equal(rawX);
      expect(handles.ny).to.not.equal(rawY);

      // Raw input handles must not receive persistent ACL grants for owner or unrelated signers.
      for (const actor of [owner, unrelated]) {
        await expectDecryptRejected(
          () => fhevm.userDecryptEuint(FhevmType.euint8, rawX, address, actor),
          `${scenario.label}: raw x handle must not be decryptable`,
        );
        await expectDecryptRejected(
          () => fhevm.userDecryptEuint(FhevmType.euint8, rawY, address, actor),
          `${scenario.label}: raw y handle must not be decryptable`,
        );
        await expectDecryptRejected(
          () => fhevm.userDecryptEuint(FhevmType.euint8, rawAction, address, actor),
          `${scenario.label}: raw action handle must not be decryptable`,
        );
      }

      // Unrelated wallets must be rejected for all persisted output handles.
      for (const intruder of [unrelated, third]) {
        await expectDecryptRejected(
          () => fhevm.userDecryptEuint(FhevmType.euint8, handles.normalizedAction, address, intruder),
          `${scenario.label}: unrelated wallet cannot decrypt normalizedAction`,
        );
        await expectDecryptRejected(
          () => fhevm.userDecryptEuint(FhevmType.euint8, handles.nx, address, intruder),
          `${scenario.label}: unrelated wallet cannot decrypt nx`,
        );
        await expectDecryptRejected(
          () => fhevm.userDecryptEuint(FhevmType.euint8, handles.ny, address, intruder),
          `${scenario.label}: unrelated wallet cannot decrypt ny`,
        );
      }
    }

    // Also verify ACL isolation on simultaneous pair outputs.
    const pair = await evaluatePairAndDecrypt(
      harness,
      address,
      owner,
      [3, 4],
      ACTION_EAST,
      [4, 4],
      ACTION_WEST,
    );
    for (const intruder of [unrelated, third]) {
      for (const [name, handle] of Object.entries(pair.handles)) {
        await expectDecryptRejected(
          () => fhevm.userDecryptEuint(FhevmType.euint8, handle, address, intruder),
          `pair ${name}: unrelated wallet cannot decrypt output`,
        );
      }
    }
  });

  it("rejects wrong signer replay and invalid proofs on bundled encrypted inputs", async function () {
    const { harness, address, owner, unrelated } = await deployHarness();

    const singleEncrypted = await fhevm
      .createEncryptedInput(address, owner.address)
      .add8(3)
      .add8(4)
      .add8(ACTION_NORTH)
      .encrypt();

    await expect(
      harness
        .connect(unrelated)
        .getFunction("evaluateAction")(
          singleEncrypted.handles[0],
          singleEncrypted.handles[1],
          singleEncrypted.handles[2],
          singleEncrypted.inputProof,
        ),
    ).to.be.reverted;

    await expect(
      harness
        .connect(owner)
        .getFunction("evaluateAction")(
          singleEncrypted.handles[0],
          singleEncrypted.handles[1],
          singleEncrypted.handles[2],
          "0x",
        ),
    ).to.be.reverted;

    const corruptedProof = new Uint8Array(singleEncrypted.inputProof);
    corruptedProof[corruptedProof.length - 1] ^= 0xff;

    await expect(
      harness
        .connect(owner)
        .getFunction("evaluateAction")(
          singleEncrypted.handles[0],
          singleEncrypted.handles[1],
          singleEncrypted.handles[2],
          corruptedProof,
        ),
    ).to.be.reverted;

    const pairEncrypted = await fhevm
      .createEncryptedInput(address, owner.address)
      .add8(3)
      .add8(4)
      .add8(ACTION_EAST)
      .add8(4)
      .add8(4)
      .add8(ACTION_WEST)
      .encrypt();

    await expect(
      harness
        .connect(unrelated)
        .getFunction("evaluatePairMove")(
          pairEncrypted.handles[0],
          pairEncrypted.handles[1],
          pairEncrypted.handles[2],
          pairEncrypted.handles[3],
          pairEncrypted.handles[4],
          pairEncrypted.handles[5],
          pairEncrypted.inputProof,
        ),
    ).to.be.reverted;

    await expect(
      harness
        .connect(owner)
        .getFunction("evaluatePairMove")(
          pairEncrypted.handles[0],
          pairEncrypted.handles[1],
          pairEncrypted.handles[2],
          pairEncrypted.handles[3],
          pairEncrypted.handles[4],
          pairEncrypted.handles[5],
          "0x",
        ),
    ).to.be.reverted;
  });
});
