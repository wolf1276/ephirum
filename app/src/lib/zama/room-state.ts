import type { PublicArena } from "./public-arena";

export function lobbyStatus(state: PublicArena, account: string | null, now: bigint) {
  const own = state.players.find(player => player.address === account?.toLowerCase());
  const confirmed = state.players.filter(player => player.confirmed && player.funded).length;
  const error = state.phase === 1 || (state.phase === 0 && now >= state.lobbyDeadline)
    ? "This room has expired. Create a fresh room."
    : state.phase === 0 && state.players.length === 6 && !own
      ? "This room is full. Ask for a fresh code." : null;
  return { own, confirmed, error, ready: state.phase === 0 && !error && confirmed === 6 };
}
