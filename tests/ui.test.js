'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');

const browser = [
  process.env.CHROME_BIN,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome'
].find(f => f && fs.existsSync(f));

// Run the public UI APIs in a temporary, headless page. Stub the WebView host
// and worker responses so the tests never open or write user documents.
async function checks() {
  const result = {};
  const output = (key,value) => { result[key]=value; };
  const $ = id => document.getElementById(id);
  const doc = {text:'| A | B |\n| --- | --- |\n| 0.1 | |\n| | 甲<br>乙 |', media:'', remote:false};
  output('plain',Exporter.copy(doc.text,doc,'copyPlain'));
  output('text',await Exporter.run('txt',doc,async (_,data)=>data.data));
  const link = document.createElement('template');
  link.innerHTML=Exporter.copy('[跳转](./test.md#part) 与 [网站](https://example.invalid/) 与 [无效](custom:broken)',doc,'copyHtml');
  output('links',[...link.content.querySelectorAll('a')].map(n=>n.getAttribute('href')));
  const state = {path:'D:\\docs\\test.md', folder:'D:\\docs', text:'新行\n旧行\nİ词条 abc', pos:0, headings:[], sidebar:true, tab:'tree'};
  const hit={name:'test.md',path:state.path,line:2,snippet:'İ词条 abc'};
  const jumps=[];
  Side.init({el:$('side'),get:()=>state,call:async op=>op==='tree'?[]:[hit,{...hit,path:'D:\\docs\\next.md',name:'next.md'}],
    run:async ()=>false,jump:(a,b)=>jumps.push([a,b,state.text.slice(a,b)])});
  Side.search();
  const q=$('side').querySelector('input');
  q.value='abc';
  q.oninput();
  await new Promise(resolve=>setTimeout(resolve,310));
  const row=$('side').querySelector('.sd-row');
  output('highlight',row.querySelector('mark')?.textContent);
  row.click();
  output('jump',jumps.at(-1));
  state.text='新行\n旧行\n已删除';
  row.click();
  output('obsolete',jumps.length);
  output('keptResults',!!$('side').querySelector('[title="D:\\\\docs\\\\next.md"]'));
  q.value='';
  q.oninput();
  output('cleared',!!$('side').querySelector('.sd-row'));

  state.text='1 22 333';state.from=state.to=0;
  const sent=[];
  window.Worker=class {
    postMessage(data) {sent.push({job:this,data});}
    terminate() {}
  };
  Find.init({get:()=>state,focus(){},toast(){},jump:(from,to)=>Object.assign(state,{from,to}),
    apply:edit=>Object.assign(state,edit)});
  Find.run('find');
  $('find').value='\\d+';
  $('regex').click();
  sent.at(-1).job.onmessage({data:{count:3,hit:{from:0,to:1,index:1}}});
  Find.run('replace');
  output('regex',$('find').value);
  state.from=state.to=5;
  sent.at(-1).job.onmessage({data:{count:3,hit:{from:0,to:1,index:1}}});
  output('late',[state.from,state.to]);
  $('find').value='(?=\\d)';
  $('replacement').value='x';
  $('replaceOne').click();
  sent.at(-1).job.onmessage({data:{count:3,edit:{text:'1 22 x333',from:6,to:6}}});
  output('zeroWidth',sent.at(-1).data.mode);

  // A cancelled worker might already have queued a reply. It must not jump
  // or replace the counter for the new search, even with an unchanged caret.
  const oldReply=sent.at(-1).job.onmessage;
  $('find').value='333';
  $('case').click();
  const newReply=sent.at(-1).job.onmessage;
  oldReply({data:{count:4,hit:{from:0,to:0,index:1},ranges:[]}});
  output('staleQuery',[state.from,state.to]);
  newReply({data:{count:1,hit:{from:6,to:9,index:1},ranges:[6,9]}});
  output('newQuery',[state.from,state.to,$('matches').textContent]);

  $('find').value='22';
  $('case').click();
  const closingReply=sent.at(-1).job.onmessage;
  Find.close();
  closingReply({data:{count:1,hit:{from:2,to:4,index:1},ranges:[2,4]}});
  output('closedQuery',[state.from,state.to,$('findbar').hidden]);

  state.text='音'.repeat(5001);state.from=state.to=0;
  $('find').value='音';
  Find.run('findPrev');
  sent.at(-1).job.onmessage({data:{count:5001,hit:{from:5000,to:5001,index:5001},ranges:[0,1]}});
  output('many',[$('matches').textContent,$('find').getAttribute('aria-invalid')]);
  Find.close();
  Menus.init($('menubar'),()=>{},()=>({}));
  $('find').focus();
  $('menubar').firstChild.dispatchEvent(new MouseEvent('mousedown',{cancelable:true,bubbles:true}));
  $('find').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  output('menuClosed',!document.querySelector('.ink-menu'));
  return result;
}

test('表格导出、搜索跳转及查找窗口', {skip: !browser && '需要 Chrome 或 Edge'},t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'freemd-ui-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3,retryDelay:100}));
  const page=path.join(tmp,'ui.html');
  const scripts=['commands','markdown','find','side','menus','export'].map(name=>{
    fs.copyFileSync(path.join(__dirname,'../web/'+name+'.js'),path.join(tmp,name+'.js'));
    return '<script src="'+name+'.js"></script>';
  }).join('');
  const controls = ['matches','hideFind','expand','case','regex','replaceOne','replaceAll'].map(id=>'<button id="'+id+'"></button>').join('');
  fs.writeFileSync(page,'<meta charset="utf-8"><nav id="menubar"></nav><aside id="side"></aside>'+
    '<div id="findbar"><input id="find"><div id="replaceRow"><input id="replacement"></div>'+controls+'</div>'+
    '<pre id="out"></pre>'+scripts+'<script>('+checks.toString()+')().catch(e=>({error:e.stack})).then(r=>document.getElementById("out").textContent=JSON.stringify(r))</script>');
  const res=spawnSync(browser,['--headless','--disable-background-networking','--no-first-run','--no-default-browser-check',
    '--user-data-dir='+path.join(tmp,'profile'),'--virtual-time-budget=1500','--dump-dom',pathToFileURL(page).href],
    {encoding:'utf8',windowsHide:true,timeout:30000});
  assert.equal(res.status,0,res.stderr);
  const json=res.stdout.match(/<pre id="out">([^<]*)<\/pre>/)?.[1];
  assert.ok(json,res.stdout);
  const actual=JSON.parse(json.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&'));
  assert.ok(!actual.error,actual.error);
  assert.deepEqual(actual,{
    plain:'A\tB\n0.1\t\n\t甲\n乙', text:'A\tB\n0.1\t\n\t甲\n乙',
    links:['./test.md#part','https://example.invalid/','#'],
    highlight:'abc',jump:[10,13,'abc'],obsolete:1,keptResults:true,cleared:false,
    regex:'\\d+',late:[5,5],zeroWidth:'next',staleQuery:[6,6],
    newQuery:[6,9,'1 / 1'],closedQuery:[6,9,true],many:['5001 / 5001','false'],menuClosed:true
  });
});
