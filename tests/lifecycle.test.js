'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
const first = 'C:\\a\\one.md', second = 'C:\\b\\two.md';
const oldDraft = 'ink.draft.previous';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

// Run the unmodified app with controllable WebView replies and timers. The
// editor exposes the same callbacks that real input and menu actions use.
async function launch({ startPath = first, read, ask, exported, recover } = {}) {
  const messages = [], errors = [], timers = new Map(), elements = new Map();
  let listener, api, current, candidate, timer = 0;
  const storage = Object.create({
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) {
      if (recover && key.startsWith('ink.draft.') && key !== oldDraft) throw Error('QuotaExceededError');
      this[key] = value;
    },
    removeItem(key) { delete this[key]; }
  });
  if (recover) storage[oldDraft] = JSON.stringify({ text: recover, path: first, time: 1 });
  function element() {
    return {
      dataset: {}, style: { setProperty() {} }, classList: { toggle() {} },
      addEventListener() {}, append() {}, setAttribute() {}, replaceChildren() {},
      querySelectorAll: () => [], querySelector: () => null,
      focus() { document.activeElement = this; },
      showModal() {
        this.open = true;
        queueMicrotask(() => { this.open = false; this.returnValue = 'ok'; this.onclose(); });
      }
    };
  }
  function get(id) {
    if (!elements.has(id)) elements.set(id, { ...element(), id });
    return elements.get(id);
  }
  const document = { ...element(), documentElement: element(), createElement: element, getElementById: get };
  const editor = {
    revision: 0, composing: false,
    reset() { this.revision++; this.focus(); },
    focus() { get('write').focus(); },
    render(focus = true) { if (focus) this.focus(); }
  };
  async function dispatch(m) {
    switch (m.op) {
      case 'init': return { startPath, folder: '', guide: 'C:\\guide.md', test: false };
      case 'title': case 'close': return;
      case 'ask': return ask?.promise ?? 'Cancel';
      case 'read':
        if (read) await read.promise;
        return candidate = { path: m.path, text: '磁盘原文', stamp: 'v1' };
      case 'new': return candidate = { path: '', text: '', stamp: '' };
      case 'accept':
        assert.equal(m.path, candidate.path);
        current = candidate;
        return 'media/';
      case 'save':
        assert.equal(m.path, current?.path, '宿主尚未接受要保存的文档');
        assert.equal(m.stamp, current.stamp);
        current = { path: m.path || second, text: m.text, stamp: 'v2' };
        return { doc: current, media: 'saved/' };
      default: throw Error('未预期的宿主请求 ' + m.op);
    }
  }
  const webview = {
    addEventListener(_, fn) { listener = fn; },
    postMessage(m) {
      messages.push(m);
      dispatch(m).then(result => listener({ data: { id: m.id, result } }),
        error => { errors.push(error); listener({ data: { id: m.id, error: error.message } }); });
    }
  };
  vm.runInNewContext(app, {
    chrome: { webview }, window: element(), document, localStorage: storage,
    console: { error: e => errors.push(e) }, crypto: { randomUUID: () => 'active' },
    navigator: { locks: { request: async (id, options, callback) => callback?.(true) } },
    FormData: class extends Map { constructor() { super(); } },
    Markdown: { esc: String }, Side: { init() {}, update() {} }, Menus: { init() {} },
    Find: { init() {}, close() {}, refresh() {} },
    Exporter: {
      run(kind, snapshot) {
        messages.push({ op: 'export', kind, path: snapshot.path });
        return exported.promise;
      }
    },
    createEditor(callbacks) { api = callbacks; return editor; },
    setTimeout(fn, ms) { timers.set(++timer, { fn, ms }); return timer; },
    clearTimeout(id) { timers.delete(id); }
  }, { filename: 'web/app.js' });
  async function flush() {
    await new Promise(done => setImmediate(done));
    assert.deepEqual(errors, []);
  }
  async function fireTimers() {
    for (const [id, task] of [...timers].sort((a, b) => a[1].ms - b[1].ms)) {
      if (timers.delete(id)) task.fn();
      await flush();
    }
  }
  await flush();
  const { state, run, changed } = api;
  function edit(text) {
    if (state.locked || state.readonly || get('write').contentEditable === 'false') return false;
    state.text = text;
    editor.revision++;
    changed();
    return true;
  }
  return { state, edit, run, flush, fireTimers, document, get, storage,
    calls: op => messages.filter(m => m.op === op) };
}

test('初次载入期间的输入不会被空白兜底覆盖，并且仍能保存', async () => {
  const read = deferred();
  const a = await launch({ read });
  assert.equal(a.calls('read').length, 1);
  const edited = a.edit('载入时输入');
  read.resolve();
  await a.flush();
  if (!edited) {
    assert.equal(a.state.text, '磁盘原文');
    assert.ok(a.edit('载入时输入'), '载入完成后应解锁');
  }
  assert.equal(a.state.text, '载入时输入');
  assert.equal(a.state.dirty, true);
  await a.run('save');
  await a.flush();
  assert.equal(a.calls('save')[0]?.text, '载入时输入');
  assert.equal(a.state.dirty, false);
});

test('恢复草稿时新键写入失败，原有持久副本仍在', async () => {
  const a = await launch({ startPath: '', recover: '仅存的草稿' });
  assert.equal(a.state.text, '仅存的草稿');
  assert.equal(a.state.dirty, true);
  await a.fireTimers();
  assert.equal(JSON.parse(a.storage.getItem(oldDraft))?.text, '仅存的草稿');
});

test('自动保存同一文档时保留查找框焦点', async () => {
  const a = await launch();
  a.state.autosave = true;
  assert.ok(a.edit('需要保存的修改'));
  a.get('find').focus();
  await a.fireTimers();
  assert.equal(a.calls('save').length, 1);
  assert.equal(a.state.dirty, false);
  assert.equal(a.document.activeElement.id, 'find');
});

test('关闭确认期间暂停自动保存，选择放弃不会写盘', async () => {
  const ask = deferred();
  const a = await launch({ ask });
  a.state.autosave = true;
  assert.ok(a.edit('准备放弃的修改'));
  const closing = a.run('close');
  await a.flush();
  assert.equal(a.calls('ask').length, 1);
  await a.fireTimers();
  ask.resolve('No');
  await closing;
  await a.fireTimers();
  assert.equal(a.calls('save').length, 0);
  assert.equal(a.calls('close').length, 1);
});

test('取消关闭后可以继续编辑，确认保存后只写盘一次', async () => {
  const ask = deferred();
  const a = await launch({ ask });
  a.state.autosave = true;
  assert.ok(a.edit('第一版'));
  ask.resolve('Cancel');
  await a.run('close');
  assert.equal(a.calls('close').length, 0);
  assert.equal(a.state.dirty, true);
  assert.ok(a.edit('第二版'));
  ask.promise = Promise.resolve('Yes');
  await a.run('close');
  await a.fireTimers();
  assert.deepEqual(a.calls('save').map(m => m.text), ['第二版']);
  assert.equal(a.calls('close').length, 1);
});

test('导出期间不能切换文档，完成后允许再次打开文件', async () => {
  const exported = deferred();
  const a = await launch({ exported });
  const exporting = a.run('export', 'html');
  await a.flush();
  assert.equal(a.calls('export')[0]?.path, first);
  const switching = a.run('openRecent', second);
  await a.flush();
  assert.equal(a.state.path, first);
  assert.equal(a.calls('read').length, 1);
  exported.resolve('one.html');
  await Promise.all([exporting, switching]);
  await a.run('openRecent', second);
  await a.flush();
  assert.equal(a.state.path, second);
});
