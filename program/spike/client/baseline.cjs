const src=require("fs").readFileSync("spike.cjs","utf8").split("(async () => {")[0];
eval(src+`;(async()=>{const f=await Falcon512.instance();const {sk}=f.genkeys();const m=Buffer.alloc(157,1);
const s=pad(f.sign(sk,m)); s[0]=0; const r=await tx(verifyIx(s,m)); console.log('early-fail (bad header) units',r.units, r.logs.filter(l=>/consumed/.test(l)).join(' | '));})()`);
