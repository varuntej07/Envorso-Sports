import { test } from "node:test";
import assert from "node:assert/strict";
import { carts } from "../data/carts.ts";
import { evaluate, validate } from "../engine/evaluate.ts";
// These two tests came with the first version. Only the import paths changed.
test("eight carts become six decisions, with two eligible fans",()=>{
 const rows=evaluate(carts);
 assert.equal(rows.length,6);
 assert.deepEqual(rows.filter(r=>!r.hold).map(r=>r.fan),["F-511","F-092"]);
 const guest=rows.find(r=>r.fan==="F-511")!;
 assert.deepEqual(guest.ids,["C-1002","C-1008"]);
 assert.equal(guest.latest.hours,5);assert.equal(guest.draft.percent,0);
 assert.deepEqual(guest.channels,["Email"]);
 assert.throws(()=>validate(guest,{channel:"Push",percent:0}));
 assert.throws(()=>validate(guest,{channel:"Email",percent:16}));
});
test("coupon window, protected yield and purchase suppression",()=>{
 const row=evaluate([carts[1]])[0];assert.equal(row.draft.percent,10);
 assert.ok(evaluate([carts[1]],new Set([row.key]))[0].hold);
 const push=evaluate([carts[2]])[0];assert.equal(push.draft.channel,"Push");
 assert.throws(()=>validate(push,{channel:"Push",percent:10}));
});
