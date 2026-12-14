import { test } from "node:test";
import assert from "node:assert/strict";
import { roomCode, roomId, roomInvite, roomFromInvite } from "../src/lib/zama/room-code.ts";
import { lobbyStatus } from "../src/lib/zama/room-state.ts";
import type { PublicArena } from "../src/lib/zama/public-arena.ts";
test("room codes round-trip uint256 IDs; invalid, alias, overflow and injected invites fail", () => {
  for (const id of [1n,42n,999999n,(1n<<256n)-1n]) assert.equal(roomId(roomCode(id).toLowerCase()),id);
  for (const code of ["1","E6-0-00","E6-01-01","E6-16-43",roomCode(42n)+"x"]) assert.throws(()=>roomId(code));
  assert.throws(()=>roomCode(1n<<256n));
  const code=roomCode(42n); assert.equal(roomFromInvite(`#code=${code}`),code);
  assert.equal(roomInvite("https://example.org/?rpc=secret#old",code),`https://example.org/#code=${code}`);
  for (const hash of [`#code=${code}&rpc=secret`,`#code=${code}&code=${code}`,"#arena=42"]) assert.throws(()=>roomFromInvite(hash));
});
test("only six confirmed funded seats are ready; full/expiry distinguish own membership", () => {
  const state = {phase:0,lobbyDeadline:100n,players:Array.from({length:6},(_,seat)=>({seat,address:`p${seat}`,funded:true,confirmed:true,refunded:false,submitted:false}))} as unknown as PublicArena;
  assert.equal(lobbyStatus(state,"p0",99n).ready,true);
  assert.match(lobbyStatus(state,null,99n).error!,/full/);
  assert.match(lobbyStatus(state,"p0",100n).error!,/expired/);
  const unconfirmed={...state,players:state.players.map((p,i)=>({...p,confirmed:i!==5}))};
  assert.equal(lobbyStatus(unconfirmed,"p0",99n).confirmed,5);assert.equal(lobbyStatus(unconfirmed,"p0",99n).ready,false);
});
