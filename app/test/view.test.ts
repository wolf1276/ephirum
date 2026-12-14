import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeAuthorizedView } from "../src/lib/zama/view.ts";
const hidden = () => [3, 3, 3, ...Array.from({ length: 5 }, () => [0, 255, 255]).flat()];

test("hidden opponents have no coordinate or HP keys, in ascending nonself seat order", () => {
  for (let seat = 0; seat < 6; seat++) {
    const result = decodeAuthorizedView(seat, 1n, hidden());
    assert.deepEqual(result.opponents.map(enemy => enemy.seat), [0,1,2,3,4,5].filter(n => n !== seat));
    for (const enemy of result.opponents) assert.deepEqual(Object.keys(enemy).sort(), ["seat", "visible"]);
    assert.ok(Object.isFrozen(result) && Object.isFrozen(result.own) && Object.isFrozen(result.opponents));
  }
});
test("visible opponents have positions but never health; radius 2 inclusive", () => {
  const values = hidden(); values.splice(3, 3, 1, 5, 3);
  const result = decodeAuthorizedView(0, 8n, values);
  assert.deepEqual(result.opponents[0], { seat: 1, visible: true, x: 5, y: 3 });
  values[4] = 6;
  assert.throws(() => decodeAuthorizedView(0, 8n, values), /Impossible/);
});
test("rejects unmasked hidden data, invalid bits, off-map coordinates and dead viewer visibility", () => {
  for (const triple of [[0,3,3], [0,255,3], [2,255,255], [1,8,3], [1,3,255]]) {
    const values = hidden(); values.splice(3,3,...triple);
    assert.throws(() => decodeAuthorizedView(0,1n,values));
  }
  const dead = hidden(); dead[2] = 0;
  assert.equal(decodeAuthorizedView(0,1n,dead).own.hp,0);
  dead.splice(3,3,1,3,3);
  assert.throws(() => decodeAuthorizedView(0,1n,dead));
});
test("rejects malformed snapshots and identity", () => {
  for (const values of [[], hidden().slice(1), [...hidden(),0], hidden().map((v,i)=>i===0?8:v), hidden().map((v,i)=>i===2?4:v), hidden().map((v,i)=>i===2?NaN:v)]) {
    assert.throws(() => decodeAuthorizedView(0,1n,values));
  }
  for (const seat of [-1,6,1.2]) assert.throws(() => decodeAuthorizedView(seat,1n,hidden()));
  assert.throws(() => decodeAuthorizedView(0,0n,hidden()));
});


test("SDK visibility booleans normalize without accepting boolean coordinates", async () => {
  const { normalizeDecryptedView } = await import("../src/lib/zama/view.ts");
  const values: unknown[] = [0n,0n,3n,...Array.from({length:5},()=>[false,255n,255n]).flat()];
  assert.equal(decodeAuthorizedView(0,1n,normalizeDecryptedView(values)).opponents[0].visible,false);
  for (const converted of [values.map(value=>typeof value==="bigint"?Number(value):value),values.map(value=>typeof value==="bigint"?value.toString():value)]) {
    assert.equal(decodeAuthorizedView(0,1n,normalizeDecryptedView(converted)).own.hp,3);
  }
  for(const invalid of [false,"00","256","-1","3.0",NaN,{},undefined]) { values[0]=invalid; assert.throws(()=>normalizeDecryptedView(values)); }
});
