(function () {
  'use strict';

  let bar, run, state, listeners, hoverTimer;
  let root = -1;
  const panels = [];
  const item = (id, label, key, arg) => ({ id, label, key, arg });
  const sub = (label, children) => ({ label, children });
  const table = [
    item('table', '插入表格…', 'Ctrl+T'), null,
    item('rowAbove', '在上方插入行'), item('rowBelow', '在下方插入行', 'Ctrl+Enter'),
    item('deleteRow', '删除行', 'Ctrl+Shift+Backspace'), null,
    item('colLeft', '在左侧插入列'), item('colRight', '在右侧插入列'),
    item('deleteCol', '删除列'), null,
    item('alignLeft', '左对齐'), item('alignCenter', '居中对齐'), item('alignRight', '右对齐')
  ];
  const requiresTable = new Set(table.slice(1).filter(Boolean).map(x => x.id));
  const heading = [...'一二三四五六'].map((n, i) => item('h' + (i + 1), n + '级标题', 'Ctrl+' + (i + 1)));
  const paragraph = [
    ...heading, null, item('p', '段落', 'Ctrl+0'), null,
    item('promote', '提升标题级别', 'Ctrl+='), item('demote', '降低标题级别', 'Ctrl+-'), null,
    sub('表格', table), item('codeblock', '代码块', 'Ctrl+Shift+K'), item('mathblock', '公式块', 'Ctrl+Shift+M'), null,
    item('blockquote', '引用', 'Ctrl+Shift+Q'), null,
    item('ol', '有序列表', 'Ctrl+Shift+['), item('ul', '无序列表', 'Ctrl+Shift+]'),
    item('task', '任务列表', 'Ctrl+Shift+X'), item('toggleTask', '切换任务状态'),
    sub('列表缩进', [item('indent', '增加缩进', 'Ctrl+['), item('outdent', '减少缩进', 'Ctrl+]')]), null,
    item('above', '在上方插入段落'), item('below', '在下方插入段落'), null,
    item('reference', '链接引用'), item('footnote', '脚注'), null,
    item('hr', '水平分割线'), item('toc', '内容目录'), item('yaml', 'YAML Front Matter')
  ];
  const format = [
    item('bold', '加粗', 'Ctrl+B'), item('italic', '斜体', 'Ctrl+I'), item('underline', '下划线', 'Ctrl+U'),
    item('code', '代码', 'Ctrl+Shift+' + String.fromCharCode(96)), item('math', '内联公式'), null,
    item('strike', '删除线', 'Alt+Shift+5'), item('highlight', '高亮'), item('sup', '上标'), item('sub', '下标'), null,
    item('comment', '注释'), item('link', '超链接', 'Ctrl+K'), item('image', '图像', 'Ctrl+Shift+I'), null,
    item('clear', '清除样式', 'Ctrl+\\')
  ];
  const clip = [item('cut', '剪切', 'Ctrl+X'), item('copy', '复制', 'Ctrl+C'), item('paste', '粘贴', 'Ctrl+V')];
  const advanced = [
    item('copyMarkdown', '复制为 Markdown', 'Ctrl+Shift+C'), item('copyPlain', '复制为纯文本'),
    item('copyHtml', '复制为 HTML'), item('pastePlain', '粘贴为纯文本', 'Ctrl+Shift+V')
  ];
  const undo = [item('undo', '撤销', 'Ctrl+Z'), item('redo', '重做', 'Ctrl+Y')];
  const selectAll = item('selectAll', '全选', 'Ctrl+A');
  const edit = [
    ...undo, null, ...clip, sub('复制 / 粘贴为', advanced), null,
    selectAll, item('selectLine', '选中当前行 / 句', 'Ctrl+L'), item('selectScope', '选中当前格式', 'Ctrl+E'),
    item('selectWord', '选中当前词', 'Ctrl+D'), item('deleteWord', '删除当前词', 'Ctrl+Shift+D'),
    sub('行操作', [item('moveUp', '上移一行', 'Alt+↑'), item('moveDown', '下移一行', 'Alt+↓'),
      item('duplicate', '复制当前行'), item('deleteLine', '删除当前行')]),
    sub('转换大小写', [item('upper', '转为大写'), item('lower', '转为小写')]), null,
    item('jumpSelection', '跳转到选区', 'Ctrl+J'), item('find', '查找…', 'Ctrl+F'),
    item('findNext', '查找下一个', 'F3'), item('findPrev', '查找上一个', 'Shift+F3'),
    item('replace', '替换…', 'Ctrl+H'), item('globalSearch', '在文件夹中搜索…', 'Ctrl+Shift+F'), null,
    item('spellcheck', '拼写检查')
  ];
  const exports = [
    ['pdf', 'PDF'], ['html', 'HTML'], ['plainHtml', 'HTML（无样式）'], ['png', '图片（PNG）'],
    ['docx', 'Word（.docx）'], ['epub', 'EPUB'], ['rtf', 'RTF'], ['txt', '纯文本']
  ].map(([format, label]) => item('export', label + '…', null, format));
  function recent(s) {
    const paths = (s.recent || []).map(path => item('openRecent', path, null, path));
    return [...paths, null, item('clearRecent', '清除历史记录')];
  }
  const file = [
    item('new', '新建', 'Ctrl+N'), item('newWindow', '新建窗口', 'Ctrl+Shift+N'), null,
    item('open', '打开…', 'Ctrl+O'), item('openFolder', '打开文件夹…'), item('quickOpen', '快速打开…', 'Ctrl+P'),
    sub('打开最近文件', recent), item('reopen', '重新打开关闭的文件', 'Ctrl+Shift+T'), null,
    item('save', '保存', 'Ctrl+S'), item('saveAs', '另存为…', 'Ctrl+Shift+S'),
    item('reveal', '在文件资源管理器中显示'), null,
    item('importDocx', '导入 Word 文档…'), sub('导出', exports), item('print', '打印…', 'Ctrl+Shift+P'), null,
    item('preferences', '偏好设置…', 'Ctrl+,'), null, item('close', '关闭', 'Ctrl+W')
  ];
  const view = [
    item('sidebar', '显示 / 隐藏侧边栏', 'Ctrl+Shift+L'), item('outline', '大纲', 'Ctrl+Shift+1'),
    item('files', '文档列表', 'Ctrl+Shift+2'), item('tree', '文件树', 'Ctrl+Shift+3'), null,
    item('source', '源代码模式', 'Ctrl+/'), item('focus', '专注模式', 'F8'),
    item('typewriter', '打字机模式', 'F9'), item('readonly', '只读模式'), null,
    item('toolbar', '工具栏'), item('statusbar', '状态栏'), item('alwaysOnTop', '窗口置顶'),
    item('fullscreen', '切换全屏', 'F11'), null,
    item('zoomReset', '实际大小', 'Ctrl+Shift+0'), item('zoomIn', '放大', 'Ctrl+Shift+='),
    item('zoomOut', '缩小', 'Ctrl+Shift+-')
  ];
  const themes = ['Github', 'Gothic', 'Newsprint', 'Night', 'Pixyll', 'Whitey'].map(t => item('theme', t, null, t));
  const top = [
    sub('文件(F)', file), sub('编辑(E)', edit), sub('段落(P)', paragraph), sub('格式(O)', format),
    sub('视图(V)', view), sub('主题(T)', themes),
    sub('帮助(H)', [item('help', '使用说明', 'F1'), null, item('about', '关于…')])
  ];
  const toggles = new Set(['sidebar', 'source', 'focus', 'typewriter', 'toolbar', 'statusbar',
    'alwaysOnTop', 'fullscreen', 'readonly', 'spellcheck']);
  const writes = new Set(['undo', 'redo', 'cut', 'paste', 'pastePlain', 'deleteWord', 'moveUp', 'moveDown',
    'duplicate', 'deleteLine', 'upper', 'lower', 'replace']);
  function collectWrites(items) {
    for (const entry of items) {
      if (!entry) continue;
      if (entry.children) collectWrites(entry.children);
      else writes.add(entry.id);
    }
  }
  collectWrites(paragraph);
  collectWrites(format);

  function disabled(entry, s) {
    const id = entry.id;
    if (s.readonly && writes.has(id)) return true;
    if (requiresTable.has(id)) return !s.table;
    if (id === 'undo') return s.canUndo === false;
    if (id === 'redo') return s.canRedo === false;
    if (entry.children === recent) return !s.recent?.length;
    if (id === 'reveal') return s.path === '';
    if (id === 'reopen') return s.canReopen === false;
    return false;
  }
  function checked({ id, arg }, s) {
    if (toggles.has(id)) return !!s[id];
    if (id === 'theme') return s.theme === arg;
    if (id === 'outline' || id === 'files' || id === 'tree') return s.sidebar && s.tab === id;
    if (id === 'p') return !s.heading;
    if (/^h[1-6]$/.test(id)) return Number(id[1]) === s.heading;
    return undefined;
  }

  // Native clipboard events and editor history are intentionally left to the editor.
  const native = new Set(['Ctrl+X', 'Ctrl+C', 'Ctrl+V', 'Ctrl+A', 'Ctrl+Z', 'Ctrl+Y']);
  const shortcuts = new Map([['Ctrl+Shift+Z', undo[1]]]);
  function indexShortcuts(items) {
    for (const entry of items) {
      if (!entry) continue;
      if (entry.key && !native.has(entry.key)) shortcuts.set(entry.key, entry);
      if (Array.isArray(entry.children)) indexShortcuts(entry.children);
    }
  }
  indexShortcuts(top);
  const special = {
    Equal: '=', Minus: '-', Slash: '/', Backslash: '\\', Backquote: String.fromCharCode(96),
    BracketLeft: '[', BracketRight: ']', Comma: ',', ArrowUp: '↑', ArrowDown: '↓',
    NumpadAdd: '=', NumpadSubtract: '-', NumpadEnter: 'Enter'
  };
  function shortcut(e) {
    let key = special[e.code] || e.key;
    if (/^Digit\d$/.test(e.code)) key = e.code.slice(-1);
    if (key.length === 1) key = key.toUpperCase();
    return (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + key;
  }

  function removeFrom(depth) {
    clearTimeout(hoverTimer);
    for (const p of panels.splice(depth)) {
      p.node.remove();
      if (p.trigger) p.trigger.setAttribute('aria-expanded', 'false');
    }
  }
  function close() {
    removeFrom(0);
    root = -1;
  }
  function invoke(entry) {
    const allowed = !disabled(entry, state());
    close();
    if (allowed) run(entry.id, entry.arg);
  }
  function span(row, name, text) {
    const el = document.createElement('span');
    el.className = 'menu-' + name;
    el.textContent = text;
    row.append(el);
  }
  function select(panel, row, keyboard) {
    if (panel.selected !== row) {
      panel.selected?.classList.remove('is-active');
      panel.selected = row;
      row?.classList.add('is-active');
    }
    if (keyboard && row) row.scrollIntoView({ block: 'nearest' });
  }
  function step(panel, direction) {
    const enabled = panel.rows.filter(row => row.getAttribute('aria-disabled') !== 'true');
    if (!enabled.length) return;
    const i = enabled.indexOf(panel.selected);
    const next = i < 0 ? (direction > 0 ? 0 : enabled.length - 1) : (i + direction + enabled.length) % enabled.length;
    select(panel, enabled[next], true);
  }
  function openChild(panel, row, keyboard) {
    const depth = panels.indexOf(panel) + 1;
    if (!depth || panels[depth]?.trigger === row) return;
    removeFrom(depth);
    if (!row?.entry.children || row.getAttribute('aria-disabled') === 'true') return;
    const rect = row.getBoundingClientRect();
    display(row.entry.children, rect.right - 2, rect.top - 6, row, keyboard);
  }
  function appendRow(panel, entry, s) {
    const row = document.createElement('div');
    panel.node.append(row);
    if (!entry) {
      row.className = 'menu-separator';
      row.setAttribute('role', 'separator');
      return;
    }
    row.className = 'menu-item';
    row.entry = entry;
    panel.rows.push(row);
    const check = checked(entry, s);
    row.setAttribute('role', check === undefined ? 'menuitem' : 'menuitemcheckbox');
    if (check !== undefined) row.setAttribute('aria-checked', String(!!check));
    if (entry.children) {
      row.setAttribute('aria-haspopup', 'menu');
      row.setAttribute('aria-expanded', 'false');
    }
    if (entry.id === 'openRecent') row.title = entry.label;
    span(row, 'check', check ? '✓' : '');
    span(row, 'label', entry.label);
    span(row, 'key', entry.key || '');
    if (entry.children) span(row, 'arrow', '');
    const blocked = disabled(entry, s);
    if (blocked) row.setAttribute('aria-disabled', 'true');
    row.addEventListener('mouseenter', () => {
      clearTimeout(hoverTimer);
      select(panel, blocked ? null : row);
      hoverTimer = setTimeout(() => openChild(panel, row, false), 150);
    });
    if (!blocked) row.addEventListener('click', () => {
      if (entry.children) openChild(panel, row, true);
      else invoke(entry);
    });
  }
  function display(entries, x, y, trigger, keyboard) {
    const s = state();
    const node = document.createElement('div');
    node.className = 'ink-menu';
    node.setAttribute('role', 'menu');
    // Keep the document selection and IME target when clicking a menu item.
    node.addEventListener('mousedown', e => e.preventDefault());
    node.addEventListener('contextmenu', e => e.preventDefault());
    const panel = { node, trigger, rows: [], selected: null };
    const depth = panels.length;
    panels.push(panel);
    trigger?.setAttribute('aria-expanded', 'true');
    if (typeof entries === 'function') entries = entries(s);
    for (const entry of entries) appendRow(panel, entry, s);
    document.body.append(node);
    if (!depth && trigger) node.style.maxHeight = Math.max(32, innerHeight - y - 2) + 'px';
    const w = node.offsetWidth, h = node.offsetHeight;
    if (depth && x + w > innerWidth) x = trigger.getBoundingClientRect().left - w + 2;
    node.style.left = Math.max(1, Math.min(x, innerWidth - w - 2)) + 'px';
    node.style.top = Math.max(1, Math.min(y, innerHeight - h - 2)) + 'px';
    node.addEventListener('scroll', () => {
      if (panels[depth] === panel && panels.length > depth + 1) removeFrom(depth + 1);
    });
    if (keyboard) step(panel, 1);
  }
  function openRoot(index, keyboard) {
    close();
    root = (index + top.length) % top.length;
    const trigger = bar.children[root];
    const rect = trigger.getBoundingClientRect();
    display(top[root].children, rect.left, rect.bottom, trigger, keyboard);
  }
  function context(x, y) {
    close();
    const group = state().table ? [sub('表格', table), null] : [];
    display([...undo, null, ...clip, sub('复制 / 粘贴为', advanced), null, selectAll, null,
      ...group, sub('段落', paragraph), sub('格式', format), null, item('source', '源代码模式', 'Ctrl+/')],
      x, y, null, false);
  }
  function navigate(e) {
    const p = panels.at(-1);
    if (!p) return false;
    const row = p.selected;
    switch (e.key) {
      case 'ArrowDown': case 'ArrowUp':
        step(p, e.key === 'ArrowDown' ? 1 : -1);
        break;
      case 'Home': case 'End':
        select(p, null);
        step(p, e.key === 'Home' ? 1 : -1);
        break;
      case 'ArrowRight':
        if (row?.entry.children) openChild(p, row, true);
        else if (root >= 0) openRoot(root + 1, true);
        break;
      case 'Escape': case 'ArrowLeft':
        if (panels.length > 1) removeFrom(panels.length - 1);
        else if (e.key === 'Escape') close();
        else if (root >= 0) openRoot(root - 1, true);
        break;
      case 'Enter': case ' ':
        if (row?.entry.children) openChild(p, row, true);
        else if (row) invoke(row.entry);
        break;
      case 'Alt': case 'Tab': close(); break;
      default: return false;
    }
    return true;
  }
  function keydown(e) {
    if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || e.metaKey) return;
    if (!panels.length && !e.ctrlKey && !e.altKey && !/^F\d+$/.test(e.key)) return;
    if (document.querySelector('dialog[open], [aria-modal="true"]:not([hidden])') ||
        (!panels.length && e.target.closest?.('input, select, textarea:not(#source), [role=dialog]'))) return;
    const access = e.altKey && !e.ctrlKey && !e.shiftKey ?
      top.findIndex(entry => entry.label.endsWith('(' + e.key.toUpperCase() + ')')) : -1;
    if (access !== -1) openRoot(access, true);
    else if (e.ctrlKey || e.shiftKey || !navigate(e)) {
      const command = shortcuts.get(shortcut(e));
      if (!command) {
        if (panels.length && e.key.length === 1) close();
        return;
      }
      if (requiresTable.has(command.id) && !state().table) return;
      invoke(command);
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function init(element, onRun, getState) {
    close();
    listeners?.abort();
    listeners = new AbortController();
    const signal = listeners.signal;
    bar = element;
    run = onRun;
    state = getState;
    bar.replaceChildren();
    bar.setAttribute('role', 'menubar');
    top.forEach((menu, i) => {
      const title = document.createElement('span');
      title.className = 'menu-title';
      title.textContent = menu.label;
      title.setAttribute('role', 'menuitem');
      title.setAttribute('aria-haspopup', 'menu');
      title.setAttribute('aria-expanded', 'false');
      title.setAttribute('aria-keyshortcuts', 'Alt+' + menu.label.at(-2));
      title.addEventListener('mousedown', e => {
        e.preventDefault();
        if (e.button === 0) {
          if (root === i) close();
          else openRoot(i, false);
        }
      });
      title.addEventListener('mouseenter', () => {
        if (root >= 0 && root !== i) openRoot(i, false);
      });
      bar.append(title);
    });
    document.addEventListener('pointerdown', e => {
      if (!bar.contains(e.target) && !e.target.closest('.ink-menu')) close();
    }, { capture: true, signal });
    document.addEventListener('keydown', keydown, { capture: true, signal });
    window.addEventListener('blur', close, { signal });
    window.addEventListener('resize', close, { signal });
  }

  window.Menus = { init, context, close };
})();
