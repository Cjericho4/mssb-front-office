import assert from "node:assert/strict";
import {crc32,deflateSync,inflateSync} from "node:zlib";

function chunk(type,data) {
  const size=Buffer.alloc(4),crc=Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const bytes=Buffer.concat([Buffer.from(type),data]);
  crc.writeUInt32BE(crc32(bytes));
  return Buffer.concat([size,bytes,crc]);
}

export function testLayer(pixel) {
  const pixels=Buffer.alloc(257*64);
  for (let y=0;y<64;y++) for (let x=0;x<64;x++)
    pixels.set(pixel(x,y),257*y+1+4*x);
  return encode(deflateSync(pixels));
}

function encode(compressed) {
  const h=Buffer.alloc(13);
  h.writeUInt32BE(64);
  h.writeUInt32BE(64,4);
  h[8]=8;
  h[9]=6;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",h),
    chunk("IDAT",compressed),chunk("IEND",Buffer.alloc(0))]).toString("base64");
}

// This test format has one 64×64 RGBA image with one IDAT and no row filters.
export function canonicalTestLayer(base64) {
  const png=Buffer.from(base64,"base64");
  const size=png.readUInt32BE(33);
  assert(size>0 && size<=17000 && png.length===size+57);
  const compressed=png.subarray(41,41+size);
  assert(encode(compressed)===base64,"Check the practice PNG header, chunks and checksums.");
  const {buffer,engine}=inflateSync(compressed,{maxOutputLength:257*64,info:true});
  assert.equal(engine.bytesWritten,size);
  assert.equal(buffer.length,257*64);
  for (let y=0;y<64;y++) assert.equal(buffer[y*257],0);
  return encode(deflateSync(buffer));
}
