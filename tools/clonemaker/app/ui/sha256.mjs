// The page needs a digest inside synchronous season checks. WebCrypto only offers an asynchronous one.
const K=Uint32Array.from((
  "428a2f98 71374491 b5c0fbcf e9b5dba5 3956c25b 59f111f1 923f82a4 ab1c5ed5 d807aa98 12835b01 243185be 550c7dc3 72be5d74 80deb1fe 9bdc06a7 c19bf174 "+
  "e49b69c1 efbe4786 0fc19dc6 240ca1cc 2de92c6f 4a7484aa 5cb0a9dc 76f988da 983e5152 a831c66d b00327c8 bf597fc7 c6e00bf3 d5a79147 06ca6351 14292967 "+
  "27b70a85 2e1b2138 4d2c6dfc 53380d13 650a7354 766a0abb 81c2c92e 92722c85 a2bfe8a1 a81a664b c24b8b70 c76c51a3 d192e819 d6990624 f40e3585 106aa070 "+
  "19a4c116 1e376c08 2748774c 34b0bcb5 391c0cb3 4ed8aa4a 5b9cca4f 682e6ff3 748f82ee 78a5636f 84c87814 8cc70208 90befffa a4506ceb bef9a3f7 c67178f2"
).split(" "),x=>parseInt(x,16));

export function sha256(text) {
  const data=new TextEncoder().encode(text);
  const size=(data.length+9+63)>>6<<6;
  const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);
  bytes.set(data);
  bytes[data.length]=128;
  view.setUint32(size-8,Math.floor(data.length/0x20000000));
  view.setUint32(size-4,data.length*8>>>0);
  const h=Uint32Array.of(0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19);
  const w=new Uint32Array(64);
  const turn=(x,n)=>x>>>n|x<<32-n;
  for (let at=0;at<size;at+=64) {
    for (let i=0;i<16;i++) w[i]=view.getUint32(at+i*4);
    for (let i=16;i<64;i++) {
      const a=w[i-15],b=w[i-2];
      w[i]=w[i-16]+(turn(a,7)^turn(a,18)^a>>>3)+w[i-7]+(turn(b,17)^turn(b,19)^b>>>10);
    }
    let [a,b,c,d,e,f,g,k]=h;
    for (let i=0;i<64;i++) {
      const x=k+(turn(e,6)^turn(e,11)^turn(e,25))+(e&f^~e&g)+K[i]+w[i]|0;
      const y=(turn(a,2)^turn(a,13)^turn(a,22))+(a&b^a&c^b&c)|0;
      k=g;g=f;f=e;e=d+x|0;d=c;c=b;b=a;a=x+y|0;
    }
    [a,b,c,d,e,f,g,k].forEach((v,i)=>{h[i]+=v;});
  }
  return Array.from(h,v=>v.toString(16).padStart(8,"0")).join("");
}

function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value!=="object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])]));
}

/** The same bytes as encode_rio_matchup in tournament.rs, which writes the starting HUD. */
export const encodeRio=value=>JSON.stringify(sorted(value),null,2)+"\n";
