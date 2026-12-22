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
    let output = '', end = 0, caret = 0, changed = false;
    for (const match of text.matchAll(re)) {
      const start = match.index, stop = start + match[0].length;
      const pos = { from: start, to: stop, index: ++count };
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
    return { count, hit };
  }

  const $ = id => document.getElementById(id);
  let api, bar, field, counter, row, replace, worker, timer, timeout;
  let busy = false;
  function cancel() {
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
    const { text, from, to, readonly } = api.get();
    $('replaceOne').disabled = $('replaceAll').disabled = readonly || !field.value;
    if (!field.value) return message('');
    const changing = mode === 'one' || mode === 'all';
    if (changing && readonly) return api.toast('当前文档为只读。');
    const active = document.activeElement;
    const fail = error => {
      cancel();
      message('出错', error);
      if (changing) api.toast(error);
    };
    try {
      if (!worker) worker = new Worker('find.js');
      busy = true;
      worker.onerror = e => { e.preventDefault(); fail('无法启动查找，请重新打开文档。'); };
      worker.onmessage = ({ data: result }) => {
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
        const { count, hit } = result;
        message((hit?.index || 0) + ' / ' + count);
        if (!hit || mode === 'count') return;
        api.jump(hit.from, hit.to, false);
        if (bar.contains(active) && !bar.hidden) active.focus({ preventScroll: true });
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
    field.oninput = () => schedule('initial');
    $('expand').onclick = () => {
      showReplace(row.hidden);
      (row.hidden ? field : replace).focus();
    };
    for (const id of ['case', 'regex']) {
      const button = $(id);
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => {
        button.setAttribute('aria-pressed', String(button.classList.toggle('on')));
        field.focus();
        request('initial');
      };
    }
    for (const button of bar.querySelectorAll('[data-act]')) button.onclick = () => run(button.dataset.act);
    $('hideFind').onclick = dismiss;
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

  window.Find = { init, run, close, refresh };
})();
