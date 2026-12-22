import {crc32,deflateSync} from "node:zlib";

function chunk(type,data) {
  const size=Buffer.alloc(4),crc=Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const bytes=Buffer.concat([Buffer.from(type),data]);
  crc.writeUInt32BE(crc32(bytes));
  return Buffer.concat([size,bytes,crc]);
}

export function testLayer(pixel) {
  const h=Buffer.alloc(13);
  h.writeUInt32BE(64);
  h.writeUInt32BE(64,4);
  h[8]=8;
  h[9]=6;
  const pixels=Buffer.alloc(257*64);
  for (let y=0;y<64;y++) for (let x=0;x<64;x++)
    pixels.set(pixel(x,y),257*y+1+4*x);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",h),
    chunk("IDAT",deflateSync(pixels)),chunk("IEND",Buffer.alloc(0))]).toString("base64");
}
