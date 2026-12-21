/* Quietspool's offline audio core. Boundaries are zero-based PCM sample frames. */
'use strict';
function quietspoolCore() {
  const MAX_BYTES = 64*1024*1024, MAX_SECONDS = 2700, DEFAULTS = {db:-42,minMs:750,keepMs:250};
  function fail(msg) { throw Error(msg); }
  function chars(d,p,n) { let s=''; for (let i=0;i<n;i++) s+=String.fromCharCode(d.getUint8(p+i)); return s; }
  function put(d,p,s) { for(let i=0;i<s.length;i++) d.setUint8(p+i,s.charCodeAt(i)); }
  function readWav(buf) {
    if (!(buf instanceof ArrayBuffer) || buf.byteLength<44) fail('This file is too short to be a WAV.');
    if (buf.byteLength>MAX_BYTES) fail('Choose a WAV of 64 MiB or less.');
    const d=new DataView(buf), end=8+d.getUint32(4,true);
    if(chars(d,0,4)!=='RIFF'||chars(d,8,4)!=='WAVE') fail('Choose a little-endian RIFF/WAVE file, not a renamed MP3.');
    if(end<44||end>buf.byteLength) fail('The WAV header describes missing or truncated audio.');
    let fmt=null, data=null, count=0;
    for(let at=12;at<end;) {
      if(at+8>end || ++count>65536) fail('Invalid WAV chunk directory.');
      const name=chars(d,at,4), size=d.getUint32(at+4,true), p=at+8, next=p+size+(size%2);
      if(next>end) fail('A WAV chunk is truncated or missing its padding.');
      if(name==='fmt ') {
        if(fmt||size<16) fail('The WAV needs exactly one valid format chunk.');
        let code=d.getUint16(p,true);
        const channels=d.getUint16(p+2,true), rate=d.getUint32(p+4,true), align=d.getUint16(p+12,true), bits=d.getUint16(p+14,true);
        if(code===65534) {
          if(size<40||d.getUint16(p+16,true)<22||18+d.getUint16(p+16,true)>size) fail('Invalid extensible WAV format.');
          const valid=d.getUint16(p+18,true),mask=d.getUint32(p+20,true), subtype=d.getUint32(p+24,true);
          const guidTail=[0,0,16,0,128,0,0,170,0,56,155,113];
          if(!guidTail.every((b,i)=>d.getUint8(p+28+i)===b)||valid!==bits||(mask!==0 && !(channels===1&&[1,4].includes(mask)) && !(channels===2&&mask===3))) fail('Unsupported extended sample format or channel layout.');
          code=subtype;
        }
        if((code!==1&&code!==3)||(code===1&&![8,16,24,32].includes(bits))||(code===3&&bits!==32)) fail('Use uncompressed 8/16/24/32-bit PCM or 32-bit float WAV.');
        if(channels!==1&&channels!==2) fail('Choose a mono or stereo WAV.');
        if(rate<8000||rate>192000||align!==channels*bits/8||d.getUint32(p+8,true)!==rate*align) fail('Unsupported sample rate or inconsistent frame size.');
        fmt={code,channels,rate,align,bits};
      } else if(name==='data'){
        if(data) fail('Multiple WAV data chunks are not supported.');
        data={offset:p,bytes:size};
      }
      at=next;
    }
    if(!fmt||!data||!data.bytes||data.bytes%fmt.align) fail('No complete audio frames in this WAV.');
    const frames=data.bytes/fmt.align;
    if(frames/fmt.rate>MAX_SECONDS) fail('Choose a recording up to 45 minutes long.');
    return {...fmt,...data,frames,buf};
  }
  function reader(w) {
    const d=new DataView(w.buf,w.offset,w.bytes);
    if(w.code===3) return p=>{const v=d.getFloat32(p,true);if(!Number.isFinite(v))fail('The WAV contains non-finite audio samples.');return v;};
    if(w.bits===8)return p=>(d.getUint8(p)-128)/128;
    if(w.bits===16)return p=>d.getInt16(p,true)/32768;
    if(w.bits===24)return p=>((d.getUint8(p)<<8 | d.getUint8(p+1)<<16 | d.getInt8(p+2)<<24)>>8)/8388608;
    return p=>d.getInt32(p,true)/2147483648;
  }
  function meter(w) {
    const step=Math.max(1,Math.round(w.rate/100)), peaks=new Float32Array(Math.ceil(w.frames/step)), sample=reader(w), width=w.bits/8;
    let p=0;
    for(let j=0;j<peaks.length;j++){
      const n=Math.min(step,w.frames-j*step)*w.channels; let v=0;
      for(let k=0;k<n;k++,p+=width) v=Math.max(v,Math.abs(sample(p)));
      peaks[j]=v;
    }
    return {step,peaks};
  }
  function config(c=DEFAULTS) {
    const {db,minMs,keepMs}=c;
    if(!Number.isInteger(db)||db< -72||db> -18||!Number.isInteger(minMs)||minMs<250||minMs>5000||!Number.isInteger(keepMs)||keepMs<20||keepMs>=minMs) fail('Retained room must be shorter than the minimum pause.');
    return {db,minMs,keepMs};
  }
  function ranges(xs) {
    const sorted=xs.map(a=>[a[0],a[1]]).filter(([a,b])=>Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a>=0&&a<b).sort((a,b)=>a[0]-b[0]);
    const out=[];for(const [a,b] of sorted){const v=out.at(-1);if(v&&a<=v[1])v[1]=Math.max(v[1],b);else out.push([a,b]);}return out;
  }
  function setHold(held,a,b,on) {
    return on?ranges([...held,[a,b]]):ranges(held.flatMap(([x,y])=>y<=a||x>=b?[[x,y]]:[[x,a],[b,y]]));
  }
  function seam(w,a,b,keep,sample) {
    const left=Math.floor(keep/2), right=keep-left, n=b-a-keep;
    const pivot=a+left, radius=Math.min(Math.round(w.rate*.003),left,right);
    let best=pivot,bestScore=Infinity;
    // Shift both ends together: the result is always exactly 'keep' frames.
    for(let abs=0;abs<=radius;abs++)for(const delta of (abs?[abs,-abs]:[0])){
      const s=pivot+delta;let score=0;
      for(let ch=0;ch<w.channels;ch++){
        const l=sample((s-1)*w.align+ch*w.bits/8),r=sample((s+n)*w.align+ch*w.bits/8);
        score=Math.max(score,Math.abs(l-r));
      }
      if(score<bestScore){best=s;bestScore=score;if(score===0)return [best,best+n];}
    }
    return [best,best+n];
  }
  function analyze(w,m,c=DEFAULTS,held=[]) {
    c=config(c);held=ranges(held);const threshold=10**(c.db/20);
    const min=Math.ceil(w.rate*c.minMs/1000), keep=Math.round(w.rate*c.keepMs/1000);
    const rows=[], cuts=[], sample=reader(w);let began=-1,removed=0,hi=0;
    function finish(b){
      const a=began;began=-1;
      if(a<=0||b>=w.frames||b-a<min||b-a<=keep)return;
      while(hi<held.length&&held[hi][1]<=a)hi++;
      const protectedGap=hi<held.length&&held[hi][0]<b;
      const [s,e]=seam(w,a,b,keep,sample);
      const row={a,b,s,e,held:protectedGap,join:s-removed};
      rows.push(row);
      if(!protectedGap){cuts.push(row);removed+=e-s;}
    }
    for(let j=0;j<m.peaks.length;j++){
      if(m.peaks[j]<=threshold){if(began<0)began=j*m.step;}
      else if(began>=0)finish(j*m.step);
    }
    // A final quiet run deliberately has no right-hand signal; never cut it.
    return {cfg:c,rows,cuts,removed,frames:w.frames-removed};
  }
  function sourceToOutput(plan,t){
    let removed=0;for(const {s,e} of plan.cuts){if(t<s)break;if(t<e)return s-removed;removed+=e-s;}return t-removed;
  }
  function outputToSource(plan,t){
    let removed=0;for(const {s,e} of plan.cuts){if(t<s-removed)break;removed+=e-s;}return t+removed;
  }
  function waveBuffer(w,plan) {
    const cuts=plan?.cuts||[], frames=plan?.frames??w.frames, len=frames*w.align;
    // IEEE-float uses WAVEFORMATEX + a fact chunk. Ancillary source chunks are not copied.
    const off=w.code===3?58:44, result=new ArrayBuffer(off+len+(len%2)), out=new Uint8Array(result), d=new DataView(result);
    put(d,0,'RIFF');d.setUint32(4,result.byteLength-8,true);put(d,8,'WAVE');put(d,12,'fmt ');
    d.setUint32(16,w.code===3?18:16,true);d.setUint16(20,w.code,true);d.setUint16(22,w.channels,true);d.setUint32(24,w.rate,true);d.setUint32(28,w.rate*w.align,true);d.setUint16(32,w.align,true);d.setUint16(34,w.bits,true);
    if(w.code===3){d.setUint16(36,0,true);put(d,38,'fact');d.setUint32(42,4,true);d.setUint32(46,frames,true);}
    put(d,off-8,'data');d.setUint32(off-4,len,true);
    const pcm=new Uint8Array(w.buf,w.offset,w.bytes);let write=off,read=0;
    for(const {s,e} of cuts){const bytes=s*w.align;out.set(pcm.subarray(read,bytes),write);write+=bytes-read;read=e*w.align;}
    out.set(pcm.subarray(read),write);return result;
  }
  function audit(w,plan) {
    const fields='pause,decision,start_frame,end_frame_exclusive,cut_start_frame,cut_end_frame_exclusive,output_join_frame,removed_frames,sample_rate_hz,threshold_dbfs,minimum_pause_ms,retained_room_ms';
    return [fields,...plan.rows.map(({a,b,s,e,held,join},i)=>[i+1,held?'keep':'shorten',a,b,held?'':s,held?'':e,held?'':join,held?0:e-s,w.rate,plan.cfg.db,plan.cfg.minMs,plan.cfg.keepMs].join(','))].join('\r\n')+'\r\n';
  }
  function envelope(w,m,plan,n=920) {
    const src=new Float32Array(n), out=new Float32Array(n);
    function add(x,a,b,total,pk){
      if(a>=b)return;
      const from=Math.max(0,Math.floor(a*n/total)),to=Math.min(n-1,Math.ceil(b*n/total)-1);
      for(let k=from;k<=to;k++)x[k]=Math.max(x[k],pk);
    }
    let ci=0,shift=0;
    for(let j=0;j<m.peaks.length;j++){
      let a=j*m.step;const b=Math.min(w.frames,a+m.step),pk=m.peaks[j];
      add(src,a,b,w.frames,pk);
      while(a<b){
        const cut=plan.cuts[ci];
        if(!cut||cut.s>=b){add(out,a-shift,b-shift,plan.frames,pk);break;}
        if(a<cut.s){add(out,a-shift,cut.s-shift,plan.frames,pk);a=cut.s;}
        if(b<=cut.e)break;
        shift+=cut.e-cut.s;ci++;a=Math.max(a,cut.e);
      }
    }
    return {src,out};
  }
  function demo(){
    const rate=16000,frames=rate*28, align=2,buf=new ArrayBuffer(frames*align),d=new DataView(buf);
    const groups=[[.2,4.6,180],[5.65,9.4,226],[12.4,17,201],[18.55,22.9,251],[25.65,27.65,190]];
    for(const [start,end,hz] of groups){
      for(let i=Math.round(start*rate);i<Math.round(end*rate);i++){
        const t=i/rate-start,fade=Math.min(1,t/.012,(end-start-t)/.012);
        const amp=.17+.5*Math.pow(.5+.5*Math.sin(2*Math.PI*t*1.55+1.8*Math.sin(t)),2);
        const h=2*Math.PI*(t*hz+.42*Math.sin(t*9));
        d.setInt16(i*2,Math.round(26000*amp*fade*(.76*Math.sin(h)+.16*Math.sin(2*h)+.08*Math.sin(4*h))),true);
      }
    }
    return waveBuffer({code:1,channels:1,rate,align,bits:16,offset:0,bytes:buf.byteLength,frames,buf});
  }
  return {MAX_BYTES,MAX_SECONDS,DEFAULTS,readWav,reader,meter,config,ranges,setHold,seam,analyze,sourceToOutput,outputToSource,waveBuffer,audit,envelope,demo};
}
if(typeof module!=='undefined'&&module.exports)module.exports=quietspoolCore();
