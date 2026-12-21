'use strict';
(()=>{
 const Q=quietspoolCore(), $=id=>document.getElementById(id), S='http://www.w3.org/2000/svg';
 const sourceCode=quietspoolCore.toString()+'\n'+WORKER_SOURCE, workerURL=URL.createObjectURL(new Blob([sourceCode],{type:'text/javascript'}));
 const player=$('player'), pageSize=6; let current=null, loading=null, generation=0, sequence=0, timer, mode='edit', pg=0, mapTag=0, dragDepth=0;
 const time=s=>{const v=Math.round(s*100);return String(Math.floor(v/6000)).padStart(2,'0')+':'+String(Math.floor(v/100)%60).padStart(2,'0')+'.'+String(v%100).padStart(2,'0');};
 const sec=(f,r)=>(f/r).toFixed(2)+' s'; const say=s=>{$('status').textContent=s;};
 const warn=s=>{$('error').textContent=s;$('error').hidden=!s;};
 function busy(){const pending=!!loading||!!current?.busy||!current?.plan; for(const id of ['wav','csv','listenSource','listenEdit'])$(id).disabled=pending;
  for(const id of ['threshold','minimum','retain'])$(id).disabled=!!loading||!current;
  for(const b of $('rows').querySelectorAll('button'))b.disabled=pending; $('scope').setAttribute('aria-busy',String(pending));}
 const userCfg=()=>({db:Number($('threshold').value),minMs:Number($('minimum').value),keepMs:Number($('retain').value)});
 function syncCfg(){const min=Number($('minimum').value);for(const o of $('retain').options)o.disabled=Number(o.value)>=min;
  if(Number($('retain').value)>=min)$('retain').value=String([...$('retain').options].filter(o=>!o.disabled).at(-1).value);
  $('db').textContent=$('threshold').value.replace('-','−')+' dBFS';$('threshold').setAttribute('aria-valuetext',$('db').textContent);}
 function defaults(){const c=Q.DEFAULTS;$('threshold').value=c.db;$('minimum').value=c.minMs;$('retain').value=c.keepMs;syncCfg();}
 function teardown(s){if(!s)return;s.worker?.terminate();for(const k of ['original','edit','csvUrl'])if(s[k])URL.revokeObjectURL(s[k]);}
 function dispatch(s){if(s!==current||loading||s.inFlight||!s.pending)return;const msg=s.pending;s.pending=null;s.inFlight=msg.seq;s.worker.postMessage(msg);}
 function schedule(ms=0){if(!current||loading)return;const s=current;const seq=++sequence;s.seq=seq;s.busy=true;s.pending=null;player.pause();busy();clearTimeout(timer);timer=setTimeout(()=>{if(current===s&&!loading){s.pending={type:'plan',seq,cfg:userCfg(),holds:s.holds};dispatch(s);}},ms);}
 function setAudio(desired,frame,play=false){
   if(!current?.plan)return;const s=current,p=s.plan;mode=desired;$('previewNote').hidden=true;const url=desired==='edit'?s.edit:s.original;
   const target=desired==='edit'?Q.sourceToOutput(p,frame):frame;const t=Math.min(target/s.meta.rate,desired==='edit'?p.frames/s.meta.rate:s.meta.frames/s.meta.rate);
   const pos=++mapTag;player.pause();player.onloadedmetadata=null;
   const apply=()=>{if(pos!==mapTag||current!==s)return;try{player.currentTime=t;}catch{}if(play)player.play().catch(()=>say('Use Play in the audio controls to audition.'));};
   if(player.getAttribute('src')!==url){player.onloadedmetadata=apply;player.src=url;player.load();}else if(player.readyState>=1)apply();else player.onloadedmetadata=apply;
   $('listenSource').setAttribute('aria-pressed',String(desired==='source'));$('listenEdit').setAttribute('aria-pressed',String(desired==='edit'));
 }
 function atSource(){if(!current?.plan)return 0;const f=Math.round((player.currentTime||0)*current.meta.rate);return mode==='edit'?Q.outputToSource(current.plan,f):f;}
 function svgNode(tag,attrs){const el=document.createElementNS(S,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));return el;}
 function wave(svg,values,total,rows,isOutput){
   svg.replaceChildren();const box=(x,w,color,opacity)=>svg.append(svgNode('rect',{x,y:0,width:w,height:46,fill:color,opacity}));
   // Bound marker work independently of recording duration. Dense edits share a column.
   const bins=new Uint8Array(920);for(const r of rows){if(r.held)continue;const a=isOutput?r.join:r.s,b=isOutput?a:r.e;const first=Math.max(0,Math.min(919,Math.floor(a*920/total)));
    bins.fill(1,first,Math.min(920,Math.max(first+1,Math.ceil(b*920/total))));}
   for(let i=0;i<bins.length;){if(!bins[i]){i++;continue;}let j=i+1;while(j<bins.length&&bins[j])j++;box(i,j-i,'#efa674',isOutput?.76:.35);i=j;}
   svg.append(svgNode('path',{d:'M0 23H920',stroke:'#78948a','stroke-width':.5}));let d='';
   for(let i=0;i<values.length;i+=2){const amp=Math.min(1,Math.max(values[i]||0,values[i+1]||0))*20;d+='M'+i+' '+(23-amp).toFixed(2)+'v'+(amp*2).toFixed(2);}
   svg.append(svgNode('path',{d,stroke:isOutput?'#c6e4af':'#86bca8','stroke-width':1.6}));
 }
 function button(label,cls){const el=document.createElement('button');el.type='button';el.textContent=label;el.className=cls;return el;}
 function ledger(focusIndex){const s=current,p=s.plan,rate=s.meta.rate,pages=Math.max(1,Math.ceil(p.rows.length/pageSize));pg=Math.max(0,Math.min(pg,pages-1));
   $('rows').replaceChildren();$('empty').hidden=!!p.rows.length;$('count').textContent=p.rows.length+(p.rows.length===1?' pause':' pauses');
   p.rows.slice(pg*pageSize,(pg+1)*pageSize).forEach((r,k)=>{const at=pg*pageSize+k,tr=document.createElement('tr');
     const td=()=>{const el=document.createElement('td');tr.append(el);return el;};
     const cue=button('▷ '+time(r.a/rate),'cue');cue.setAttribute('aria-label','Audition pause '+(at+1)+' in the source at '+time(r.a/rate));cue.onclick=()=>setAudio('source',Math.max(0,r.a-Math.round(rate*.45)),true);td().append(cue);
     td().textContent=sec(r.b-r.a,rate);td().textContent=sec(r.held?0:r.e-r.s,rate);
     const keep=button(r.held?'Kept':'Keep','decision');keep.setAttribute('aria-label','Keep pause '+(at+1)+' unchanged');keep.setAttribute('aria-pressed',String(r.held));keep.dataset.at=at;
     keep.onclick=()=>{s.holds=Q.setHold(s.holds,r.a,r.b,!r.held);s.focusAt=at;schedule();};td().append(keep);$('rows').append(tr);
   });$('paging').hidden=pages<=1;$('page').textContent=(pg+1)+' / '+pages;$('prev').disabled=pg===0;$('next').disabled=pg>=pages-1;
   if(Number.isInteger(focusIndex))$('rows').querySelector('[data-at="'+focusIndex+'"]')?.focus();
 }
 function installMessage(s,msg){
   if((msg.type==='planned'||msg.type==='fail')&&msg.seq!==undefined&&s.inFlight===msg.seq){s.inFlight=null;dispatch(s);}
   if(msg.type==='fail'){if(s===loading){loading=null;teardown(s);if(current&&(!current.plan||current.busy))schedule();}else if(s===current){if(msg.seq!==s.seq)return;s.busy=true;}else return;
     warn(msg.message);busy();return;}
   if(msg.type==='loaded'&&s===loading){
     const old=current;loading=null;current=s;s.meta=msg.meta;s.original=URL.createObjectURL(new Blob([msg.source],{type:'audio/wav'}));s.holds=[];s.plan=null;pg=0;mode='edit';player.pause();player.removeAttribute('src');player.load();teardown(old);defaults();warn('');
     $('fileName').textContent=s.name;$('meta').textContent=(s.isDemo?'SYNTHETIC DEMO':'LOCAL WAV')+' / '+(s.meta.channels===1?'MONO':'STEREO')+' / '+(s.meta.rate/1000)+' kHz / '+s.meta.bits+'-bit'+(s.meta.code===3?' float':' PCM');
     $('before').textContent=time(s.meta.frames/s.meta.rate);$('after').textContent='…';$('saved').textContent='…';$('count').textContent='Analyzing';$('rows').replaceChildren();$('empty').hidden=true;$('paging').hidden=true;$('wave0').replaceChildren();$('wave1').replaceChildren();schedule();return;
   }
   if(msg.type!=='planned'||s!==current||msg.seq!==s.seq)return;
   const pos=atSource(),prevURL=s.edit,prevCSV=s.csvUrl; s.busy=false;s.plan=msg.plan;s.edit=URL.createObjectURL(new Blob([msg.rendered],{type:'audio/wav'}));s.csvUrl=URL.createObjectURL(new Blob([msg.csv],{type:'text/csv;charset=utf-8'}));
   $('after').textContent=time(s.plan.frames/s.meta.rate);$('saved').textContent=sec(s.plan.removed,s.meta.rate);wave($('wave0'),msg.src,s.meta.frames,s.plan.rows,false);wave($('wave1'),msg.out,s.plan.frames,s.plan.rows,true);
   ledger(s.focusAt);delete s.focusAt;setAudio(mode,Math.min(pos,s.meta.frames));busy();if(prevURL)URL.revokeObjectURL(prevURL);if(prevCSV)URL.revokeObjectURL(prevCSV);
   say('Edit ready. '+s.plan.cuts.length+' pauses shortened; '+sec(s.plan.removed,s.meta.rate)+' saved.');
 }
 async function load(file=null){
   warn('');if(file&&file.size>Q.MAX_BYTES){warn('Choose a WAV of 64 MiB or less.');return;}
   clearTimeout(timer);const gen=++generation;teardown(loading);const w=new Worker(workerURL),s={worker:w,isDemo:!file,name:file?file.name:'The Sunday tape'};loading=s;player.pause();busy();say('Analyzing '+s.name+' locally.');
   w.onmessage=e=>installMessage(s,e.data);w.onerror=()=>{if(s===loading||s===current)installMessage(s,{type:'fail',seq:s.seq,message:'The local audio worker could not run. Try reopening this file in a current desktop browser.'});};
   try{if(file){const buffer=await file.arrayBuffer();if(gen!==generation)return;w.postMessage({type:'load',buffer},[buffer]);}else w.postMessage({type:'load',demo:true});}
   catch{if(gen===generation)installMessage(s,{type:'fail',message:'Unable to read that file. Your previous recording was not replaced.'});}
 }
 player.addEventListener('error',()=>{if(player.getAttribute('src')&&current?.plan)$('previewNote').hidden=false;});
 $('open').onclick=()=>$('file').click();$('file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)load(f);};
 $('demo').onclick=()=>{if(current&&!current.isDemo&&!confirm('Replace the current session with the synthetic demo? Your saved files are not changed.'))return;load();};
 $('prev').onclick=()=>{pg--;ledger();};$('next').onclick=()=>{pg++;ledger();};
 for(const id of ['threshold','minimum','retain'])$(id).addEventListener(id==='threshold'?'input':'change',()=>{syncCfg();pg=0;schedule(id==='threshold'?90:0);});
 $('listenEdit').onclick=()=>setAudio('edit',atSource(),!player.paused);$('listenSource').onclick=()=>setAudio('source',atSource(),!player.paused);
 function save(kind){const s=current;if(!s||s.busy||loading)return;const name=(s.isDemo?'the-sunday-tape':s.name.replace(/\.wav$/i,'')).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100)||'recording';
  const a=document.createElement('a');a.href=kind==='wav'?s.edit:s.csvUrl;a.download=name+(kind==='wav'?'.quietspool.wav':'.quietspool.cuts.csv');document.body.append(a);a.click();a.remove();say('Prepared '+a.download+'.');}
 $('wav').onclick=()=>save('wav');$('csv').onclick=()=>save('csv');
 document.addEventListener('dragenter',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();dragDepth++;document.body.classList.add('drag');}});
 document.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();});
 document.addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;document.body.classList.remove('drag');}});
 document.addEventListener('drop',e=>{if(!e.dataTransfer.types.includes('Files'))return;e.preventDefault();dragDepth=0;document.body.classList.remove('drag');const f=e.dataTransfer.files;if(f.length!==1){warn('Drop one WAV at a time.');return;}load(f[0]);});
 if(typeof Worker==='undefined'){warn('This browser does not support local background workers. Open the HTML in a current desktop browser.');return;}load();
})();
