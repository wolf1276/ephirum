import {test} from "node:test";
import assert from "node:assert/strict";
import {retryDecryption} from "../src/lib/zama/decryption-retry.ts";
test("ACL propagation retries are bounded reads; other failures stop immediately",async()=>{
 let calls=0,pauses=0;
 const value=await retryDecryption(async()=>{if(++calls<3)throw {code:"NOT_ENTITLED"};return 5n;},async()=>{pauses++;});
 assert.equal(value,5n);assert.equal(calls,3);assert.equal(pauses,2);
 calls=0;await assert.rejects(retryDecryption(async()=>{calls++;throw {code:"NOT_ENTITLED"};},async()=>{}));assert.equal(calls,4);
 calls=0;assert.equal(await retryDecryption(async()=>{if(++calls===1)throw {code:"DECRYPTION_FAILED"};return true;},async()=>{}),true);assert.equal(calls,2);
 calls=0;await assert.rejects(retryDecryption(async()=>{calls++;throw Error("wallet changed");},async()=>{}));assert.equal(calls,1);
});
