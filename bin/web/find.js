(function () {
  'use strict';

  // The worker runs this same file. Even an expensive user expression can be cancelled.
  if (typeof document === 'undefined') {
    self.onmessage = ({ data }) => {
      try { self.postMessage(search(data)); }
      catch (error) { self.postMessage({ error: error.message }); }
    };
    return;
  }

  function expansion(template, match) {
    return template.replace(/\$(\$|&|`|'|\d\d?|<[^>]*>)/g, (token, name) => {
      if (name === '$') return '$';
      if (name === '&') return match[0];
      if (name === '`') return match.input.slice(0, match.index);
      if (name === "'") return match.input.slice(match.index + match[0].length);
      if (name[0] === '<') return match.groups ? match.groups[name.slice(1, -1)] ?? '' : token;
      if (+name && +name < match.length) return match[+name] ?? '';
      if (name.length === 2 && +name[0] && +name[0] < match.length)
        return (match[+name[0]] ?? '') + name[1];
      return token;
    });
  }

  function search({ text, from, to, term, regex, exactCase, mode, replacement }) {
    const pattern = regex ? term : term.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    const re = new RegExp(pattern, exactCase ? 'gmu' : 'gimu');
    let first, last, prev, next, current, count = 0;
    const ranges = [];
    let output = '', end = 0, caret = 0, changed = false;
    for (const match of text.matchAll(re)) {
      const start = match.index, stop = start + match[0].length;
      const pos = { from: start, to: stop, index: ++count };
      // Limit paint work for very common terms. Navigation and replacement
      // still scan the entire document, including zero-width regex matches.
      if (stop > start && ranges.length < 10000) ranges.push(start,stop);
      if (!first) first = pos;
      last = pos;
      if (start === from && stop === to) current = pos;
      if (start < from) prev = pos;
      else if (!next && !(mode === 'next' && current === pos)) next = pos;
      if (mode !== 'all' && !(mode === 'one' && current === pos)) continue;
      const value = regex ? expansion(replacement, match) : replacement;
      if (output.length + start - end + value.length > 32 * 1024 * 1024)
        throw new Error('替换结果过大，请缩小查找范围。');
      output += text.slice(end, start) + value;
      end = stop;
      if (!changed) caret = output.length;
      changed = true;
    }
    if (changed) {
      output += text.slice(end);
      if (output.length > 32 * 1024 * 1024) throw new Error('替换结果超过文档长度限制。');
      return { count, edit: { text: output, from: caret, to: caret } };
    }
    const hit = mode === 'prev' ? prev || last : mode === 'count' ? current : next || first;
    return { count, hit, ranges };
  }

  const $ = id => document.getElementById(id);
  let api, bar, field, counter, row, replace, worker, timer, timeout;
  let busy = false, generation = 0, result = null;
  const currentName = 'find-current', otherName = 'find-match';
  function clearHighlights() {
    result = null;
    if ($('findSource')) $('findSource').hidden=true;
    for (const name of [currentName, otherName]) CSS.highlights?.delete(name);
    $('work')?.classList.remove('find-active');
  }

  // Match positions are UTF-16 offsets in the original Markdown. The editor
  // gives each displayed leaf its source offset. Code highlighting may split
  // one leaf into several text nodes. In source view #paint mirrors #source.
  function mapRanges(root, source, ranges, hit) {
    const active = new Highlight(), other = new Highlight(), fragments = new Map();
    const extra = hit && hit.from < hit.to && (!ranges.length || hit.from > ranges.at(-2));
    const points = extra ? ranges.concat(hit.from,hit.to) : ranges;
    let i = 0;
    function visit(element, start) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let node;
      while (i < points.length && (node = walker.nextNode())) {
        const end = start + node.length;
        while (i < points.length && points[i] < end) {
          const from = points[i], to = points[i+1];
          if (to > start) {
            const range = document.createRange();
            range.setStart(node, Math.max(0,from-start));
            range.setEnd(node, Math.min(node.length,to-start));
            if (!fragments.has(from)) fragments.set(from,[]);
            fragments.get(from).push(range);
            other.add(range);
          }
          if (to > end) break;
          i+=2;
        }
        start = end;
      }
    }
    if (source) visit(root,0);
    else if (points.length) {
      for (const leaf of root.querySelectorAll('[data-i]:not(.syntax),[data-i].shown')) {
        if (i>=points.length) break;
        const start = +leaf.dataset.i;
        while (i<points.length && points[i+1]<=start) i+=2;
        if (points[i]<start+leaf.textContent.length) visit(leaf,start);
      }
    }
    CSS.highlights.set(otherName,other);
    CSS.highlights.set(currentName,active);
    // Reuse every unchanged Range when cycling through matches. One match
    // can cover multiple tokens, e.g. a key and a string in a code block.
    let previous;
    return current => {
      if (current !== previous) {
        for (const part of active) other.add(part);
        active.clear();
        for (const part of fragments.get(current?.from)||[]) {
          other.delete(part);
          active.add(part);
        }
        previous=current;
      }
      return active.values().next().value;
    };
  }
  function reveal(range, source) {
    const viewport = $(source?'source':'scroll');
    if (!viewport) return;
    if (source) $('paint').scrollTop=viewport.scrollTop;
    const rect=range.getBoundingClientRect(), box=viewport.getBoundingClientRect();
    if (!rect.height) return;
    const clip=range.startContainer.parentElement.closest('.gridwrap,pre.codebox');
    if (clip && !source) {
      const bounds=clip.getBoundingClientRect();
      if (rect.left<bounds.left || rect.right>bounds.right)
        clip.scrollLeft+=(rect.left+rect.right-bounds.left-bounds.right)/2;
    }
    // Actual glyph positions also handle wrapped CJK text in source view.
    const top=Math.max(box.top,bar.getBoundingClientRect().bottom);
    if (source || rect.top<top || rect.bottom>box.bottom) {
      viewport.scrollTop+=(rect.top+rect.bottom-top-box.bottom)/2;
      if (source) $('paint').scrollTop=viewport.scrollTop;
    }
  }
  function repaint(scroll=false) {
    if (!result || bar.hidden) return;
    const {source,from,to}=api.get();
    const {count,ranges}=result;
    // The selected occurrence is also the target of "Replace". Follow manual
    // selection changes instead of leaving a different occurrence orange.
    if (result.from!==from || result.to!==to) {
      if (ranges.length!==count*2) return refresh();
      let index=0;
      while (index<ranges.length && ranges[index]<from) index+=2;
      result.hit=ranges[index]===from && ranges[index+1]===to ? {from,to,index:index/2+1} : null;
      result.from=from;result.to=to;
      message((result.hit?.index || 0)+' / '+count);
    }
    const {hit}=result;
    const root=$(source?'paint':'write');
    if (!root) return;
    $('work')?.classList.toggle('find-active',!!hit && hit.from===from && hit.to===to);
    if (!CSS.highlights || typeof Highlight==='undefined') return;
    const version=api.viewVersion?.();
    if (root!==result.root || result.version!==version) {
      result.root=root;
      result.version=version;
      result.activate=mapRanges(root,source,ranges,hit);
    }
    const first=result.activate(hit);
    if ($('findSource')) $('findSource').hidden=!!(source || !hit || hit.from===hit.to || first);
    if (first && scroll) reveal(first,source);
  }
  function display(data,mode) {
    const {count,hit,ranges=[]}=data;
    const active=document.activeElement;
    const cached=result?.ranges===ranges ? result : null;
    result=null;
    if (hit && mode!=='count') {
      api.jump(hit.from,hit.to,false);
      if (bar.contains(active) && !bar.hidden) active.focus({preventScroll:true});
    }
    const {from,to}=api.get();
    result={...cached,count,hit,ranges,term:field.value,from,to};
    message((hit?.index || 0)+' / '+count);
    if (count>5000) counter.title='同时标出前 5,000 处和当前结果，仍可遍历全部匹配。';
    repaint(mode!=='count');
  }
  function cancel() {
    generation++;
    clearTimeout(timer);
    clearTimeout(timeout);
    if (busy) {
      worker.terminate();
      worker = null;
      busy = false;
    }
  }
  function close() {
    cancel();
    clearHighlights();
    bar.hidden = true;
  }
  function dismiss() {
    close();
    api.focus();
  }
  function showReplace(visible) {
    row.hidden = !visible;
    $('expand').textContent = visible ? '⌄' : '›';
    $('expand').title = visible ? '隐藏替换' : '显示替换';
    $('expand').setAttribute('aria-expanded', String(visible));
  }
  function message(value, error = '') {
    counter.textContent = value;
    counter.title = error;
    field.setAttribute('aria-invalid', String(!!error));
  }
  function request(mode) {
    cancel();
    if (bar.hidden) return;
    const requestId=generation;
    const { text, from, to, readonly } = api.get();
    $('replaceOne').disabled = $('replaceAll').disabled = readonly || !field.value;
    if (!field.value) { clearHighlights();return message(''); }
    // Navigate already-known, nonempty results synchronously. In particular
    // fast Enter repeats must not cancel each other's worker replies.
    if ((mode==='next' || mode==='prev') && result?.hit && result.term===field.value &&
        result.hit.from===from && result.hit.to===to && result.count*2===result.ranges.length) {
      const {ranges,count,hit}=result;
      const index=(hit.index-1+count+(mode==='next'?1:-1))%count;
      return display({ranges,count,hit:{from:ranges[2*index],to:ranges[2*index+1],index:index+1}},mode);
    }
    const changing = mode === 'one' || mode === 'all';
    if (changing && readonly) return api.toast('当前文档为只读。');
    const fail = error => {
      if (requestId!==generation) return;
      cancel();
      clearHighlights();
      message('出错', error);
      if (changing) api.toast(error);
    };
    try {
      if (!worker) worker = new Worker('find.js');
      busy = true;
      worker.onerror = e => { e.preventDefault(); fail('无法启动查找，请重新打开文档。'); };
      worker.onmessage = ({ data: result }) => {
        if (requestId!==generation) return;
        clearTimeout(timeout);
        busy = false;
        if (result.error) return fail(result.error);
        const now = api.get();
        if (bar.hidden || now.text !== text) return;
        if (now.from !== from || now.to !== to) return refresh();
        if (result.edit) {
          if (now.readonly) return refresh();
          api.apply(result.edit, false);
          if (mode === 'all') api.toast('已替换 ' + result.count + ' 处。');
          request(mode === 'all' ? 'count' : from===to ? 'next' : 'initial');
          return;
        }
        display(result,mode);
      };
      timeout = setTimeout(() => fail('查找耗时过长，请简化表达式。'), 2500);
      worker.postMessage({
        text, from, to, term: field.value, mode, replacement: replace.value,
        regex: $('regex').classList.contains('on'), exactCase: $('case').classList.contains('on')
      });
    } catch (error) { fail(error.message); }
  }
  function schedule(mode) {
    if (bar.hidden) return;
    cancel();
    clearHighlights();
    message(field.value ? '…' : '');
    timer = setTimeout(() => request(mode), 110);
  }
  function refresh() { schedule('count'); }
  function run(id) {
    const opening = id === 'find' || id === 'replace';
    const { text, from, to, readonly } = api.get();
    if (opening && (bar.hidden || !bar.contains(document.activeElement)) && to > from && to - from <= 512) {
      const selected = text.slice(from, to);
      if (!selected.includes('\n')) field.value = selected;
    }
    if (bar.hidden || opening) showReplace(id === 'replace' && !readonly);
    bar.hidden = false;
    if (opening || !field.value) {
      field.focus();
      field.select();
    }
    request(opening ? 'initial' : id === 'findPrev' ? 'prev' : 'next');
  }
  function init(callbacks) {
    api = callbacks;
    bar = $('findbar');
    field = $('find');
    replace = $('replacement');
    counter = $('matches');
    row = $('replaceRow');
    counter.setAttribute('role', 'status');
    $('hideFind').title = '关闭（Esc）';
    field.oninput = e => {
      if (!e.isComposing) schedule('initial');
    };
    field.oncompositionstart = () => {cancel();clearHighlights();};
    field.oncompositionend = () => schedule('initial');
    $('expand').onclick = () => {
      showReplace(row.hidden);
      (row.hidden ? field : replace).focus();
    };
    for (const id of ['case', 'regex']) {
      const button = $(id);
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => {
        clearHighlights();
        button.setAttribute('aria-pressed', String(button.classList.toggle('on')));
        field.focus();
        request('initial');
      };
    }
    for (const button of bar.querySelectorAll('[data-act]')) button.onclick = () => run(button.dataset.act);
    $('hideFind').onclick = dismiss;
    if ($('findSource')) $('findSource').onclick = () => {
      if (!api.get().source) api.showSource();
      field.focus({preventScroll:true});
    };
    $('replaceOne').onclick = () => request('one');
    $('replaceAll').onclick = () => request('all');
    bar.onmousedown = e => { if (e.target.closest('button')) e.preventDefault(); };
    bar.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') dismiss();
      else if (e.key === 'Enter' && e.target === replace) request(e.ctrlKey ? 'all' : 'one');
      else if ((e.key === 'Enter' && e.target === field) || e.key === 'F3') request(e.shiftKey ? 'prev' : 'next');
      else if (e.ctrlKey && /^[fh]$/i.test(e.key)) run(e.key.toLowerCase() === 'f' ? 'find' : 'replace');
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
  }

  window.Find = { init, run, close, refresh, repaint };
})();
