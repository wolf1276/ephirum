export type OpponentView = Readonly<{ seat: number; visible: false }> |
  Readonly<{ seat: number; visible: true; x: number; y: number }>;
export interface AuthorizedView {
  readonly seat: number;
  readonly round: bigint;
  readonly own: Readonly<{ x: number; y: number; hp: number }>;
  readonly opponents: readonly OpponentView[];
}

/** Input order: own x/y/hp, then five (visible,xOr255,yOr255) triples in seat order. */
export function decodeAuthorizedView(seat: number, round: bigint, values: readonly number[]): AuthorizedView {
  if (!Number.isInteger(seat) || seat < 0 || seat >= 6 || typeof round !== "bigint" || round < 1n) throw new Error("Invalid viewer identity");
  if (values.length !== 18 || values.some(value => !Number.isInteger(value) || value < 0 || value > 255)) throw new Error("Invalid view values");
  const [x, y, hp] = values;
  if (x > 5 || y > 5 || hp > 3) throw new Error("Invalid own state");
  const opponents: OpponentView[] = [];
  for (let target = 0, slot = 0; target < 6; target++) {
    if (target === seat) continue;
    const offset = 3 + slot++ * 3;
    const [visible, enemyX, enemyY] = values.slice(offset, offset + 3);
    if (visible !== 0 && visible !== 1) throw new Error("Invalid visibility bit");
    if (visible === 0) {
      if (enemyX !== 255 || enemyY !== 255) throw new Error("Unmasked hidden opponent");
      // Hidden opponents carry no coordinates, including sentinel fields, into renderer state.
      opponents.push(Object.freeze({ seat: target, visible: false }));
    } else {
      if (hp === 0 || enemyX > 5 || enemyY > 5 || Math.abs(enemyX - x) + Math.abs(enemyY - y) > 2) throw new Error("Impossible visible opponent");
      opponents.push(Object.freeze({ seat: target, visible: true, x: enemyX, y: enemyY }));
    }
  }
  return Object.freeze({ seat, round, own: Object.freeze({ x, y, hp }), opponents: Object.freeze(opponents) });
}

/** Normalize only canonical uint8 representations, never general JavaScript coercions. */
export function clearUint8(value: unknown): number {
  if (typeof value === "string" && /^(0|[1-9][0-9]{0,2})$/.test(value)) value = BigInt(value);
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255) return value;
  if (typeof value === "bigint" && value >= 0n && value <= 255n) return Number(value);
  throw Error("Invalid uint8 view plaintext");
}

/** SDK transports may return small integers as numbers, bigints or canonical decimal strings. */
export function normalizeDecryptedView(values: readonly unknown[]): number[] {
  if (values.length !== 18) throw Error("Invalid decrypted snapshot length");
  return values.map((value, index) => {
    if (index >= 3 && index % 3 === 0 && typeof value === "boolean") return Number(value);
    return clearUint8(value);
  });
}
