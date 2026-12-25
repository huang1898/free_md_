(() => {
'use strict';
const $=id=>document.getElementById(id), esc=Markdown.esc;
let serial=0, pending=new Map(), test=false, guide='', editor, changing=false, saving=false, exporting=false;
let saved='', lastTitle='', historyClosed=[], draftTimer, autoTimer, toastTimer, updateCount, prevStats='', external=false;
const prefs={theme:'Github',tab:'tree',sidebar:false,toolbar:false,statusbar:true,spellcheck:false,remote:false,
  autosave:false,pair:false,width:800,size:16,zoom:100,remember:false};
function stored(key,otherwise) {
  try {return JSON.parse(localStorage.getItem('ink.'+key))??otherwise;} catch {return otherwise;}
}
function store(key,value) {
  try {localStorage.setItem('ink.'+key,JSON.stringify(value));} catch {toast('本地存储已满，请及时保存文档。');}
}
const s={...prefs,...stored('settings',{}),recent:stored('recent',[]),text:'',path:'',folder:'',media:'',headings:[],
  from:0,to:0,pos:0,source:false,focus:false,typewriter:false,readonly:false,fullscreen:false,alwaysOnTop:false,dirty:false};
const draftId='ink.draft.'+crypto.randomUUID();
const name=path=>path.split(/[\\/]/).pop()||'未命名';
const parent=path=>path.slice(0,Math.max(0,path.lastIndexOf('\\')+1));
const fileName=()=>name(s.path);
function remember() {store('settings',Object.fromEntries(Object.keys(prefs).map(k=>[k,s[k]])));}
function call(op,data={},files) {
  return new Promise((resolve,reject)=>{
    const id=++serial;
    pending.set(id,{resolve,reject});
    const message={...data,id,op};
    if(files) chrome.webview.postMessageWithAdditionalObjects(message,files);
    else chrome.webview.postMessage(message);
  });
}
chrome.webview.addEventListener('message',({data:m})=>{
  if(m.action) {run(m.action);return;}
  const job=pending.get(m.id); if(!job) return;
  pending.delete(m.id);
  if(m.error) job.reject(new Error(m.error)); else job.resolve(m.result);
});
function toast(message,duration=3400) {
  $('toast').textContent=message;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,duration);
}
function failure(e) {
  console.error(e);
  toast(e?.message||String(e),6500);
  if(test) call('report',{data:JSON.stringify({error:e.stack||String(e)})});
}
window.addEventListener('error',e=>failure(e.error||e.message));
window.addEventListener('unhandledrejection',e=>failure(e.reason));
function recent(path) {
  if(path && path!==guide) {
    s.recent=[path,...stored('recent',[]).filter(x=>x.toLowerCase()!==path.toLowerCase())].slice(0,24);
    store('recent',s.recent);
    if(!s.folder || !path.toLowerCase().startsWith(s.folder.replace(/\\?$/,'\\').toLowerCase())) s.folder=parent(path);
  }
}
function title() {
  s.dirty=s.text!==saved;
  const text=fileName()+(s.dirty?' •':'')+(s.readonly?'（只读）':'');
  if(lastTitle!==text) {lastTitle=text;call('title',{name:text});}
}
function draft() {
  clearTimeout(draftTimer);
  if(!s.dirty||test) {localStorage.removeItem(draftId);return false;}
  try {localStorage.setItem(draftId,JSON.stringify({path:s.path,text:s.text,time:Date.now()}));return true;}
  catch {toast('草稿空间不足，请保存到磁盘。');return false;}
}
function stats() {
  const sel=s.from!==s.to;
  const raw=sel?s.text.slice(s.from,s.to):s.text;
  if(prevStats===raw && $('counter').hidden && !sel) return;
  prevStats=sel?null:raw;
  const text=raw.replace(/!\[[^\]]*]\([^\n]*?\)/g,'').replace(/\[([^\]]+)]\([^)]+\)/g,'$1').replace(/<[^>]*>/g,'')
    .replace(/\\([\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])/g,'$1');
  const words=text.replace(/^[ \t]*(?:#{1,6}|>|[-+*])\s+/gm,'').replace(/[*_~`]/g,'')
    .match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{Script=Latin}\p{N}]+|[^\s-]/gu)?.length||0;
  $('stats').textContent=(sel?'选中 ':'')+words.toLocaleString('zh-CN')+' 词';
  const rows=[['词数',words],['字符数（不含空格）',[...text.replace(/\s/g,'')].length],['段落',text.split(/\n\s*\n/).filter(x=>x.trim()).length],
    ['行数',raw.split('\n').length],['阅读时间',Math.ceil(words/400)+' 分钟'],['编码',s.encoding],['换行符',s.eol]];
  $('counter').innerHTML=rows.map(([k,v])=>'<div><span>'+k+'</span><b>'+esc(v)+'</b></div>').join('');
}
function actionBar(el,items) {
  for(const [id,label,tip] of items) {
    const b=document.createElement('button');b.dataset.act=id;b.textContent=label;b.title=tip;b.setAttribute('aria-label',tip);
    b.onmousedown=e=>e.preventDefault();b.onclick=()=>run(id);el.append(b);
  }
}
function tableBar() {
  const bar=$('tablebar');
  bar.hidden=true;
  if(s.source||s.readonly||!s.table||!$('findbar').hidden) return;
  const box=editor.blockAt(s.pos);
  if(!box?.classList.contains('gridwrap')) return;
  const r=box.getBoundingClientRect(),w=$('work').getBoundingClientRect();
  if(r.top<w.top+30||r.top>w.bottom) return;
  bar.hidden=false;
  bar.style.left=Math.max(0,Math.min(w.width-bar.offsetWidth,r.left-w.left))+'px';
  bar.style.top=(r.top-w.top-bar.offsetHeight-2)+'px';
}
function selected() {
  const start=s.pos>0?s.text.lastIndexOf('\n',s.pos-1)+1:0;
  s.heading=s.text.slice(start,start+10).match(/^[ \t]{0,3}(#{1,6})[ \t]/)?.[1].length||0;
  s.table=s.source ? !!Commands.tableAt(s.text,s.pos) : !!editor.blockAt(s.pos)?.classList.contains('gridwrap');
  s.canUndo=editor.canUndo;s.canRedo=editor.canRedo;
  Side.active();tableBar();
  Find.repaint();
  $('mode').textContent=[s.readonly?'只读':'',s.source?'行 '+s.text.slice(0,s.pos).split('\n').length+'　列 '+(s.pos-(s.pos?s.text.lastIndexOf('\n',s.pos-1):-1)):''].filter(Boolean).join('　');
  clearTimeout(updateCount);updateCount=setTimeout(stats,120);
}
function changed() {
  title();Find.refresh();
  clearTimeout(draftTimer);draftTimer=setTimeout(draft,450);
  scheduleSave();
}
function scheduleSave() {
  clearTimeout(autoTimer);
  if(!s.autosave || !s.path || !s.dirty || s.readonly || s.path===guide) return;
  autoTimer=setTimeout(()=>{
    if(changing || saving || exporting || editor.composing) return scheduleSave();
    if(!s.readonly && s.dirty) run('save');
  },1600);
}
function appearance() {
  document.documentElement.dataset.theme=s.theme;
  const root=document.documentElement.style;
  root.setProperty('--size',(s.size*s.zoom/100)+'px');root.setProperty('--width',Math.round(s.width*s.zoom/100)+'px');
  $('toolbar').hidden=!s.toolbar;$('status').hidden=!s.statusbar;
  $('write').classList.toggle('focus',s.focus);$('write').classList.toggle('typewriter',s.typewriter);
  $('write').spellcheck=$('source').spellcheck=s.spellcheck;
  $('write').contentEditable=String(!s.readonly);$('source').readOnly=s.readonly;
  for(const b of $('status').querySelectorAll('[data-act]')) b.classList.toggle('on',s[b.dataset.act]);
  title();tableBar();
}
function dialog(title,body,ok='确定',cancel='取消') {
  const form=$('form'),d=$('dialog');
  if(d.open) return Promise.resolve(null);
  form.innerHTML='<h2>'+esc(title)+'</h2>'+body+'<menu>'+(cancel?'<button type="button" id="dismiss">'+esc(cancel)+'</button>':'')+
    '<button class="primary" value="ok">'+esc(ok)+'</button></menu>';
  d.returnValue='';d.showModal();
  $('dismiss')?.addEventListener('click',()=>d.close('cancel'));
  form.querySelector('input:not([type=checkbox])')?.select();
  return new Promise(resolve=>{d.onclose=()=>{
    const result=d.returnValue==='ok'?Object.fromEntries(new FormData(form)):null;
    d.onclose=null;form.replaceChildren();resolve(result);
  };});
}
async function preferences() {
  const toggle=(key,label)=>'<label>'+label+'<input name="'+key+'" type="checkbox" '+(s[key]?'checked':'')+'></label>';
  const box=(key,label,min,max)=>'<label>'+label+'<input type="number" name="'+key+'" value="'+s[key]+'" min="'+min+'" max="'+max+'" required></label>';
  const set=await dialog('偏好设置',box('size','正文字号',11,36)+box('width','正文宽度',360,1800)+
    toggle('autosave','自动保存已命名的文档')+toggle('remember','启动时打开上次使用的文档')+
    toggle('pair','自动配对括号和引号')+toggle('spellcheck','拼写检查')+toggle('toolbar','显示工具栏')+
    toggle('remote','加载远程 HTTPS 图片')+'<p>开启远程图片后，文档中的图片站点会收到访问请求。粘贴的图片保存在文档同名的 .assets 文件夹。</p>','应用');
  if(set) {
    for(const key of ['autosave','pair','remote','remember','spellcheck','toolbar']) s[key]=!!set[key];
    s.size=Number(set.size);s.width=Number(set.width);remember();appearance();editor.render();changed();
  }
  editor.focus();
}
async function save(copy=false) {
  if(saving || exporting || editor.composing) return false;
  if(s.path===guide) copy=true;
  clearTimeout(autoTimer);
  saving=true;
  try {
    const snapshot=s.text;
    const result=await call('save',{path:s.path,stamp:s.stamp,text:snapshot,copy:copy?'yes':'no'});
    if(!result) return false;
    saved=result.doc.text;
    const moved=s.path!==result.doc.path, wasGuide=s.path===guide;
    Object.assign(s,{...result.doc,text:s.text,media:result.media});
    external=false;recent(s.path);title();draft();
    if(moved) {
      if(wasGuide) {s.readonly=false;appearance();}
      Side.update();
    }
    if(moved && !editor.composing) editor.render(false,false);
    if(copy||moved) toast('已保存到 '+s.path);
    return !s.dirty;
  } finally {saving=false;}
}
async function confirmChange() {
  if(!s.dirty) return true;
  const answer=await call('ask',{name:fileName()});
  if(answer==='Yes') return save();
  return answer==='No';
}
async function open(path='',opts={}) {
  if(changing || saving || exporting || editor.composing) return false;
  if(path && s.path===path && !opts.reload) return true;
  changing=true;
  clearTimeout(autoTimer);
  if(opts.initial) s.locked=true;
  try {
    if(!opts.initial && !await confirmChange()) return false;
    const before=editor.revision;
    const doc=await call(path?'read':'new',{path});
    if(editor.revision!==before || editor.composing) {
      throw new Error('载入时发生了编辑，当前内容已保留。');
    }
    s.locked=true;
    const result={doc,media:await call('accept',{path:doc.path,stamp:doc.stamp})};
    clearTimeout(draftTimer);clearTimeout(autoTimer);localStorage.removeItem(draftId);
    if(s.path && path!==s.path && s.path!==guide) historyClosed.unshift(s.path);
    Find.close();$('toast').hidden=true;saved=result.doc.text;external=false;
    Object.assign(s,result.doc,{media:result.media,readonly:path===guide});
    if(opts.text!=null) s.text=opts.text;
    if(s.text.length>500000 || s.text.split('\n',6001).length>6000) {
      s.source=true;$('source-wrap').hidden=false;$('scroll').hidden=true;
      toast('较大的文档已用源码模式打开。按 Ctrl+/ 查看排版。');
    }
    recent(doc.path);appearance();editor.reset();Side.update();stats();title();
    if(opts.text!=null) changed();
    return true;
  } finally {s.locked=false;changing=false;scheduleSave();}
}
function guardEdit() {
  const path=s.path, rev=editor.revision, from=s.from, to=s.to;
  return ()=>{
    if(path!==s.path || rev!==editor.revision || from!==s.from || to!==s.to || changing || s.readonly)
      throw Error('文档或选区已改变，已取消操作。');
  };
}
async function imageData(base64) {
  if(s.readonly) return;
  if(!s.path && !await save()) return;
  const verify=guardEdit();
  let src=await call('putImage',{path:s.path,data:base64});
  verify();
  editor.command('image',{url:src});
}
async function putFile(file) {
  const verify=guardEdit();
  if(file.size>32*1024*1024) throw Error('单张图片请控制在 32 MB 以内。');
  let bmp=await createImageBitmap(file);
  if(bmp.width*bmp.height>50000000) {bmp.close();throw Error('图片尺寸过大');}
  const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
  c.getContext('2d').drawImage(bmp,0,0);bmp.close();
  verify();
  await imageData(c.toDataURL('image/png').split(',')[1]);
}
async function linkTo(addr) {
  if(/^https?:\/\/|^mailto:/i.test(addr)) return call('link',{url:addr});
  const [url,hash]=addr.split('#');
  if(url) {
    if(!/\.(?:md|markdown|mdown|qmd|rmd|txt)$/i.test(url)||/^[\\/]{2}|^[a-z]{2,}:/i.test(url)) throw Error('此链接不是本地 Markdown 文档。');
    const path=decodeURIComponent(url).replaceAll('/','\\');
    if(!await open(/^[a-z]:\\/i.test(path)?path:parent(s.path)+path)) return;
  }
  if(hash) {
    const slug=v=>v.toLowerCase().trim().replace(/\s+/g,'-');
    const heading=s.headings.find(h=>slug(h.title)===slug(decodeURIComponent(hash)));
    if(heading) editor.jump(heading.from);else toast('未找到该标题');
  }
}
async function run(id,arg) {
  try {
    if(changing || editor?.composing) return false;
    switch(id) {
      case 'new': return await open();
      case 'newWindow': return await call('newWindow');
      case 'open': {const path=await call('pickOpen');return path?await open(path):false;}
      case 'openRecent': return await open(arg);
      case 'dropFile': {
        if(!/\.(?:md|markdown|mdown|qmd|rmd|txt|mkd|mkdn)$/i.test(arg.name)) throw Error('请选择 Markdown 或文本文件。');
        const path=await call('dropPath',{},[arg]);if(path) return await open(path);
        return await open('',{text:await arg.text()});
      }
      case 'reopen': {const p=historyClosed.shift()||s.recent.find(x=>x!==s.path);if(p) return await open(p);return false;}
      case 'openFolder': {
        const path=await call('pickFolder',{path:s.folder});
        if(path) {s.folder=path;await run('tree');}return;
      }
      case 'clearRecent': s.recent=[];store('recent',[]);return;
      case 'quickOpen': return await Side.quick();
      case 'reveal': return await call('reveal');
      case 'save': case 'saveAs': return await save(id==='saveAs');
      case 'importDocx': {
        const text=await call('importDocx');if(text!=null) return await open('',{text});return;
      }
      case 'export': case 'print': {
        if(saving||exporting) return false;
        exporting=true;
        try {
          const result=await Exporter.run(id==='print'?'print':arg,{text:s.text,media:s.media,path:s.path,remote:s.remote},call);
          if(result) toast('已导出到 '+result);return result;
        } finally {exporting=false;}
      }
      case 'close': {
        if(saving||exporting) {toast('请等待保存或导出完成后再关闭。');return;}
        if($('dialog').open) {$('dialog').close();return;}
        changing=true;clearTimeout(autoTimer);
        let closing=false;
        try {
          if(!await confirmChange()) return;
          clearTimeout(draftTimer);
          localStorage.removeItem(draftId);
          await call('close');closing=true;
        } finally {changing=false;if(!closing) scheduleSave();}
        return;
      }
      case 'preferences': return await preferences();
      case 'copy': case 'cut': case 'copyPlain': case 'copyMarkdown': case 'copyHtml': {
        const verify=guardEdit();
        const range=s.from===s.to?Commands.apply('selectLine',s.text,s.from):s;
        const text=s.text.slice(range.from,range.to);
        await call('clipWrite',{text:id==='copyHtml'||id==='copyPlain'?Exporter.copy(text,s,id):text});
        if(id==='cut') {verify();editor.replace('',range.from,range.to);}return;
      }
      case 'paste': case 'pastePlain': {
        const verify=guardEdit();
        const data=id==='paste'?await call('clipImage'):null;
        verify();
        if(data) return await imageData(data);
        const value=await call('clipRead');
        const html=id==='paste'&&!s.source?await call('clipHtml'):'';
        verify();
        const text=html?Paste.convert(html,value):value;
        if(text) editor.replace(text);return;
      }
      case 'imageFile': return await putFile(arg);
      case 'image': {
        const src=await call('pickImage');if(src) editor.command('image',{url:src});return;
      }
      case 'viewImage': {
        if(!arg) return;
        $('dialog').classList.add('image-viewer');
        await dialog('图片预览','<img style="max-width:100%;max-height:75vh" src="'+esc(arg)+'">','关闭','');
        $('dialog').classList.remove('image-viewer');editor.focus();return;
      }
      case 'linkTo':return await linkTo(arg);
      case 'link': {
        const text=s.text.slice(s.from,s.to);
        const result=await dialog('插入超链接','<label>链接文字<input name="title" value="'+esc(text)+'"></label><label>链接地址<input name="url" required placeholder="https://"></label>','插入');
        if(result) editor.command('link',result);else editor.focus();return;
      }
      case 'table': {
        const result=await dialog('插入表格','<label>行数（含表头）<input name="rows" required type="number" min="2" max="100" value="3"></label><label>列数<input name="cols" required type="number" min="1" max="50" value="3"></label>','插入');
        if(result) editor.command('table',{rows:+result.rows,cols:+result.cols});else editor.focus();return;
      }
      case 'find':case 'replace':case 'findPrev':case 'findNext':return Find.run(id);
      case 'source':editor.mode(!s.source);appearance();Find.repaint(true);return;
      case 'sidebar':case 'outline':case 'files':case 'tree':case 'globalSearch':
        s.sidebar=id==='sidebar'?!s.sidebar:true;
        if(id!=='sidebar') s.tab=id==='globalSearch'?'tree':id;
        Side.update();appearance();remember();if(id==='globalSearch') Side.search();return;
      case 'fullscreen':s.fullscreen=await call('fullscreen');return;
      case 'alwaysOnTop':s.alwaysOnTop=await call('top');return;
      case 'focus':case 'typewriter':case 'toolbar':case 'readonly':case 'statusbar':case 'spellcheck':
        s[id]=!s[id];appearance();remember();editor.render();return;
      case 'theme':s.theme=arg;appearance();remember();return;
      case 'zoomIn':case 'zoomOut':case 'zoomReset':
        s.zoom=id==='zoomReset'?100:Math.max(50,Math.min(250,s.zoom+(id==='zoomIn'?10:-10)));
        appearance();remember();toast(s.zoom+'%',950);return;
      case 'help':return await open(guide);
      case 'about':
        await dialog('freemd 0.1.2','<p>Windows 版 Markdown 编辑器 · x64</p><p>使用 Ctrl+/ 切换源码，按 F1 打开使用指南。<br>此工具为独立实现，与 Typora 无关联。</p>','关闭','');
        editor.focus();return;
      default:return editor.command(id,arg);
    }
  } catch(e) {failure(e);return false;}
}
async function recovery() {
  const ids=Object.keys(localStorage).filter(k=>k.startsWith('ink.draft.')&&k!==draftId);
  for(const id of ids) {
    let entry;
    try {entry=JSON.parse(localStorage.getItem(id));} catch {continue;}
    if(!entry || typeof entry.text!=='string' || !entry.text || typeof entry.path!=='string') continue;
    const available=await navigator.locks.request(id,{ifAvailable:true},lock=>!!lock);
    if(!available) continue;
    const choice=await dialog('发现未保存的草稿','<p>'+esc(name(entry.path))+'<br>'+new Date(entry.time).toLocaleString()+'</p><p>恢复为未命名文档，保留原文件。</p>','恢复','稍后');
    if(choice && await open('',{text:entry.text})) {
      if(draft()) localStorage.removeItem(id);
      return true;
    }
  }
  return false;
}
async function init() {
  const cfg=await call('init');test=cfg.test;guide=cfg.guide;s.folder=cfg.folder;
  editor=createEditor({state:s,changed,selected,run,toast});
  navigator.locks.request(draftId,()=>new Promise(()=>{}));
  Side.init({el:$('side'),call,run,get:()=>s,jump:editor.jump});
  Find.init({get:()=>s,jump:editor.jump,apply:editor.apply,focus:editor.focus,toast,
    viewVersion:()=>editor.viewVersion,showSource:()=>run('source')});
  Menus.init($('menubar'),run,()=>({...s,canReopen:!!historyClosed.length||s.recent.some(p=>p!==s.path)}));
  actionBar($('toolbar'),[['undo','↶','撤销'],['redo','↷','重做'],['h1','H1','一级标题'],['h2','H2','二级标题'],['p','¶','正文'],['bold','𝐁','加粗'],['italic','𝐼','斜体'],['underline','U̲','下划线'],['strike','S̶','删除线'],['highlight','高亮','高亮'],['code','‹/›','行内代码'],['blockquote','❝','引用'],['ul','• ≡','无序列表'],['ol','1. ≡','有序列表'],['task','☑','任务列表'],['link','链接','超链接'],['image','图片','图像'],['table','表格','表格'],['mathblock','∑','公式块']]);
  actionBar($('tablebar'),[['rowAbove','↑＋','上方插入行'],['rowBelow','↓＋','下方插入行'],['colLeft','←＋','左侧插入列'],['colRight','→＋','右侧插入列'],['alignLeft','左','左对齐'],['alignCenter','中','居中'],['alignRight','右','右对齐'],['deleteRow','删行','删除行'],['deleteCol','删列','删除列']]);
  $('scroll').addEventListener('scroll',tableBar);window.addEventListener('resize',tableBar);
  $('work').addEventListener('wheel',e=>{if(e.ctrlKey){e.preventDefault();run(e.deltaY<0?'zoomIn':'zoomOut');}},{passive:false});
  $('stats').onclick=()=>{$('counter').hidden=!$('counter').hidden;stats();};
  $('status').querySelectorAll('[data-act]').forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=()=>run(b.dataset.act);});
  document.addEventListener('mousedown',e=>{if(!e.target.closest('#stats,#counter')) $('counter').hidden=true;});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||document.querySelector('dialog[open]')) return;
    if(!$('findbar').hidden) {Find.close();editor.focus();}
    else if(s.fullscreen) run('fullscreen');
    else if(s.focus) run('focus');
    else if(s.typewriter) run('typewriter');
  });
  let initial=cfg.startPath||(!cfg.folder&&s.remember?s.recent[0]:'');
  if(!cfg.startPath&&!cfg.folder&&!test&&await recovery()) initial=null;
  if(initial!=null) {
    try {await open(initial,{initial:true});}
    catch(e) {if(test) throw e;await open('',{initial:true});toast(e.message,6500);}
  }
  if(cfg.folder) await run('tree');
  if(test) {
    const script=document.createElement('script');script.src='smoke.js';
    script.onload=()=>window.smoke({s,editor,run,call,open,$,save,stats,guide}).catch(failure);
    script.onerror=()=>failure(Error('找不到测试模块'));document.head.append(script);
  }
  window.addEventListener('focus',async()=>{
    if(!s.path||saving||changing||exporting||test||external) return;
    let rev=editor.revision, path=s.path;
    try {
      if(await call('changed') && path===s.path && rev===editor.revision && !changing && !saving) {
        if(s.dirty) {external=true;toast('文件已在外部修改，保存时将提示处理冲突。',6000);}
        else if(!exporting) {
          const pos=s.pos;
          if(await open(path,{reload:true})) {editor.jump(Math.min(pos,s.text.length));toast('已载入磁盘上的更改');}
        }
      }
    }catch(e) {toast(e.message);}
  });
}
init().catch(failure);
})();
