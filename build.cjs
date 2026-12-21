'use strict';
const fs=require('node:fs'), path=require('node:path'); const base=__dirname;
const src=k=>fs.readFileSync(path.join(base,'src',k),'utf8').replace(/\r\n/g,'\n'); 
const html=src('shell.html').replace('/*__CORE__*/',()=>src('engine.js')).replace('/*__STYLE__*/',()=>src('style.css')).replace('/*__UI__*/',()=>src('ui.js')).replace('/*__WORKER_TEXT__*/',()=>JSON.stringify(src('worker.js')).replace(/</g,'\\u003c'));
const dest=path.join(base,'Quietspool.html');
if(process.argv.includes('--check')){if(!fs.existsSync(dest)||fs.readFileSync(dest,'utf8')!==html){console.error('Quietspool.html is out of date. Run node build.cjs.');process.exitCode=1;}}else fs.writeFileSync(dest,html);
