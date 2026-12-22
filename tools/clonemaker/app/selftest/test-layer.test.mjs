import {test} from "node:test";
import assert from "node:assert/strict";
import {deflateSync,inflateSync,crc32} from "node:zlib";
import {canonicalTestLayer,testLayer} from "./test-layer.mjs";

const layer=testLayer((x,y)=>[x,2*y,0,255]);
const png=Buffer.from(layer,"base64");
const raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));

function replaceData(buf){
  const bytes=Buffer.concat([png.subarray(0,41),buf,png.subarray(-16)]);
  bytes.writeUInt32BE(buf.length,33);
  bytes.writeUInt32BE(crc32(bytes.subarray(37,41+buf.length)),41+buf.length);
  return bytes.toString("base64");
}

test("the same practice pixels compare equally across compressors",()=>{
  const alternate=replaceData(deflateSync(raw,{level:0}));
  assert.notEqual(alternate,layer);
  assert.equal(canonicalTestLayer(alternate),layer);
  const changed=Buffer.from(raw);
  changed[1]^=1;
  assert.notEqual(canonicalTestLayer(replaceData(deflateSync(changed))),layer);
});

test("the practice format rejects corrupt headers, CRC, filters and trailing bytes",()=>{
  for (const index of [0,16,37,41,png.length-13,png.length-1]) {
    const broken=Buffer.from(png);
    broken[index]^=1;
    assert.throws(()=>canonicalTestLayer(broken.toString("base64")));
  }
  const filtered=Buffer.from(raw);
  filtered[257]=2;
  for (const block of [deflateSync(filtered),deflateSync(raw.subarray(1)),
    deflateSync(Buffer.concat([raw,Buffer.of(0)])),Buffer.concat([deflateSync(raw),Buffer.of(0)])])
    assert.throws(()=>canonicalTestLayer(replaceData(block)));
});
