import {test} from "node:test";
import assert from "node:assert/strict";
import {chooseDemoAction} from "../scripts/demo-action.ts";
test("winner acceptance inputs preserve bounds and only the designated seat attacks",()=>{
 const deltas=[[0,0],[0,-1],[1,0],[0,1],[-1,0],[0,0]];
 for(let seat=0;seat<6;seat++)for(let x=0;x<6;x++)for(let y=0;y<6;y++){
  const action=chooseDemoAction(seat,x,y,5),distance=Math.abs(x-2)+Math.abs(y-2);
  assert.ok(action>=0&&action<=5);
  if(seat!==5)assert.notEqual(action,5);
  if(seat===5&&distance<=1)assert.equal(action,5);
  const [dx,dy]=deltas[action];assert.ok(x+dx>=0&&x+dx<=5&&y+dy>=0&&y+dy<=5);
  assert.ok(Math.abs(x+dx-2)+Math.abs(y+dy-2)<=distance);
 }
 assert.equal(chooseDemoAction(0,2,2),5);
 for(const args of [[6,2,2,5],[0,6,2,5],[0,2,-1,5],[0,NaN,2,5],[0,2,2,7]])assert.throws(()=>chooseDemoAction(...args as [number,number,number,number]));
});
