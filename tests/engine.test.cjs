'use strict';
const {test}=require('node:test'),A=require('node:assert/strict'), Q=require('../src/engine.js');
const ab=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
function chunk(n,p){const h=Buffer.alloc(8);h.write(n,0,'ascii');h.writeUInt32LE(p.length,4);return Buffer.concat([h,p,...(p.length%2?[Buffer.alloc(1)]:[])]);}
function riff(chunks){const p=Buffer.concat([Buffer.from('WAVE'),...chunks]),h=Buffer.alloc(8);h.write('RIFF');h.writeUInt32LE(p.length,4);return ab(Buffer.concat([h,p]));}
function fmt({channels=1,rate=8000,bits=16,code=1,extended=false,mask=0,valid=bits}={}){
 const p=Buffer.alloc(extended?40:16);p.writeUInt16LE(extended?65534:code,0);p.writeUInt16LE(channels,2);p.writeUInt32LE(rate,4);p.writeUInt32LE(rate*channels*bits/8,8);p.writeUInt16LE(channels*bits/8,12);p.writeUInt16LE(bits,14);
 if(extended){p.writeUInt16LE(22,16);p.writeUInt16LE(valid,18);p.writeUInt32LE(mask,20);p.writeUInt32LE(code,24);Buffer.from([0,0,16,0,128,0,0,170,0,56,155,113]).copy(p,28);}return p;
}
function make({blocks,channels=1,rate=8000,bits=16,code=1,extended=false,mask=0,partial=0,peak=.6,withInfo=false}={}){
 const step=Math.round(rate/100),frames=step*blocks.length-partial, width=bits/8,p=Buffer.alloc(frames*width*channels);
 for(let f=0;f<frames;f++)for(let c=0;c<channels;c++){const mask=blocks[Math.floor(f/step)],v=(mask&(1<<c))?peak*(f%2?-1:1):0, pos=(f*channels+c)*width;
 if(code===3)p.writeFloatLE(v,pos);else if(bits===8)p[pos]=Math.round(128+v*127);else p.writeIntLE(Math.round(v*(2**(bits-1)-1)),pos,width);}
 return Q.readWav(riff([chunk('fmt ',fmt({channels,rate,bits,code,extended,mask})),...(withInfo?[chunk('JUNK',Buffer.from('abc'))]:[]),chunk('data',p)]));
}
const blocks=(...pairs)=>pairs.flatMap(([n,m])=>new Array(n).fill(m));
const pcm=w=>Buffer.from(w.buf,w.offset,w.bytes), analyze=w=>Q.analyze(w,Q.meter(w));
test('deterministic demo and independent show notes',()=>{
 const w=Q.readWav(Q.demo()),p=analyze(w);A.equal(w.frames,448000);A.equal(p.frames,330400);A.equal(p.removed,117600);A.deepEqual(p.rows.map(r=>[r.a,r.b]),[[73600,90400],[150400,198400],[272000,296800],[366400,410400]]);A.equal((w.frames-p.frames)/w.rate,7.35);
 const h=Q.analyze(w,Q.meter(w),p.cfg,[[150400,198400]]);A.equal(h.frames,374400);A.equal(h.cuts.length,3);
 const rows=Q.audit(w,h).trim().split('\r\n').map(s=>s.split(','));A.equal(rows.length,5);A.deepEqual(rows[2].slice(1,8),['keep','150400','198400','','','','0']);A.equal(rows[3][8],'16000');A.equal(Q.demo().byteLength,896044);
});
test('every supported PCM and float width, channel layout, odd sizes and metadata removal',()=>{
 for(const [code,bits] of [[1,8],[1,16],[1,24],[1,32],[3,32]])for(const channels of [1,2])for(const extended of [false,true]){
 const w=make({blocks:blocks([5,3],[100,0],[12,3]),partial:1,channels,bits,code,extended,mask:channels===2?3:4,withInfo:true}),p=analyze(w),out=Q.readWav(Q.waveBuffer(w,p)),c=p.cuts[0];A.equal(p.cuts.length,1);
 A.deepEqual([out.rate,out.bits,out.channels,out.code,out.frames],[8000,bits,channels,code,w.frames-6000]);A.deepEqual(pcm(out),Buffer.concat([pcm(w).subarray(0,c.s*w.align),pcm(w).subarray(c.e*w.align)]));A.deepEqual(pcm(Q.readWav(Q.waveBuffer(w))),pcm(w));
 const bytes=Buffer.from(out.buf);A.equal(bytes.readUInt32LE(4),bytes.length-8);A.equal(bytes.includes(Buffer.from('JUNK')),false);if(code===3){A.equal(bytes.toString('ascii',38,42),'fact');A.equal(bytes.readUInt32LE(46),out.frames);}
 }});
test('quiet on only one channel never counts as silence',()=>{
 const w=make({channels:2,blocks:blocks([3,1],[400,2],[6,1])});A.equal(analyze(w).removed,0);
 const v=make({channels:2,blocks:blocks([3,2],[100,0],[6,1])});A.equal(analyze(v).removed,6000);
});
test('clip edges, minimum threshold equality, partial windows and short breaths',()=>{
 for(const seq of [blocks([100,0]),blocks([200,1]),blocks([100,0],[20,1],[150,0]),blocks([5,1],[74,0],[5,1])]){
 const w=make({blocks:seq,partial:13}),p=analyze(w);A.equal(p.removed,0);A.deepEqual(pcm(Q.readWav(Q.waveBuffer(w,p))),pcm(w));}
 const w=make({blocks:blocks([100,0],[5,1],[75,0],[5,1],[150,0]),partial:7});const p=analyze(w);A.equal(p.rows.length,1);A.deepEqual([p.rows[0].a,p.rows[0].b],[8400,14400]);A.equal(p.removed,4000);
});
test('holds merge and subtract intervals and survive threshold changes by overlap',()=>{
 A.deepEqual(Q.ranges([[6,9],[9,10],[0,1],[-1,4],[4,6],[5,4]]),[[0,1],[4,10]]);A.deepEqual(Q.setHold([[4,10]],6,8,false),[[4,6],[8,10]]);A.deepEqual(Q.setHold([[1,4]],3,8,true),[[1,8]]);
 const w=Q.readWav(Q.demo()),m=Q.meter(w);for(const db of [-72,-60,-42,-25,-18]){const p=Q.analyze(w,m,{db,minMs:350,keepMs:100},[[150401,150450]]);A.equal(p.rows.filter(r=>r.held).length,1);A.equal(p.cuts.length,3);}
});
test('source/edit frame maps preserve every surviving sample incl. exact seam and end',()=>{
 const w=make({blocks:blocks([5,1],[90,0],[2,1],[107,0],[5,1])}),p=analyze(w),survive=[];
 for(let f=0;f<w.frames;f++){const c=p.cuts.find(r=>r.s<=f&&f<r.e);if(c){A.equal(Q.sourceToOutput(p,f),c.join);}else survive.push(f);}
 for(let f=0;f<survive.length;f++){A.equal(Q.sourceToOutput(p,survive[f]),f);A.equal(Q.outputToSource(p,f),survive[f]);}
 A.equal(Q.outputToSource(p,p.frames),w.frames);A.equal(Q.sourceToOutput(p,w.frames),p.frames);
});
test('odd sample-rate window rounding and seam-shift do not change retained frames',()=>{
 const w=make({blocks:blocks([4,1],[102,0],[5,1]),rate:11025}),m=Q.meter(w),p=analyze(w);A.equal(m.step,110);
 const r=p.rows[0];A.equal(r.b-r.a-(r.e-r.s),Math.round(11025*.25));A.ok(Math.abs(r.s-r.a-Math.floor(11025*.25/2))<=Math.round(w.rate*.003));
 // A lower-amplitude discontinuity one step off the center should win.
 const a=100,b=2100,keep=100,n=b-a-keep;const synthetic={rate:8000,channels:1,bits:16,align:2};
 const [s,e]=Q.seam(synthetic,a,b,keep,p=>p/2===150+n?.5:p/2===151+n?.01:0);
 A.notEqual(s,150);A.equal(e-s,n);
});
test('honors samples above amplitude threshold; rejects nonfinite float data',()=>{
 const hi=make({blocks:blocks([10,1],[100,0],[10,1]),peak:.009}),lo=make({blocks:blocks([10,1],[100,0],[10,1]),peak:.006});A.equal(analyze(hi).rows.length,1);A.equal(analyze(lo).rows.length,0);
 for(const bad of [NaN,Infinity,-Infinity]){const w=make({code:3,bits:32,blocks:[1,1]});new DataView(w.buf).setFloat32(w.offset+8,bad,true);A.throws(()=>Q.meter(w),/non-finite/);}
});
test('RIFF rejection: compressed, layouts, duplicate chunks, padding, truncation, invalid WAV',()=>{
 const f=chunk('fmt ',fmt()),d=chunk('data',Buffer.alloc(8));for(const payload of [null,new ArrayBuffer(30),riff([d]),riff([f]),riff([f,d,d]),riff([f,f,d]),riff([chunk('fmt ',fmt({code:6})),d]),riff([chunk('fmt ',fmt({channels:3})),d]),riff([chunk('fmt ',fmt({extended:true,mask:8})),d]),riff([chunk('fmt ',fmt({extended:true,valid:12})),d]),riff([chunk('fmt ',fmt({rate:7000})),d]),riff([f,chunk('data',Buffer.alloc(3))])])A.throws(()=>Q.readWav(payload));
 const raw=Buffer.from(riff([f,d]));for(const [i,n] of [[0,0],[8,0],[32,0],[28,0],[4,250],[16,150]]){const copy=Buffer.from(raw);copy[i]=n;A.throws(()=>Q.readWav(ab(copy)));}
 const noPad=Buffer.from(riff([chunk('fmt ',fmt({bits:8})),chunk('data',Buffer.from([0]))])).subarray(0,45);noPad.writeUInt32LE(37,4);A.throws(()=>Q.readWav(ab(noPad)),/padding/);
});
test('bounded input and invalid configurations rejected',()=>{
 A.throws(()=>Q.readWav(new ArrayBuffer(Q.MAX_BYTES+1)),/64 MiB/);const long=riff([chunk('fmt ',fmt({bits:8})),chunk('data',Buffer.alloc(8000*Q.MAX_SECONDS+1))]);A.throws(()=>Q.readWav(long),/45 minutes/);
 for(const c of [{db:-74,minMs:750,keepMs:50},{db:-17,minMs:750,keepMs:50},{db:-42,minMs:100,keepMs:20},{db:-42,minMs:5001,keepMs:200},{db:-42,minMs:250,keepMs:250},{db:-42,minMs:250,keepMs:19},{db:NaN,minMs:250,keepMs:20}])A.throws(()=>Q.config(c));A.deepEqual(Q.config({db:-72,minMs:250,keepMs:20}),{db:-72,minMs:250,keepMs:20});
});
test('envelopes fill the corresponding output bins without negative or nonfinite values',()=>{
 const w=make({blocks:blocks([2,1],[80,0],[2,1],[100,0],[9,1])}),m=Q.meter(w),p=analyze(w),n=223,e=Q.envelope(w,m,p,n);
 const independent=Q.meter(Q.readWav(Q.waveBuffer(w,p)));
 A.equal(e.src.length,n);A.equal(e.out.length,n);for(const a of [e.src,e.out]){A.ok(a.every(x=>Number.isFinite(x)&&x>=0&&x<=1));A.ok(a[0]>.5);A.ok(a.at(-1)>.5);}
 A.ok(independent.peaks.some(x=>x===0));const noCut=Q.analyze(w,m,{db:-42,minMs:5000,keepMs:250});const both=Q.envelope(w,m,noCut,n);A.deepEqual(both.src,both.out);
});
test('300 seeded annotation cases vs independent span, retained-duration and output-byte oracle',()=>{
 let seed=1941106;const rnd=limit=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%limit;};
 for(let i=0;i<300;i++){const ch=1+rnd(2),bits=[8,16,24,32][rnd(4)],k=3+rnd(7),minMs=[250,350,500,1000][rnd(4)],keepMs=[20,50,120,200][rnd(4)];let bs=[],spans=[];
 for(let j=0;j<k;j++){const active=j%2===1,len=1+rnd(145),a=bs.length*80;bs.push(...Array(len).fill(active?1<<rnd(ch):0));if(!active&&j&&j+1<k&&len*10>=minMs)spans.push([a,bs.length*80]);}
 const w=make({blocks:bs,bits,channels:ch}),p=Q.analyze(w,Q.meter(w),{db:-37,minMs,keepMs}),retain=keepMs*8;A.deepEqual(p.rows.map(r=>[r.a,r.b]),spans);A.equal(p.removed,spans.reduce((z,[a,b])=>z+b-a-retain,0));const parts=[];let last=0;
 for(const [a,b] of spans){parts.push(pcm(w).subarray(last*w.align,(a+Math.floor(retain/2))*w.align));last=b-Math.ceil(retain/2);}
 parts.push(pcm(w).subarray(last*w.align));A.deepEqual(pcm(Q.readWav(Q.waveBuffer(w,p))),Buffer.concat(parts));
 }
});
