/** Cooperative acceptance inputs: preserve the real engine and exercise a sole survivor. */
export function chooseDemoAction(seat: number, x: number, y: number, winnerSeat?: number): number {
  if (!Number.isInteger(seat) || seat < 0 || seat > 5 || !Number.isInteger(x) || x < 0 || x > 5 || !Number.isInteger(y) || y < 0 || y > 5 ||
      (winnerSeat !== undefined && (!Number.isInteger(winnerSeat) || winnerSeat < 0 || winnerSeat > 5))) throw Error("Invalid acceptance action state");
  if (winnerSeat === seat && Math.abs(x - 2) + Math.abs(y - 2) <= 1) return 5;
  if (x < 2) return 2;
  if (x > 2) return 4;
  if (y < 2) return 3;
  if (y > 2) return 1;
  return winnerSeat === undefined ? 5 : 0;
}
