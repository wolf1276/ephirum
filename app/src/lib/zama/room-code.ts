import { parseArenaId } from "./invite.ts";

// Codes identify a lobby only. Deployment identity always comes from the reviewed build.
export function roomCode(id: bigint): string {
  parseArenaId(id.toString());
  const body = id.toString(36).toUpperCase();
  return `E6-${body}-${(id % 97n).toString().padStart(2, "0")}`;
}
export function roomId(code: string): bigint {
  const match = /^E6-([0-9A-Z]{1,50})-([0-9]{2})$/.exec(code.trim().toUpperCase());
  if (!match) throw Error("Invalid code. Use the complete E6 room code.");
  let id = 0n;
  for (const digit of match[1]) id = id * 36n + BigInt(parseInt(digit, 36));
  parseArenaId(id.toString());
  if (roomCode(id) !== code.trim().toUpperCase()) throw Error("Invalid code checksum.");
  return id;
}
export function roomFromInvite(hash: string): string | null {
  if (!hash || hash === "#") return null;
  if (!hash.startsWith("#") || hash.length > 100) throw Error("Invalid invite.");
  const params = new URLSearchParams(hash.slice(1));
  if (params.getAll("code").length !== 1 || [...params.keys()].some(key => key !== "code")) throw Error("Invalid invite. Only a room code is accepted.");
  return roomCode(roomId(params.get("code")!));
}
export function roomInvite(page: string, code: string): string {
  const url = new URL(page);
  if (url.username || url.password || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw Error("Invites require HTTPS.");
  url.search = "";
  url.hash = `code=${roomCode(roomId(code))}`;
  return url.href;
}
