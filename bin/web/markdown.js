// The source string is authoritative. Display nodes carry LF/UTF-16 offsets.
// An edit never round-trips through HTML, including when a preview cannot render.
(function () {
  'use strict';
  const esc = s => String(s).replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
  const leaf = (raw,i,cls='') => '<span data-i="'+i+'"'+(cls?' class="'+cls+'"':'')+'>'+esc(raw)+'</span>';
  const syntax = (raw,i,show) => leaf(raw,i,show?'syntax shown':'syntax');
  const wrapper = (tag,cls,at,end,html,extra='') => '<'+tag+' data-at="'+at+'" data-end="'+end+'" class="block '+cls+'" '+extra+'>'+html+'</'+tag+'>';
  const special = /(!?\[(?:\\.|[^\]\\])*\]\((?:<[^>]*>|(?:[^()\n]|\([^()]*\))*)\)|!?\[[^\]]*\]\[[^\]]+\]|\[\^[^\]]+\]|<!--.*?-->|<br\s*\/?>|<img\s+[^>]+>|<https?:\/\/[^>]+>|\\\(.*?\\\)|\\[\\*`~_<>[\]()$#|^]|`+[^`]+`+|\*\*\*.+?\*\*\*|\*\*.+?\*\*|__.+?__|~~.+?~~|==.+?==|<u>.+?<\/u>|<sup>.+?<\/sup>|<sub>.+?<\/sub>|<kbd>.+?<\/kbd>|\*[^*\s](?:[^*]*?[^*\s])?\*|(?<!\w)_[^_\s](?:[^_]*?[^_\s])?_(?!\w)|~[^~\s]+~|\^[^^\s]+\^|\$[^$\n]+?\$|:[a-z_+-]+:|https?:\/\/[^\s<>"]+)/gi;
  const emoji={smile:'😄',heart:'❤️',wink:'😉',laughing:'😆',tada:'🎉',fire:'🔥',rocket:'🚀',warning:'⚠️',bulb:'💡',eyes:'👀',ok_hand:'👌',thumbsup:'👍',thumbsdown:'👎',white_check_mark:'✅',x:'❌',sparkles:'✨',star:'⭐',wave:'👋',joy:'😂',grin:'😁',blush:'😊',book:'📖',memo:'📝',coffee:'☕'};
  const safeUrl = url => /^(?:https?:\/\/|mailto:|#)/i.test(url) ? esc(url) : '#';
  function image(url,alt,ctx) {
    let remote=/^https?:\/\//i.test(url);
    let src=remote ? (ctx.remote?url:'') : /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(url)?url:ctx.media+encodeURIComponent(url.toWellFormed());
    return '<img contenteditable="false" alt="'+esc(alt)+'" title="'+esc(url.slice(0,320))+'" '+(src?'src="'+esc(src)+'"':'class="blocked"')+' data-url="'+esc(url)+'">';
  }
  function inline(s,offset,ctx,depth=0) {
    if(depth>6 || !s) return leaf(s,offset);
    let html='',prev=0;
    for(const m of s.matchAll(special)) {
      let token=m[0], i=offset+m.index, end=i+token.length;
      const active=ctx.pos>=i && ctx.pos<=end;
      if(m.index>prev) html+=leaf(s.slice(prev,m.index),offset+prev);
      const mark=(raw,pos)=>syntax(raw,pos,active);
      const replace=(rendered)=>mark(token,i)+'<span contenteditable="false" data-obj="'+i+'">'+rendered+'</span>';
      const wrap=(n,tag,tail=n,attrs='')=>{
        const body=token.slice(n,-tail);
        return mark(token.slice(0,n),i)+'<'+tag+attrs+'>'+(tag==='code'?leaf(body,i+n):inline(body,i+n,ctx,depth+1))+'</'+tag+'>'+mark(token.slice(-tail),end-tail);
      };
      const link=token.match(/^(!?)\[(.*?)](?:\((.*)\)|\[(.+)])$/);
      if(link) {
        const [,pic,title,url,ref]=link;
        let addr=(ref?ctx.refs[ref.toLowerCase()]||'':url).replace(/\s+["'].*?["']$/,'').replace(/^<|>$/g,'');
        if(!addr) html+=leaf(token,i);
        else if(pic) html+=replace(image(addr,title,ctx));
        else html+=wrap(1,'a',token.length-title.length-1,' data-url="'+esc(addr)+'" href="'+safeUrl(addr)+'"');
      } else if(/^<img\s/i.test(token)) {
        const url=token.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
        html+=url?replace(image(url,'',ctx)):leaf(token,i);
      } else if(/^<br/i.test(token)) html+=replace('<br>');
      else if(/^<!--/.test(token)) html+=mark(token,i);
      else if(/^\[\^/.test(token)) html+=wrap(2,'sup',1,' data-note="'+esc(token.slice(2,-1))+'"');
      else if(token[0]===':') html+=emoji[token.slice(1,-1)]?replace(emoji[token.slice(1,-1)]):leaf(token,i);
      else if(/^<?https?:\/\//i.test(token)) {
        const url=token.replace(/^<|>$/g,'');
        html+='<a href="'+safeUrl(url)+'" data-url="'+esc(url)+'">'+leaf(token,i)+'</a>';
      } else if(token[0]==='$'||token.startsWith('\\(')) {
        let n=token[0]==='$'?1:2;
        html+=replace(Enrich.math(token.slice(n,-n),false));
      } else if(token[0]==='\\') html+=mark('\\',i)+leaf(token[1],i+1);
      else if(token[0]==='`') html+=wrap(token.match(/^`+/)[0].length,'code');
      else if(token[0]==='<') {
        let tag=token.match(/^<(\w+)>/)?.[1]?.toLowerCase()||'span';
        html+=wrap(tag.length+2,tag,tag.length+3);
      } else if(token.startsWith('***')) html+='<em>'+wrap(3,'strong')+'</em>';
      else if(token.startsWith('**')||token.startsWith('__')) html+=wrap(2,'strong');
      else if(token.startsWith('~~')) html+=wrap(2,'del');
      else if(token.startsWith('==')) html+=wrap(2,'mark');
      else html+=wrap(1,token[0]==='~'?'sub':token[0]==='^'?'sup':'em');
      prev=m.index+token.length;
    }
    if(prev<s.length || !html) html+=leaf(s.slice(prev),offset+prev);
    return html;
  }
  function cells(s) {
    const out=[];
    let start=0, code=false;
    for(let i=0;i<=s.length;i++) {
      if(s[i]==='`' && s[i-1]!=='\\') code=!code;
      if(i===s.length || (s[i]==='|' && s[i-1]!=='\\' && !code)) {
        const value=s.slice(start,i);
        if(value.trim() || (start!==0 && i!==s.length)) out.push({value:value.trim(),at:start+(value.trim()?value.search(/\S/):Math.floor(value.length/2))});
        start=i+1;
      }
    }
    return out;
  }
  function render(text,ctx) {
    const lines=text.split('\n'), at=[], headings=[], blocks=[], refs=Object.create(null);
    let p=0, fence=null, blanks=0;
    for(let i=0;i<lines.length;i++) {
      const line=lines[i];
      at.push(p);
      let tag=line.match(/^ {0,3}(`{3,}|~{3,}|\$\$\s*$|\\\[\s*$)/)?.[1]?.trim();
      if(fence) { if(line.trim()===fence) fence=null; }
      else if(tag) fence=tag==='\\['?'\\]':tag;
      else {
        let m=line.match(/^ {0,3}(#{1,6})[ \t]+(.*)$/);
        if(m) headings.push({level:m[1].length,title:m[2].replace(/[*`_~]/g,''),from:p});
        else if(line.trim() && /^(=+|-{2,})\s*$/.test(lines[i+1]||'') && !(i===1 && lines[0]==='---'))
          headings.push({level:lines[i+1][0]==='='?1:2,title:line,from:p});
        let ref=line.match(/^\[([^\]]+)\]:\s*(.+)$/);
        if(ref) refs[ref[1].toLowerCase()]=ref[2];
      }
      p+=line.length+1;
    }
    if(ctx.outlineOnly) return {blocks,headings};
    ctx={...ctx,refs};
    const end=i=>at[i]+lines[i].length;
    const inside=(a,b)=>ctx.pos>=at[a]&&ctx.pos<=end(b);
    for(let i=0;i<lines.length;i++) {
      const line=lines[i], start=at[i], active=inside(i,i);
      let m,html='',tag='p',cls='',extra='';
      if(!line) {
        blanks++;
        cls=(i===lines.length-1 || i===0 || blanks%2===0)?'empty':'gap';
        html='<br>';
      } else {
        blanks=0;
        const fence=line.match(/^\s*(`{3,}|~{3,}|\$\$|\\\[)\s*([^`]*)$/);
        if(fence && (!['$$','\\['].includes(fence[1]) || !fence[2])) {
          const tail=fence[1]==='\\['?'\\]':fence[1];
          let j=i+1;
          while(j<lines.length && lines[j].trim()!==tail) j++;
          if(j<lines.length){
            const lang=fence[2].trim().split(/\s/)[0], math=tail==='$$'||tail==='\\]';
            const value=lines.slice(i+1,j).join('\n'), editing=inside(i,j);
            const diagram=!math && /^(mermaid|flow|sequence)$/i.test(lang)?Enrich.diagram(value,lang):null;
            if(editing) {
              for(let k=i;k<=j;k++) blocks.push(wrapper('div','rawcode '+(k===i?'top':k===j?'bottom':''),at[k],end(k),lines[k]?leaf(lines[k],at[k]):'<br>'));
            }
            if(math||diagram) {
              blocks.push(wrapper('div','equation',start,end(j),'<div contenteditable="false" data-obj="'+at[i+1]+'">'+(diagram||Enrich.math(value,true))+'</div>'));
            } else if(!editing) {
              let content=lines.slice(i+1,j).map((l,k)=>'<span data-i="'+at[i+k+1]+'">'+Enrich.code(l,lang)+'</span>').join('\n');
              blocks.push(wrapper('pre','codebox',start,end(j),'<code>'+content+'</code>','data-lang="'+esc(lang)+'"'));
            }
            i=j;continue;
          }
        }
        if (i===0 && line==='---') {
          let j=lines.findIndex((s,k)=>k>0 && /^(---|\.\.\.)$/.test(s));
          if(j>0) {
            for(let k=0;k<=j;k++) blocks.push(wrapper('div','rawcode yaml',at[k],end(k),lines[k]?leaf(lines[k],at[k]):'<br>'));
            i=j; continue;
          }
        }
        if(line.includes('|') && lines[i+1]?.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i+1])) {
          let j=i+1,rows='',alignment=cells(lines[i+1]).map(c=>c.value.startsWith(':')&&c.value.endsWith(':')?'center':c.value.endsWith(':')?'right':'left');
          while(j+1<lines.length && lines[j+1].includes('|')) j++;
          for(let k=i;k<=j;k++) {
            if(k===i+1) continue;
            let td=k===i?'th':'td';
            let row=cells(lines[k]).map((c,index)=>{
              const a=at[k]+c.at;
              return '<'+td+' data-at="'+a+'" data-end="'+(a+c.value.length)+'" style="text-align:'+(alignment[index]||'left')+'">'+(c.value?inline(c.value,a,ctx):'<br>')+'</'+td+'>';
            }).join('');
            rows+='<tr>'+row+'</tr>';
          }
          blocks.push(wrapper('div','gridwrap',start,end(j),'<table><tbody>'+rows+'</tbody></table>'));
          i=j;continue;
        }
        if((m=line.match(/^ {0,3}(#{1,6})([ \t]+)(.*)$/))) {
          tag='h'+m[1].length; extra='id="h-'+start+'"';
          const n=line.length-m[3].length;
          html=syntax(line.slice(0,n),start,active && ctx.pos<start+n)+inline(m[3],start+n,ctx)+(m[3]?'':'<br>');
        } else if(i+1<lines.length && /^(=+|-{2,})\s*$/.test(lines[i+1]) && !inside(i+1,i+1)) {
          tag=lines[i+1][0]==='='?'h1':'h2';extra='id="h-'+start+'"';html=inline(line,start,ctx);i++;
        } else if(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)&&!active) {
          tag='div';html='<hr contenteditable="false" data-obj="'+start+'">';
        } else if(/^\[toc\]\s*$/i.test(line)&&!active) {
          tag='nav';cls='toc';html=headings.map(h=>'<a contenteditable="false" style="padding-left:'+((h.level-1)*18)+'px" data-go="'+h.from+'" href="#h-'+h.from+'">'+esc(h.title)+'</a>').join('')||leaf(line,start);
        } else if((m=line.match(/^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s*)?/))) {
          cls='list'; const done=m[3]?.toLowerCase()==='x',n=m[0].length;
          if(done) cls+=' done';
          extra='style="padding-left:'+(1.8+m[1].replace(/\t/g,'  ').length*.85)+'em"';
          html=syntax(m[0],start,active&&ctx.pos<start+n)+'<span class="bullet" contenteditable="false">'+(m[3]===undefined?(/^\d/.test(m[2])?m[2]:'•'):'<input type="checkbox" data-task="'+start+'" '+(done?'checked':'')+'>')+'</span>'+inline(line.slice(n),start+n,ctx)+(n===line.length?'<br>':'');
        } else if((m=line.match(/^((?:>\s*)+)(.*)$/))) {
          tag='blockquote';cls=/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(m[2])?'alert':'';
          html=syntax(m[1],start,active&&ctx.pos<start+m[1].length)+inline(m[2],start+m[1].length,ctx)+(m[2]?'':'<br>');
        } else if(/^\$\$.+\$\$$/.test(line)&&!active) {
          cls='equation';html='<span contenteditable="false" data-obj="'+start+'">'+Enrich.math(line.slice(2,-2),true)+'</span>';
        } else {
          cls=/^\[[^\]]+\]:/.test(line)?'definition':'';
          html=inline(line,start,ctx);
        }
      }
      blocks.push(wrapper(tag,cls,start,end(i),html,extra));
    }
    return {blocks,headings};
  }
  window.Markdown={render,esc};
})();
