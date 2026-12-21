'use strict';
const Q=quietspoolCore();let w,m;
self.onmessage=event=>{
  const {type,seq}=event.data;
  try{
    if(type==='load'){
      const input=event.data.demo?Q.demo():event.data.buffer;
      w=Q.readWav(input);m=Q.meter(w);
      const {code,channels,rate,bits,frames}=w, source=Q.waveBuffer(w);
      self.postMessage({type:'loaded',meta:{code,channels,rate,bits,frames},source},[source]);return;
    }
    if(type==='plan'){
      const plan=Q.analyze(w,m,event.data.cfg,event.data.holds);
      const {src,out}=Q.envelope(w,m,plan), rendered=Q.waveBuffer(w,plan);
      self.postMessage({type:'planned',seq,plan,src,out,rendered,csv:Q.audit(w,plan)},[src.buffer,out.buffer,rendered]);
    }
  }catch(error){self.postMessage({type:'fail',seq,message:error.message||'Unable to process this WAV.'});}
};
