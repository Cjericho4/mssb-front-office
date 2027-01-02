import test from "node:test";
import assert from "node:assert/strict";
import {example,parcel,site} from "./help.mjs";
import {publicSeason} from "../src/public-season.mjs";

// The example value of .dev.vars.example, in case somebody leaves it in the Cloudflare form.
const {put,get}=site({vars:{PUBLISH_KEY:"make-your-own"}});

test("the example key opens nothing",async()=>{
  const r=await put(parcel(publicSeason(example())),{token:"make-your-own"});
  assert.deepEqual([r.status,r.body.error.code],[503,"no-key"]);
  assert.equal((await get("")).status,200);
});
