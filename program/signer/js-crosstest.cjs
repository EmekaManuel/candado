const fs=require('fs'),crypto=require('crypto');
const {Falcon512}=require('falcon512-js');
const h=b=>Buffer.from(b).toString('hex');
(async()=>{
 const f=await Falcon512.instance();
 const N=+process.argv[2]; const out=[]; let sl=new Set(), hd=new Set();
 for(let i=0;i<N;i++){
  const {sk,pk}=f.genkeys(); const m=crypto.randomBytes(1+(i%64));
  const s=f.sign(sk,m); sl.add(s.length); hd.add(s[0]);
  out.push([h(pk),h(s),h(m),1].join(' '));
  const bad=Buffer.from(s); bad[100]^=1; out.push([h(pk),h(bad),h(m),0].join(' '));
  out.push([h(pk),h(s),h(Buffer.concat([m,Buffer.from([0])])),0].join(' '));
 }
 fs.writeFileSync(process.argv[3],out.join('\n'));
 console.log('js pk len',f.genkeys().pk.length,'sig lens',[...sl].sort(),'hdr',[...hd]);
})();
