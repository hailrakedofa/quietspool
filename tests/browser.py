"""Offline end-to-end checks for the distributed HTML. Optional axe is supplied by the tester."""
import argparse, csv, io, json, math, os, re, struct, tempfile, time, wave
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
opt = argparse.ArgumentParser()
opt.add_argument('--chromium', default=os.getenv('CHROMIUM_PATH'))
opt.add_argument('--axe', type=Path)
opt.add_argument('--screenshot', type=Path)
opt.add_argument('--mobile-screenshot', type=Path)
opt.add_argument('--stress',action='store_true',help='Include a generated 180-second, 48 kHz stereo WAV (about 33 MiB).')
opt.add_argument('--html', type=Path, default=ROOT / 'Quietspool.html')
args = opt.parse_args()
checks = 0
axe_runs = 0

def ck(ok, label):
    global checks
    if not ok: raise AssertionError(label)
    checks += 1

def eventually(p, fn, timeout=5):
    end = time.monotonic()+timeout
    while time.monotonic() < end:
        if fn(): return True
        p.wait_for_timeout(35)
    return bool(fn())

def wavfixture(segments, channels=2):
    """Each pair is (centiseconds, mask of channels carrying nonzero samples)."""
    raw=bytearray()
    for length,mask in segments:
        for f in range(80*length):
            for ch in range(channels):
                raw.extend(struct.pack('<h',(9000 if f%2 else -9000) if mask & (1<<ch) else 0))
    with io.BytesIO() as fp:
        with wave.open(fp,'wb') as w:
            w.setparams((channels,2,8000,0,'NONE','not compressed'));w.writeframes(raw)
        return fp.getvalue(),bytes(raw)

def wavparse(blob):
    with wave.open(io.BytesIO(blob),'rb') as w: return (w.getparams(),w.readframes(w.getnframes()))

def audit(p):
    global axe_runs
    if not args.axe: return
    p.add_script_tag(path=str(args.axe))
    result = p.evaluate("""async () => {const result=await axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}});return {violations:result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]), incomplete:result.incomplete.map(x=>x.id)};}""")
    ck(not result['violations'], 'axe WCAG A/AA: '+str(result))
    axe_runs+=1

def setfile(p,name,buf):
    p.locator('#file').set_input_files({'name':name,'mimeType':'audio/wav','buffer':buf})
    expect(p.locator('#fileName')).to_have_text(name, timeout=8000)
    expect(p.locator('#wav')).to_be_enabled(timeout=8000)

def download(p, ident):
    with p.expect_download() as d: p.locator('#'+ident).click()
    item=d.value;ck(item.failure() is None,'real browser download succeeded')
    return item.suggested_filename,Path(item.path()).read_bytes()

def getcsv(p):
    name,b=download(p,'csv');return name,list(csv.DictReader(io.StringIO(b.decode('utf8'),newline='')))

def state(p,before,after,saved,pauses):
    for k,v in [('before',before),('after',after),('saved',saved),('count',pauses)]:
        expect(p.locator('#'+k)).to_have_text(v, timeout=9000);ck(True,k+': '+v)
    expect(p.locator('#wav')).to_be_enabled(timeout=7000)

def start(p):
    p.goto(args.html.resolve().as_uri());state(p,'00:28.00','00:20.65','7.35 s','4 pauses')

def main():
    with sync_playwright() as pw:
        launch={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
        if args.chromium: launch['executable_path']=args.chromium
        b=pw.chromium.launch(**launch)
        print('Browser: Chromium',b.version,flush=True)
        ctx=b.new_context(viewport={'width':1280,'height':920},device_scale_factor=1,accept_downloads=True)
        ctx.set_offline(True);p=ctx.new_page()
        errors=[];network=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:','ws:','wss:','data:')) else None)
        start(p);ck(p.title()=='Quietspool · Pause editor','native title')
        ck(p.locator('table tbody tr').count()==4,'four actual rows')
        ck(len(p.locator('svg.wave path').all())==4,'two visible original/edited plots')
        ck(p.locator('#wave0 rect').count()==4,'source bands')
        ck(p.locator('#wave1 rect').count()==4,'output join marks')
        ck(eventually(p,lambda: p.locator('#player').evaluate('a=>a.readyState>=1 && Math.abs(a.duration-20.65)<.001')),'real WAV decoded in audio player')
        if args.screenshot: p.screenshot(path=str(args.screenshot),full_page=True)
        audit(p)
        name,blob=download(p,'wav');wp,pcm=wavparse(blob)
        ck(name=='the-sunday-tape.quietspool.wav','export name');ck((wp.nchannels,wp.framerate,wp.sampwidth,wp.nframes)==(1,16000,2,330400),'actual WAV header');ck(len(blob)==660844,'actual WAV bytes')
        n,ed=getcsv(p);ck(n=='the-sunday-tape.quietspool.cuts.csv','CSV name')
        ck(len(ed)==4 and all(x['decision']=='shorten' for x in ed),'four CSV cuts')
        ck(sum(int(x['removed_frames']) for x in ed)==117600,'CSV saved sample count')
        keep=p.get_by_role('button',name='Keep pause 2 unchanged');keep.click()
        state(p,'00:28.00','00:23.40','4.60 s','4 pauses');ck(keep.get_attribute('aria-pressed')=='true','toggle state')
        ck(keep.evaluate("e=>e===document.activeElement"),'retains keyboard focus after rendering')
        _,held=getcsv(p);ck(held[1]['decision']=='keep' and held[1]['output_join_frame']=='','protected row recorded')
        ck(p.locator('#wave0 rect').count()==3,'protected gap unshaded')
        p.locator('#threshold').focus();p.keyboard.press('ArrowRight');expect(p.locator('#db')).to_have_text('−41 dBFS')
        expect(p.locator('#wav')).to_be_enabled();ck(keep.get_attribute('aria-pressed')=='true','hold preserved when threshold changes')
        p.locator('#minimum').select_option('2000');state(p,'00:28.00','00:25.50','2.50 s','2 pauses')
        p.locator('#minimum').select_option('350');p.locator('#retain').select_option('100');state(p,'00:28.00','00:22.95','5.05 s','4 pauses')
        ck(p.locator('#retain option[value="350"]').is_disabled() and p.locator('#retain option[value="500"]').is_disabled(),'invalid keep durations disabled')
        p.locator('#demo').click();state(p,'00:28.00','00:20.65','7.35 s','4 pauses')
        p.locator('#listenSource').click()
        ck(eventually(p,lambda:p.locator('#player').evaluate("a=>a.readyState>=1 && a.duration===28")),'decoded full source')
        p.locator('#player').evaluate('a=>{a.currentTime=10;}')
        p.locator('#listenEdit').click()
        ck(eventually(p,lambda:p.locator('#player').evaluate("a=>a.readyState>=1 && Math.abs(a.currentTime-8.725)<.01")),'source inside cut maps to edited join')
        p.locator('#listenSource').click()
        ck(eventually(p,lambda:p.locator('#player').evaluate("a=>a.readyState>=1 && Math.abs(a.currentTime-12.275)<.01")),'edited join maps forward to next surviving source sample')
        cue=p.get_by_role('button',name=re.compile('Audition pause 3 '))
        cue.click()
        ck(eventually(p,lambda:p.locator('#player').evaluate("a=>!a.paused && a.currentTime>=16.55 && a.currentTime<17.5")),'context audition really plays ahead of the requested pause')
        p.locator('#player').evaluate('a=>a.pause()')
        # No network is available; all following imports are synthetic and local as well.
        seg=[(10,0),(30,3),(100,2),(20,3),(75,0),(20,1),(100,0),(30,2),(30,0)]
        buf,raw=wavfixture(seg);filename='Lesson 07.wav';setfile(p,filename,buf)
        state(p,'00:04.15','00:02.90','1.25 s','2 pauses')
        name,out=download(p,'wav');params,result=wavparse(out)
        ck(name=='Lesson 07.quietspool.wav','user file export name');ck((params.nchannels,params.sampwidth,params.framerate,params.nframes)==(2,2,8000,23200),'imported stereo format retained')
        # Two quiet spans at 1.60–2.35 and 2.55–3.55. With 250 ms retention half is kept on each side.
        keepbytes=raw[:13800*4]+raw[17800*4:21400*4]+raw[27400*4:]
        ck(result==keepbytes,'all retained stereo PCM frames equal independent splice, including right-only material')
        _,ed=getcsv(p);ck([(int(x['start_frame']),int(x['end_frame_exclusive'])) for x in ed]==[(12800,18800),(20400,28400)],'source coordinates from downloaded CSV')
        p.locator('#file').set_input_files({'name':'bad.wav','mimeType':'audio/wav','buffer':b'not a wav'})
        expect(p.locator('#error')).to_contain_text('too short');ck(p.locator('#fileName').inner_text()==filename,'rejected file leaves prior work in place')
        expect(p.locator('#wav')).to_be_enabled();_,afterBad=download(p,'wav');ck(afterBad==out,'rejected selection never replaces prior export')
        # Intentional demo reset is cancelable.
        p.once('dialog', lambda dialog:dialog.dismiss());p.locator('#demo').click();ck(p.locator('#fileName').inner_text()==filename,'cancel preserves session')
        # No interior silence, including all-quiet and leading/trailing quiet.
        for i,parts in enumerate([[(120,0)],[(110,0),(40,3),(105,0)],[(50,3)],[(20,1),(74,0),(20,2)]]):
            w,original=wavfixture(parts);setfile(p,'Boundary '+str(i)+'.wav',w)
            ck(p.locator('#count').inner_text()=='0 pauses','boundary candidates rejected '+str(i))
            ck(p.locator('#empty').is_visible(),'empty-state guidance')
            _,result=download(p,'wav');ck(wavparse(result)[1]==original,'no-cut PCM unchanged '+str(i))
            _,zero=getcsv(p);ck(zero==[],'header-only audit')
        # Pagination exposes all protected and shortened rows without growing the UI indefinitely.
        series=[(15,1)]+[(n,m) for _ in range(15) for n,m in [(85,0),(10,2)]]
        many,_=wavfixture(series);setfile(p,'Many.wav',many)
        ck(p.locator('#count').inner_text()=='15 pauses' and p.locator('#rows tr').count()==6,'large ledger paginates')
        p.locator('#next').click();ck(p.locator('#page').inner_text()=='2 / 3','next ledger page');p.locator('#next').click()
        ck(p.locator('#rows tr').count()==3 and p.locator('#next').is_disabled(),'last page bounded')
        p.get_by_role('button',name='Keep pause 14 unchanged').click()
        ck(eventually(p,lambda:p.get_by_role('button',name='Keep pause 14 unchanged').get_attribute('aria-pressed')=='true'),'protection on later page')
        _,auditrows=getcsv(p);ck(len(auditrows)==15 and auditrows[13]['decision']=='keep','protected later row exported')
        p.locator('#prev').click();ck(p.locator('#page').inner_text()=='2 / 3','previous ledger page')
        p.once('dialog',lambda d:d.accept());p.locator('#demo').click();state(p,'00:28.00','00:20.65','7.35 s','4 pauses')
        # Real DOM drag/drop and size checks. No user files, network or fixture downloads.
        import base64
        encoded=base64.b64encode(buf).decode('ascii')
        drag_js="""([content,names])=>{const bytes=Uint8Array.from(atob(content),c=>c.charCodeAt(0));const dt=new DataTransfer();for(const n of names)dt.items.add(new File([bytes],n,{type:'audio/wav'}));document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));}"""
        p.evaluate(drag_js,[encoded,['Drop one.wav','Drop two.wav']]);expect(p.locator('#error')).to_contain_text('one WAV at a time');ck(True,'multiple-file guidance')
        p.evaluate(drag_js,[encoded,['Dragged.wav']]);expect(p.locator('#fileName')).to_have_text('Dragged.wav');state(p,'00:04.15','00:02.90','1.25 s','2 pauses')
        p.evaluate("""() => {const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(64*1024*1024+1)],'big.wav'));document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));}""");expect(p.locator('#error')).to_contain_text('64 MiB')
        ck(p.locator('#fileName').inner_text()=='Dragged.wav','oversize file does not displace active session')
        # Overlapping valid imports: only the final selection is adopted.
        p.evaluate("""data=>{const a=Uint8Array.from(atob(data),c=>c.charCodeAt(0));for(const name of ['first.wav','last.wav']){const dt=new DataTransfer();dt.items.add(new File([a],name));document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));}}""",encoded)
        expect(p.locator('#fileName')).to_have_text('last.wav');state(p,'00:04.15','00:02.90','1.25 s','2 pauses')
        # Repeated slider changes must not publish a stale version. The downloaded audit is definitive.
        p.evaluate("""()=>{const x=document.querySelector('#threshold');for(let i=-72;i<=-20;i++){x.value=i;x.dispatchEvent(new Event('input',{bubbles:true}));} }""")
        expect(p.locator('#db')).to_have_text('−20 dBFS');expect(p.locator('#wav')).to_be_enabled();_,ed=getcsv(p)
        ck(len(ed)==2 and all(x['threshold_dbfs']=='-20' for x in ed),'final slider settings reach every exported cut')
        # A file-error race after changing a setting must not leave export stuck behind a canceled timer.
        p.evaluate("""()=>{const x=document.querySelector('#threshold');x.value=-40;x.dispatchEvent(new Event('input',{bubbles:true}));const dt=new DataTransfer();dt.items.add(new File(['broken'],'bad-again.wav'));document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));}""")
        expect(p.locator('#error')).to_contain_text('too short');expect(p.locator('#wav')).to_be_enabled();_,ed=getcsv(p);ck(all(x['threshold_dbfs']=='-40' for x in ed),'failed file-open cannot strand pending settings')
        p.once('dialog',lambda d:d.accept());p.locator('#demo').click();state(p,'00:28.00','00:20.65','7.35 s','4 pauses')
        # Independently verify the page is usable at zoom-like widths; table/actions have no clipped hit targets.
        for width in [320,341,360,390,414,480,600,640,641,700,768,820,850,951,1024,1120,1280,1440,1800]:
            p.set_viewport_size({'width':width,'height':840})
            ck(p.evaluate("() => document.documentElement.scrollWidth <= innerWidth"),'no page overflow at '+str(width))
            ck(p.locator('#rows').evaluate("(e)=> [...e.querySelectorAll('button')].every(x=>{let r=x.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+.1&&r.height>=30})"),'ledger reachability '+str(width))
            ck(p.locator('#wav').is_visible() and p.locator('#csv').is_visible(),'exports present '+str(width))
        p.set_viewport_size({'width':390,'height':844});audit(p)
        if args.mobile_screenshot:p.screenshot(path=str(args.mobile_screenshot),full_page=True)
        p.locator('summary').click();ck(p.get_by_text('Open one uncompressed mono/stereo RIFF WAV',exact=False).is_visible(),'limits accessible by expandable disclosure');audit(p)
        if args.stress:
            # 36 cycles of 3 s activity followed by 2 s silence. Last gap touches outer edge and must stay.
            chunk=(struct.pack('<hhhh',5000,-3200,-5000,3200)*(48000*3//2) + bytes(48000*2*4))
            with tempfile.TemporaryDirectory() as tmp:
                src=Path(tmp)/'Stress.wav'
                with wave.open(str(src),'wb') as w:
                    w.setparams((2,2,48000,0,'NONE','not compressed'))
                    for _ in range(36): w.writeframesraw(chunk)
                ck(src.stat().st_size==34560044,'independent 180-second fixture')
                start_time=time.monotonic();p.locator('#file').set_input_files(str(src))
                state(p,'03:00.00','01:58.75','61.25 s','35 pauses')
                print('Generated 34,560,044-byte stereo file: ready in %.2f s in this cloud run.'%(time.monotonic()-start_time),flush=True)
                n,rows=getcsv(p);ck(len(rows)==35 and sum(int(x['removed_frames']) for x in rows)==2940000,'stress CSV frame count')
                _,stereo=download(p,'wav');params,raw=wavparse(stereo);ck(params.nframes==5700000 and len(raw)==22800000,'stress export byte length and stereo headers');ck(raw[-384000:]==bytes(384000),'final two seconds of silence retained')
        ck(not network,'no remote resource requests '+str(network));ck(not errors,'no application exceptions '+str(errors))
        print(json.dumps({'assertions':checks,'axe_scans':axe_runs,'external_requests':len(network),'page_errors':errors},indent=2),flush=True)
        ctx.close();b.close()

if __name__=='__main__': main()
