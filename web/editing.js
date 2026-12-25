// Keep one Markdown buffer for both views. A transaction holds only the changed
// slice and the two selections, so undo does not duplicate full documents.
'use strict';
function createEditor({state:s,changed,selected,run,toast}) {
  const rich=document.getElementById('write'), src=document.getElementById('source'), scroller=document.getElementById('scroll');
  const history=[], future=[];
  const paint=document.getElementById('paint'), sourceWrap=src.parentElement;
  src.onscroll=()=>{paint.scrollTop=src.scrollTop;};
  let lastPaint=null, lastViewport=null, viewVersion=0, plainPreview=false;
  function sourcePaint() {
    if(lastPaint!==s.text) {
      viewVersion++;
      if(s.text.length<50000) paint.innerHTML=Enrich.code(s.text,'markdown');
      else paint.textContent=s.text;
      if(!s.text || s.text.endsWith('\n')) paint.append('\u200b');
      lastPaint=s.text;
    }
    paint.scrollTop=src.scrollTop;
  }
  let composing=false, composingAt=null, cached=[], drag=false, restored=null, bytes=0, revision=0;
  const segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'});
  const selection=()=>[s.from,s.to,s.pos];
  const clamp=n=>Math.max(0,Math.min(s.text.length,n));
  function select(a,b=a,p=b) {
    s.from=clamp(Math.min(a,b)); s.to=clamp(Math.max(a,b)); s.pos=clamp(p);
  }
  function offset(node,n) {
    if(node===rich) return n>=rich.childNodes.length?s.text.length:+rich.childNodes[n].dataset.at;
    let el=node.nodeType===3?node.parentElement:node;
    if(!el || !rich.contains(el)) return null;
    let leaf=el.closest('[data-i]');
    if(leaf) {
      const r=document.createRange();
      r.selectNodeContents(leaf); r.setEnd(node,n);
      return clamp(+leaf.dataset.i+r.toString().length);
    }
    const obj=el.closest('[data-obj]');
    if(obj) return +obj.dataset.obj;
    const block=el.closest('[data-at]');
    if(!block) return null;
    const next=el.childNodes[n], prev=el.childNodes[n-1];
    const anchor=next?.closest?.('[data-i]') || next?.querySelector?.('[data-i]');
    if(anchor) return +anchor.dataset.i;
    const last=prev?.closest?.('[data-i]') || Array.from(prev?.querySelectorAll?.('[data-i]')||[]).at(-1);
    if(last) return +last.dataset.i+last.textContent.length;
    return n===0?+block.dataset.at:+block.dataset.end;
  }
  function blockAt(p) {
    let left=0,right=rich.children.length;
    while(left<right) {
      let mid=(left+right)>>1;
      if(+rich.children[mid].dataset.at<=p) left=mid+1; else right=mid;
    }
    const b=rich.children[Math.max(0,left-1)];
    if(b?.classList.contains('equation') && b.previousElementSibling?.classList.contains('rawcode') && +b.previousElementSibling.dataset.end===+b.dataset.end) {
      let part=b.previousElementSibling;
      while(+part.dataset.at>p && part.previousElementSibling) part=part.previousElementSibling;
      return part;
    }
    return b;
  }
  // A rendered escape is one visible character but two source positions.
  // Only suppress the prefix when the parser marked it as hidden.
  function hiddenEscape(i) {
    return !s.source && s.text[i]==='\\' && blockAt(i)?.querySelector('.escape[data-i="'+i+'"]');
  }
  function boundary(p) { return hiddenEscape(p-1) ? p-1 : p; }
  function cellAt(p) {
    if(s.source) return;
    const block=blockAt(p);
    if(block?.classList.contains('gridwrap')) {
      for(const cell of block.querySelectorAll('th,td')) {
        if(+cell.dataset.at>p) break;
        if(+cell.dataset.end>=p) return cell;
      }
    }
  }
  function point(p) {
    let block=blockAt(p);
    if(!block) return [rich,0];
    let holder=block;
    if(block.classList.contains('gridwrap')) {
      for(const cell of block.querySelectorAll('th,td')) {
        if(+cell.dataset.at<=p || holder===block) holder=cell;
        if(+cell.dataset.at>p) break;
      }
    }
    let fallback=[holder,0];
    for(const span of holder.querySelectorAll('[data-i]')) {
      if(span.classList.contains('syntax')&&!span.classList.contains('shown')) continue;
      const start=Number(span.dataset.i);
      if(!span.firstChild && p===start) return [span,0];
      const walk=document.createTreeWalker(span,NodeFilter.SHOW_TEXT);
      let node,delta=p-start;
      while((node=walk.nextNode())) {
        if(delta<=node.length) return [node,Math.max(0,delta)];
        delta-=node.length; fallback=[node,node.length];
      }
    }
    return fallback;
  }
  function putSelection(focus=true) {
    if(s.source) {
      if(focus) src.focus({preventScroll:true});
      src.setSelectionRange(s.from,s.to,s.pos===s.from?'backward':'forward');
    } else {
      const active=document.activeElement;
      if(focus) rich.focus({preventScroll:true});
      const sel=getSelection(), [a,i]=point(s.pos===s.from?s.to:s.from), [b,j]=point(s.pos);
      sel.setBaseAndExtent(a,i,b,j);
      restored=[sel.anchorNode,sel.anchorOffset,sel.focusNode,sel.focusOffset];
      if(!focus && active && active!==rich && document.activeElement!==active) active.focus({preventScroll:true});
    }
  }
  function ensure(center=false) {
    if(s.source) {
      const style=getComputedStyle(src),lh=parseFloat(style.lineHeight);
      const col=Math.max(8,Math.floor((src.clientWidth-parseFloat(style.paddingLeft)*2)/(parseFloat(style.fontSize)*.56)));
      const rows=s.text.slice(0,s.pos).split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/col)),0);
      let y=rows*lh+30;
      if(center || y<src.scrollTop+lh || y>src.scrollTop+src.clientHeight-10) src.scrollTop=Math.max(0,y-src.clientHeight/2);
      return;
    }
    const block=blockAt(s.pos); if(!block) return;
    const viewport=scroller.getBoundingClientRect();
    let r=block.getBoundingClientRect();
    try {
      const range=document.createRange();range.setStart(...point(s.pos));range.collapse(true);
      const rect=range.getBoundingClientRect(); if(rect.height) r=rect;
    } catch {}
    if(center || s.typewriter) scroller.scrollTop+=(r.top+r.bottom-viewport.top-viewport.bottom)/2;
    else if(r.top<viewport.top+12) scroller.scrollTop+=r.top-viewport.top-18;
    else if(r.bottom>viewport.bottom-12) scroller.scrollTop+=r.bottom-viewport.bottom+24;
  }
  function mark() {
    const prior=rich.querySelector('.current'), next=blockAt(s.pos);
    if(prior!==next){prior?.classList.remove('current');next?.classList.add('current');}
    selected();
  }
  let staticTable=null;
  function render(focus=true,scroll=true,force=false) {
    // In a plain table, moving between cells doesn't reveal any syntax.
    // Keep the DOM, but always remap selection and refresh the table controls.
    if(!force && !s.source && staticTable && staticTable.revision===revision &&
       staticTable.node===blockAt(s.pos) && staticTable.node.parentNode===rich) {
      putSelection(focus);mark();
      if(scroll) ensure();
      return;
    }
    staticTable=null;
    const pos=s.source||s.readonly||s.from!==s.to||s.passive?-1:s.pos;
    plainPreview=pos===-1 && !s.source;
    let result;
    try {
      result=Markdown.render(s.text,{pos,media:s.media,remote:s.remote,outlineOnly:s.source});
    } catch (e) {
      s.source=true;sourceWrap.hidden=false;scroller.hidden=true;
      result={blocks:[],headings:[]};
      toast('该段落无法预览，已切换到源码模式，文本仍可保存。');
    }
    const blocks=result.blocks;
    const outlineChanged=JSON.stringify(s.headings)!==JSON.stringify(result.headings);
    s.headings=result.headings;
    if(s.source) {
      if(src.value!==s.text) src.value=s.text;
      sourcePaint();
    } else {
      let start=0,tail=0;
      if(force) cached=[];
      while(start<cached.length && cached[start]===blocks[start]) start++;
      while(tail<Math.min(cached.length,blocks.length)-start && cached[cached.length-1-tail]===blocks[blocks.length-1-tail]) tail++;
      if(force || start+tail<Math.max(cached.length,blocks.length)) {
        viewVersion++;
        const template=document.createElement('template');
        template.innerHTML=blocks.slice(start,blocks.length-tail).join('');
        if(rich.children.length>start+tail) {
          const removed=document.createRange();
          removed.setStart(rich,start);
          removed.setEnd(rich,rich.children.length-tail);
          removed.deleteContents();
        }
        rich.insertBefore(template.content,rich.children[start]||null);
      }
      cached=blocks;
      const current=blockAt(s.pos);
      if(current?.classList.contains('gridwrap') && !current.querySelector('.syntax:not(.escape)') &&
          !rich.querySelector('.syntax.shown,.rawcode:not(.yaml)')) staticTable={node:current,revision};
      if(rich.querySelector('.ink-diagram, [data-mermaid], .ink-mermaid')) void Enrich.hydrate?.(rich);
    }
    putSelection(focus);
    mark();
    if(outlineChanged) Side.outline();
    if(scroll) ensure();
  }
  function readSelection() {
    if(composing) return false;
    let a,b;
    if(s.source) {
      if(document.activeElement!==src) return false;
      a=src.selectionStart;b=src.selectionEnd;
      if(src.selectionDirection==='backward') [a,b]=[b,a];
    } else {
      const sel=getSelection();
      if(!sel.rangeCount || !rich.contains(sel.anchorNode) || !rich.contains(sel.focusNode)) return false;
      if(restored && restored[0]===sel.anchorNode && restored[1]===sel.anchorOffset &&
         restored[2]===sel.focusNode && restored[3]===sel.focusOffset) return false;
      restored=null;
      a=offset(sel.anchorNode,sel.anchorOffset);b=offset(sel.focusNode,sel.focusOffset);
      if(a==null || b==null) return false;
      a=boundary(a);b=boundary(b);
    }
    if(s.pos===b&&s.from===Math.min(a,b)&&s.to===Math.max(a,b)) return false;
    s.passive=false;select(a,b,b);return true;
  }
  function jump(a,b=a,focus=true) {
    s.passive=false;select(a,b);
    // Search selects text without revealing Markdown delimiters. Successive
    // jumps can reuse a preview that already has its syntax hidden.
    if(!focus && a!==b && (s.source || plainPreview)) {
      putSelection(false);mark();
    } else render(focus,false);
    ensure(true);
  }
  function trimUndo() {
    while(history.length>300 || (bytes>16000000 && history.length>1)) {
      let r=history.shift(); bytes-=r.old.length+r.insert.length;
    }
  }
  function apply(next,focus=true,group='') {
    if(!next || composing || s.locked) return false;
    if(next.text===s.text) {select(next.from,next.to);render(focus);return true;}
    if(s.readonly) {toast('当前处于只读模式');return false;}
    const old=s.text,after=next.text;
    let i=0,tail=0,len=Math.min(old.length,after.length);
    while(i<len && old[i]===after[i]) i++;
    while(i+tail<len && old[old.length-1-tail]===after[after.length-1-tail]) tail++;
    const change={i,old:old.slice(i,old.length-tail),insert:after.slice(i,after.length-tail),before:selection(),group,time:Date.now()};
    s.text=after; s.passive=false; select(next.from,next.to);
    change.after=selection();
    const last=history.at(-1);
    if(group==='type' && last?.group===group && !future.length && !change.old && !last.old && last.i+last.insert.length===i && change.time-last.time<850) {
      last.insert+=change.insert;last.after=change.after;last.time=change.time;
    } else history.push(change);
    bytes+=change.old.length+change.insert.length;
    for(const dropped of future) bytes-=dropped.old.length+dropped.insert.length;
    future.length=0;trimUndo();
    revision++;
    changed();render(focus);return true;
  }
  function undo(back) {
    if(s.readonly||composing||s.locked) return;
    const item=(back?history:future).pop();if(!item) return;
    const {i,insert,old}=item;
    s.text=s.text.slice(0,i)+(back?old:insert)+s.text.slice(i+(back?insert:old).length);
    select(...(back?item.before:item.after));(back?future:history).push(item);
    item.group='';s.passive=false;revision++;changed();render();
  }
  function replace(str,from=s.from,to=s.to,group='') {
    str=str.replace(/\r\n?/g,'\n');
    let padding='';
    if(!s.source && (/[\n|]/.test(str) || s.text[to]==='|')) {
      const cell=cellAt(from);
      if(cell && to<=+cell.dataset.end) {
        const before=s.text.slice(+cell.dataset.at,from);
        str=Commands.escapeCell(str,before,s.text.slice(to,+cell.dataset.end));
        // A trailing backslash next to the border of a compact cell escapes its pipe.
        // Add invisible padding *after* the caret, leaving the next keystroke in place.
        if(to===+cell.dataset.end && s.text[to]==='|' && (before+str).match(/\\+$/)?.[0].length%2) padding=' ';
      }
    }
    return apply({text:s.text.slice(0,from)+str+padding+s.text.slice(to),from:from+str.length,to:from+str.length},true,group);
  }
  function command(id,arg) {
    if(id==='undo'||id==='redo') return undo(id==='undo');
    if(id==='selectAll') {select(0,s.text.length);render(true,false);return;}
    if(id==='jumpSelection') {putSelection();ensure(true);return;}
    if(id==='softEnter') {
      const cell=cellAt(s.from);
      if(cell && s.to<=+cell.dataset.end) return replace('<br>');
    }
    const next=Commands.apply(id,s.text,s.from,s.to,arg);
    if(next) apply(next);
  }
  function erase(back,word) {
    if(s.from!==s.to) return replace('');
    const p=boundary(s.pos), str=s.text;
    if(back && p===0 || !back && p===str.length) return;
    const cell=cellAt(p);
    if(cell && p===Number(back?cell.dataset.at:cell.dataset.end)) return;
    if(cell && (back?str[p-1]==='>':str[p]==='<')) {
      const br=(back?str.slice(+cell.dataset.at,p).match(/<br\s*\/?>$/i):str.slice(p,+cell.dataset.end).match(/^<br\s*\/?>/i))?.[0];
      if(br) {
        const i=back?p-br.length:p;
        if(cell.querySelector('[data-obj="'+i+'"] br')) return replace('',i,i+br.length);
      }
    }
    let a=p,b=p;
    const chunk=back?str.slice(Math.max(0,p-256),p):str.slice(p,p+256);
    if(word) {
      if(back) a-=chunk.match(/(?:[\p{L}\d_]+|\s+|.)$/u)?.[0].length||1;
      else b+=chunk.match(/^(?:[\p{L}\d_]+|\s+|.)/u)?.[0].length||1;
    } else if(back) a-=segmenter.segment(chunk).containing(chunk.length-1).segment.length;
    else b+=segmenter.segment(chunk).containing(0).segment.length;
    if(!s.source && back && str.slice(Math.max(0,p-2),p)==='\n\n') a=p-2;
    if(!s.source && !back && str.slice(p,p+2)==='\n\n') b=p+2;
    if(back) a=boundary(a);
    else if(hiddenEscape(b-1)) b++;
    if(cell) {a=Math.max(+cell.dataset.at,a);b=Math.min(+cell.dataset.end,b);}
    replace('',a,b);
  }
  function before(e) {
    if(e.isComposing || composing || !e.cancelable) return;
    e.preventDefault();
    if(s.readonly) return;
    readSelection();
    const kind=e.inputType;
    if(kind==='insertText' || kind==='insertReplacementText') {
      let t=e.data??e.dataTransfer?.getData('text/plain');
      if(t==null) return;
      if(kind==='insertReplacementText' && !s.source) {
        const range=e.getTargetRanges?.()[0];
        if(range) {
          const a=offset(range.startContainer,range.startOffset),b=offset(range.endContainer,range.endOffset);
          if(a!=null && b!=null) return replace(t,boundary(a),boundary(b));
        }
      }
      const pairs={'(':')','[':']','{':'}','"':'"','（':'）','“':'”','【':'】'};
      if(s.pair && Object.hasOwn(pairs,t)) {
        let a=s.from,b=s.to;
        apply({text:s.text.slice(0,a)+t+s.text.slice(a,b)+pairs[t]+s.text.slice(b),from:a+1,to:b+1});
      } else if(s.pair && s.from===s.to && Object.values(pairs).includes(t) && s.text[s.pos]===t) {
        select(s.pos+1);render();
      } else replace(t,s.from,s.to,'type');
    } else if(kind==='insertParagraph'||kind==='insertLineBreak') command(s.source||kind==='insertLineBreak'?'softEnter':'enter');
    else if(kind.startsWith('delete') && kind!=='deleteByCut') erase(kind.endsWith('Backward'),kind.includes('Word'));
    else if(kind==='historyUndo' || kind==='historyRedo') undo(kind==='historyUndo');
  }
  function keydown(e) {
    if(e.isComposing || composing || e.keyCode===229 || e.defaultPrevented) return;
    readSelection();
    const mod=e.ctrlKey&&!e.altKey;
    if(mod && ['KeyZ','KeyY','KeyA'].includes(e.code)) {
      e.preventDefault();command(e.code==='KeyA'?'selectAll':e.code==='KeyY'||e.shiftKey?'redo':'undo');return;
    }
    if(e.key==='Tab'||e.key==='Enter') {
      e.preventDefault();
      if(s.readonly) return;
      command(e.key==='Tab'?(e.shiftKey?'shiftTab':'tab'):s.source||e.shiftKey?'softEnter':'enter');return;
    }
    if(!s.source && !e.altKey && !e.shiftKey && !mod && (e.key==='ArrowLeft'||e.key==='ArrowRight') && s.from===s.to) {
      const back=e.key==='ArrowLeft',p=s.pos,line=blockAt(p);
      if(line && (back?p===+line.dataset.at:p===+line.dataset.end)) {
        e.preventDefault();select(p+(back?-1:1));s.passive=false;render();
      }
    }
  }
  function syncCaret() {
    if(composing||drag || (!s.source && !rich.contains(document.activeElement))) return;
    if(readSelection()) {
      if(!s.source && s.from===s.to) render(true,s.typewriter);
      else mark();
    }
  }
  document.addEventListener('selectionchange',syncCaret);
  src.addEventListener('select',syncCaret);
  rich.addEventListener('mousedown',()=>{drag=true;restored=null;});
  document.addEventListener('mouseup',()=>{
    if(!drag) return;
    drag=false;
    if(!composing && readSelection()) {
      if(s.from===s.to) render(true,false);else mark();
    }
  });
  rich.addEventListener('click',e=>{
    let el=e.target.closest('[data-task],[data-go],[data-url],[data-note],[data-obj]');
    if(!el) return;
    const d=el.dataset;
    if('task' in d) {
      e.preventDefault();
      if(!s.readonly) {select(+d.task);command('toggleTask');}
    } else if('go' in d) {e.preventDefault();jump(+d.go);}
    else if('note' in d) {
      const index=s.text.indexOf('[^'+d.note+']:');if(index!==-1) jump(index);
    } else if('url' in d) {
      e.preventDefault();
      if(el.tagName==='IMG') {
        if(e.ctrlKey||s.readonly||e.detail===2) run('viewImage',el.src);
        else if(el.closest('[data-obj]')) jump(+el.closest('[data-obj]').dataset.obj);
      } else if(s.readonly||e.ctrlKey) run('linkTo',d.url);
    } else if('obj' in d && !s.readonly) jump(+d.obj);
  });
  for(const node of [rich,src]) {
    node.addEventListener('beforeinput',before);
    node.addEventListener('keydown',keydown);
    node.addEventListener('compositionstart',()=>{
      sourceWrap.classList.add('composing');
      readSelection();composingAt=selection();composing=true;
    });
    node.addEventListener('compositionend',e=>{
      sourceWrap.classList.remove('composing');
      if(!composing) return;
      composing=false;select(...composingAt);
      cached=[];
      if(!e.data || !replace(e.data)) render(true,false,true);
    });
    node.addEventListener('contextmenu',e=>{
      e.preventDefault();readSelection();Menus.context(e.clientX,e.clientY);
    });
    node.addEventListener('paste',e=>{
      e.preventDefault();if(s.readonly) return;
      readSelection();
      const file=Array.from(e.clipboardData.files).find(f=>f.type.startsWith('image/'));
      if(file) run('imageFile',file);
      else {
        const text=e.clipboardData.getData('text/plain'),html=e.clipboardData.getData('text/html');
        const value=html&&!s.source?Paste.convert(html,text):text;
        if(value) replace(value);
      }
    });
    for(const name of ['copy','cut']) node.addEventListener(name,e=>{
      e.preventDefault();readSelection();
      const range=s.from===s.to?Commands.apply('selectLine',s.text,s.from):s;
      const value=s.text.slice(range.from,range.to);
      e.clipboardData.setData('text/plain',value);
      if(name==='cut' && !s.readonly) replace('',range.from,range.to);
    });
    node.addEventListener('dragover',e=>e.preventDefault());
    node.addEventListener('drop',e=>{
      e.preventDefault();
      if(s.readonly) return;
      const f=e.dataTransfer.files[0];
      if(f) run(f.type.startsWith('image/')?'imageFile':'dropFile',f);
      else if(e.dataTransfer.getData('text/plain')) replace(e.dataTransfer.getData('text/plain'));
    });
  }
  function mode(source) {
    const previous=s.source?src:scroller, next=source?src:scroller;
    const restore=lastViewport && lastViewport.rev===revision && lastViewport.pos===s.pos &&
      Math.abs(previous.scrollTop-lastViewport.after)<3;
    const top=previous.scrollTop;
    const proportion=top/Math.max(1,previous.scrollHeight-previous.clientHeight);
    s.source=source;sourceWrap.hidden=!s.source;scroller.hidden=s.source;
    render(true,false,true);
    if(restore) next.scrollTop=lastViewport.top;
    else if(s.passive || !s.pos) next.scrollTop=proportion*(next.scrollHeight-next.clientHeight);
    else ensure(true);
    lastViewport={rev:revision,pos:s.pos,top,after:next.scrollTop};
    if(source) sourcePaint();
  }
  function reset() {
    history.length=0;future.length=0;bytes=0;revision++;
    select(0);s.passive=true;
    render(true,false,true);src.scrollTop=scroller.scrollTop=0;
  }
  return {render,command,jump,apply,replace,mode,reset,blockAt,focus:()=>putSelection(),get revision(){return revision;},get viewVersion(){return viewVersion;},
    get canUndo(){return !!history.length;},get canRedo(){return !!future.length;},get composing(){return composing;}};
}
