(() => {
  'use strict';
  let el, call, run, get, jump, body, tabs, tools, searchBar, query, searchIcon, quick, grip;
  let root = '', current = '', tab = '', shown = false, searching = false;
  let refreshing = 0, looking = 0, indexing = 0, timer, activeHeading, headingRows = [];
  let folded = new Set(), expanded = new Set(), articleIndex, quickIndex, historyScroll = {};
  const nodes = new Map();
  const name = path => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
  const canonical = path => (path || '').replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();
  const same = (a,b) => canonical(a) === canonical(b);
  const parent = path => path.replace(/[\\/][^\\/]+$/, '').replace(/^([a-z]:)$/i,'$1\\');
  const relative = path => root && canonical(path).startsWith(canonical(root) + '\\')
      ? path.slice(root.length).replace(/^[\\/]+/, '') : path;
  const byName = new Intl.Collator('zh-CN', { numeric: true, sensitivity:'base' });
  const icons = {
    tree: 'M3 3h5v4H3zM3 10h5v4H3zM3 17h5v4H3zM11 5h10M11 12h10M11 19h10',
    list: 'M3 5h18M3 9h12M3 15h18M3 19h12',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
    folder: 'M2 6a1 1 0 0 1 1-1h6l2 2h10a1 1 0 0 1 1 1v11H2zM2 10h20',
    file: 'M5 2h9l5 5v15H5zM14 2v6h5M8 12h8M8 16h8',
    add: 'M12 5v14M5 12h14', close:'M6 6l12 12M6 18 18 6', down:'m6 9 6 6 6-6',
    right:'m9 6 6 6-6 6', refresh:'M20 10a8 8 0 1 0-1 6M20 4v6h-6',
    location: 'M19 12a7 7 0 1 0-14 0 7 7 0 1 0 14 0M12 2v5M12 17v5M2 12h5M17 12h5',
    fold: 'm6 3 6 6 6-6M6 21l6-6 6 6', expand:'m6 9 6-6 6 6M6 15l6 6 6-6'
  };
  function make(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function icon(key) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path = document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('viewBox','0 0 24 24');
    path.setAttribute('d',icons[key]);
    svg.append(path);
    return svg;
  }
  function button(label, onClick, key) {
    const b = make('button',key ? 'sd-icon' : 'sd-button');
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label',label);
    b.append(key ? icon(key) : label);
    b.onclick = onClick;
    return b;
  }
  function message(text, offer = false) {
    const n = make('div','sd-note',text);
    if (offer) n.append(button('打开文件夹',() => run('openFolder')));
    body.replaceChildren(n);
  }
  function resize(size) {
    const width = Math.max(154, Math.min(620, window.innerWidth - 215, size));
    el.style.width = width + 'px';
    grip.setAttribute('aria-valuenow',String(width));
    return width;
  }
  function resizer() {
    grip = make('div','sd-grip');
    grip.tabIndex = 0;
    grip.setAttribute('role','separator');
    grip.setAttribute('aria-orientation','vertical');
    grip.setAttribute('aria-label','调整侧边栏宽度');
    grip.setAttribute('aria-valuemin','154');
    grip.setAttribute('aria-valuemax','620');
    function store(size) { localStorage.setItem('inkstone.sideWidth',String(resize(size))); }
    grip.onpointerdown = e => {
      if (e.button !== 0) return;
      grip.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    grip.onpointermove = e => {
      if (grip.hasPointerCapture(e.pointerId)) resize(e.clientX - el.getBoundingClientRect().left);
    };
    grip.onlostpointercapture = () => store(el.offsetWidth);
    grip.ondblclick = () => store(258);
    grip.onkeydown = e => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        store(el.offsetWidth + (e.key === 'ArrowLeft' ? -10 : 10));
      }
    };
    const adjust = () => resize(Number(localStorage.getItem('inkstone.sideWidth')) || 258);
    adjust();
    window.addEventListener('resize', adjust);
    return grip;
  }
  function init(api) {
    ({el, call, run, get, jump} = api);
    el.setAttribute('aria-label','文档导航');
    tabs = make('div','sd-tabs');
    const files = button('文件', () => run(localStorage.getItem('inkstone.sideView') === 'files' ? 'files' : 'tree'));
    const outline = button('大纲', () => run('outline'));
    searchIcon = button('搜索', () => searching ? endSearch() : search(), 'search');
    tabs.append(files, outline, searchIcon);
    searchBar = make('div','sd-search');
    query = make('input');
    query.type = 'search';
    query.autocomplete = 'off';
    query.oninput = delaySearch;
    query.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); endSearch(); }
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        const first = body.querySelector('.sd-row');
        if (first && e.key === 'ArrowDown') first.focus();
        else if (first) first.click();
        else find();
      }
    };
    searchBar.append(query, button('关闭搜索',endSearch,'close'));
    searchBar.hidden = true;
    body = make('div','sd-body');
    body.tabIndex = 0;
    body.onkeydown = navigate;
    tools = make('div','sd-tools');
    el.replaceChildren(tabs, searchBar, body, tools, resizer());
    update();
  }
  function toolbar() {
    tools.replaceChildren();
    const folder = button(root || '打开文件夹', () => run('openFolder'));
    folder.className = 'sd-folder';
    folder.replaceChildren(icon('folder'),make('span','',root ? name(root) : '打开文件夹'),icon('down'));
    tools.append(folder);
    if (tab === 'outline') {
      const collapse = !folded.size;
      tools.append(button(collapse ? '折叠全部' : '展开全部',() => {
        folded = new Set(collapse ? get().headings.map((h,i) => i) : []);
        renderOutline();
        toolbar();
      },collapse ? 'fold' : 'expand'));
    } else {
      tools.append(button('新建文档',() => run('new'),'add'),
        button('在侧边栏中定位', reveal, 'location'),
        button('刷新文件夹', refresh, 'refresh'),
        button(tab === 'tree' ? '文章列表' : '文件树', () => run(tab === 'tree' ? 'files' : 'tree'), tab === 'tree' ? 'list' : 'tree'));
    }
  }
  function update() {
    const state = get();
    const folder = state.folder || (state.path && parent(state.path)) || '';
    const next = state.tab || 'tree';
    const changed = !same(folder,root), fileChanged = !same(current,state.path);
    if (shown) historyScroll[tab] = body.scrollTop;
    if (changed) {
      root = folder;
      nodes.clear(); expanded.clear(); articleIndex = quickIndex = null;
      ++indexing;
      historyScroll = {};
    }
    if (fileChanged) {
      folded.clear();
      // Save As can add an entry to an already expanded folder.
      if (!changed && state.path) {
        nodes.delete(canonical(parent(state.path)));
        articleIndex = quickIndex = null;
        ++indexing;
      }
    }
    if ((tab === 'outline') !== (next === 'outline')) { searching = false; query.value = ''; }
    if (tab !== next || changed) { clearTimeout(timer); ++looking; }
    current = state.path || '';
    tab = next;
    shown = !!state.sidebar;
    el.hidden = !shown;
    ++refreshing;
    if (!shown) return;
    if (tab !== 'outline') localStorage.setItem('inkstone.sideView',tab);
    tabs.children[0].setAttribute('aria-pressed',String(tab !== 'outline'));
    tabs.children[1].setAttribute('aria-pressed',String(tab === 'outline'));
    toolbar();
    showSearch();
    if (searching) { find(); return; }
    if (tab === 'tree') expandPath();
    render();
  }
  function render() {
    if (tab === 'outline') renderOutline();
    else if (!root) message('尚未打开文件夹',true);
    else if (tab === 'files') articles();
    else tree();
  }
  function refresh() {
    ++indexing;
    nodes.clear();
    articleIndex = quickIndex = null;
    if (searching) find();
    else render();
  }
  function expandPath() {
    if (!root || !canonical(current).startsWith(canonical(root)+'\\')) return;
    let path = parent(current);
    while (path && !same(path,root)) {
      expanded.add(canonical(path));
      const up = parent(path);
      if (path === up) break;
      path = up;
    }
  }
  function reveal() {
    if (searching) endSearch();
    if (current && !canonical(current).startsWith(canonical(root)+'\\')) {
      message('当前文档不在此文件夹中',true);
      return;
    }
    expandPath();
    if (tab === 'tree') tree(current);
    else body.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
  }
  function row(title, level, action) {
    const n = make('button','sd-row');
    n.type = 'button';
    n.title = title;
    n.tabIndex = -1;
    n.dataset.level = level;
    n.style.setProperty('--depth',Math.min(level,12));
    n.onclick = action;
    return n;
  }
  function arrow(open) {
    const a = make('span','sd-arrow');
    if (open != null) a.append(icon(open ? 'down' : 'right'));
    return a;
  }
  function navigate(e) {
    if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    const all = [...body.querySelectorAll('.sd-row')];
    const i = all.indexOf(e.target);
    const n = all[i];
    let dest;
    switch (e.key) {
      case 'ArrowDown': dest = all[Math.min(i+1,all.length-1)]; break;
      case 'ArrowUp':
        if (!i && searching) dest = query;
        else dest = all[i < 0 ? all.length-1 : Math.max(0,i-1)];
        break;
      case 'Home': dest = all[0]; break;
      case 'End': dest = all.at(-1); break;
      case 'ArrowLeft':
        if (n?.getAttribute('aria-expanded') === 'true') n.toggleBranch();
        else if (n) dest = all.slice(0,i).reverse().find(x => +x.dataset.level < +n.dataset.level);
        break;
      case 'ArrowRight':
        if (n?.getAttribute('aria-expanded') === 'false') n.toggleBranch();
        else if (n && +all[i+1]?.dataset.level > +n.dataset.level) dest = all[i+1];
        break;
      case 'Escape': if (searching) endSearch(); else jump(get().pos); break;
      case 'F5': refresh(); break;
      default: return;
    }
    dest?.focus();
    e.preventDefault();
    e.stopPropagation();
  }
  function renderOutline(focus) {
    const hs = get().headings;
    const filter = searching ? query.value.trim().toLowerCase() : '';
    const fragment = document.createDocumentFragment();
    headingRows = [];
    activeHeading = null;
    const stack = [];
    let hideAt = 7;
    hs.forEach((h,i) => {
      if (h.level > hideAt && !filter) return;
      hideAt = 7;
      while (stack.length && stack.at(-1) >= h.level) stack.pop();
      const depth = stack.length;
      stack.push(h.level);
      if (filter && !h.title.toLowerCase().includes(filter)) return;
      const branch = !filter && hs[i+1]?.level > h.level;
      const open = !folded.has(i);
      if (branch && !open) hideAt = h.level;
      const n = row(h.title,depth,() => jump(h.from));
      n.classList.add('sd-heading');
      const a = arrow(branch ? open : null);
      if (branch) {
        n.setAttribute('aria-expanded',String(open));
        n.toggleBranch = () => {
          if (open) folded.add(i); else folded.delete(i);
          toolbar(); renderOutline(i);
        };
        a.onclick = e => { e.stopPropagation(); n.toggleBranch(); };
      }
      n.append(a, make('span','sd-label',h.title || '无标题'));
      headingRows.push({from:h.from, node:n, index:i});
      fragment.append(n);
    });
    if (!headingRows.length) { message(filter ? '没有匹配的标题' : '暂无标题'); return; }
    body.replaceChildren(fragment);
    body.scrollTop = historyScroll.outline || 0;
    active();
    if (focus != null) headingRows.find(h => h.index === focus)?.node.focus();
  }
  function outline() {
    if (shown && tab === 'outline') {
      historyScroll.outline = body.scrollTop;
      renderOutline();
    }
  }
  function active() {
    if (!shown || tab !== 'outline' || !headingRows.length) return;
    const pos = get().pos;
    let l = 0, r = headingRows.length;
    while (l < r) {
      const m = (l+r) >> 1;
      if (headingRows[m].from <= pos) l = m+1; else r = m;
    }
    const n = headingRows[l-1]?.node;
    if (activeHeading === n) return;
    activeHeading?.removeAttribute('aria-current');
    activeHeading = n;
    if (n) {
      n.setAttribute('aria-current','true');
      if (!searching && !body.contains(document.activeElement)) n.scrollIntoView({block:'nearest'});
    }
  }
  function children(path) {
    const id = canonical(path);
    if (!nodes.has(id)) {
      const pending = call('tree',{path}).then(entries =>
        entries.sort((a,b) => Number(b.folder)-Number(a.folder) || byName.compare(a.name,b.name)));
      nodes.set(id,pending);
      pending.catch(() => { if (nodes.get(id) === pending) nodes.delete(id); });
    }
    return nodes.get(id);
  }
  async function tree(focus) {
    const seq = ++refreshing;
    const frag = document.createDocumentFragment();
    let target;
    async function fill(path,level) {
      let entries;
      try { entries = await children(path); }
      catch (error) { frag.append(make('div','sd-note',error.message)); return; }
      if (seq !== refreshing) return;
      if (level && !entries.length) {
        const empty = make('div','sd-empty','空文件夹');
        empty.style.paddingLeft = 24 + level*15 + 'px';
        frag.append(empty);
      }
      for (const item of entries) {
        if (seq !== refreshing) return;
        const key = canonical(item.path);
        const open = expanded.has(key);
        const n = row(item.path,level,() => run('openRecent',item.path));
        if (item.folder) {
          n.setAttribute('aria-expanded',String(open));
          n.onclick = n.toggleBranch = () => {
            if (open) expanded.delete(key); else expanded.add(key);
            historyScroll.tree = body.scrollTop;
            tree(item.path);
          };
        } else if (same(item.path,current)) n.setAttribute('aria-current','true');
        if (focus && same(focus,item.path)) target = n;
        n.append(arrow(item.folder ? open : null),icon(item.folder ? 'folder' : 'file'),make('span','sd-label',item.name));
        frag.append(n);
        if (item.folder && open) await fill(item.path,level+1);
      }
    }
    await fill(root,0);
    if (seq !== refreshing) return;
    if (!frag.childNodes.length) { message('文件夹中没有 Markdown 文档'); return; }
    body.replaceChildren(frag);
    body.scrollTop = historyScroll.tree || 0;
    target?.focus();
    if (!focus) body.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
  }
  // Limit deep traversal so opening a drive does not block typing or flood the host.
  async function collect(path, stop) {
    if (!path) return {items:[],partial:false};
    const todo = [path], items = [];
    let partial = false;
    for (let i=0; i<todo.length; ++i) {
      if (i >= 500 || items.length >= 5000 || stop()) { partial = true; break; }
      try {
        for (const item of await children(todo[i])) {
          if (item.folder) {
            if (todo.length < 500) todo.push(item.path); else partial = true;
          } else items.push(item);
          if (items.length === 5000) { partial = true; break; }
        }
      } catch { partial = true; }
    }
    items.sort((a,b) => byName.compare(a.name,b.name));
    return {items,partial};
  }
  function documentRow(item,caption,action) {
    const n = row(item.path,0,action);
    n.classList.add('sd-article');
    if (same(current,item.path)) n.setAttribute('aria-current','true');
    n.append(make('span','sd-label',item.name),make('small','',caption));
    return n;
  }
  async function articles() {
    const seq = ++refreshing, version = indexing;
    if (!articleIndex) {
      message('正在读取文档列表…');
      const data = await collect(root,() => version !== indexing || seq !== refreshing);
      if (seq !== refreshing || version !== indexing) return;
      quickIndex = articleIndex = data;
    }
    const frag = document.createDocumentFragment();
    for (const item of articleIndex.items) {
      frag.append(documentRow(item,relative(item.path),() => run('openRecent',item.path)));
    }
    if (articleIndex.partial) frag.append(make('div','sd-note','仅显示部分文档，请打开更具体的文件夹。'));
    if (!frag.childNodes.length) { message('文件夹中没有 Markdown 文档'); return; }
    body.replaceChildren(frag);
    body.scrollTop = historyScroll.files || 0;
    body.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
  }
  function showSearch() {
    searchBar.hidden = !searching;
    searchIcon.setAttribute('aria-pressed',String(searching));
    query.placeholder = tab === 'outline' ? '搜索标题' : '在文件夹中搜索';
    query.setAttribute('aria-label',query.placeholder);
  }
  function search() {
    if (!shown) { run('sidebar'); }
    searching = true;
    ++refreshing;
    showSearch();
    query.focus();
    query.select();
    find();
  }
  function endSearch() {
    searching = false;
    ++looking;
    clearTimeout(timer);
    query.value = '';
    showSearch();
    render();
  }
  function delaySearch() {
    ++looking;
    clearTimeout(timer);
    if (tab === 'outline') renderOutline();
    else if (!query.value.trim()) find();
    else {
      message('正在搜索…');
      timer = setTimeout(find,280);
    }
  }
  // Matching in the original text preserves UTF-16 offsets. Lowercasing the
  // whole line can change its length (for example, a dotted capital I).
  function literal(term) {
    return new RegExp(term.replace(/[.*+?^$()|[\]\\]/g,'\\$&'),'iu');
  }
  async function openHit(hit, term) {
    if (!same(current,hit.path) && !await run('openRecent',hit.path)) return;
    const {text,path} = get();
    if (!same(path,hit.path) || !searching || query.value.trim()!==term) return;
    // Disk matches can be out of date if the user inserted or removed lines.
    // Use the closest surviving match, never the stale line's first character.
    const pattern=literal(term);
    let start=0, closest, distance=Infinity;
    for (let line=1; start<=text.length && line-hit.line<distance; line++) {
      const end=text.indexOf('\n',start);
      const match=pattern.exec(text.slice(start,end<0 ? undefined : end));
      if (match) {
        closest=start+match.index;
        distance=Math.abs(line-hit.line);
      }
      if (end<0) break;
      start=end+1;
    }
    if (closest!=null) jump(closest,closest+term.length);
    else {
      const status=body.querySelector('.sd-results');
      if (status) status.textContent='当前文档中已找不到该匹配，请刷新搜索结果。';
    }
  }
  async function find() {
    if (!searching || !shown) return;
    clearTimeout(timer);
    if (tab === 'outline') { renderOutline(); return; }
    if (!root) { message('请先选择搜索范围',true); return; }
    const term = query.value.trim();
    if (!term) { message('输入要搜索的文本'); return; }
    const seq = ++looking;
    message('正在搜索…');
    try {
      const rows = await call('search',{path:root,query:term});
      if (seq !== looking || !searching || !shown) return;
      const frag = document.createDocumentFragment();
      const pattern=literal(term);
      frag.append(make('div','sd-results',rows.length === 300 ? '显示前 300 处匹配' : rows.length + ' 处匹配'));
      for (const hit of rows) {
        const n = documentRow(hit,hit.snippet,() => openHit(hit,term));
        n.firstChild.append(make('small','sd-line',' · ' + hit.line));
        const i = hit.snippet.search(pattern);
        if (i >= 0) n.lastChild.replaceChildren(hit.snippet.slice(0,i),
          make('mark','',hit.snippet.slice(i,i+term.length)),hit.snippet.slice(i+term.length));
        frag.append(n);
      }
      body.replaceChildren(frag);
      body.scrollTop = 0;
    } catch (error) { if (seq === looking) message(error.message); }
  }
  function score(path, q) {
    if (!q) return 0;
    const file = name(path), fileIndex = file.indexOf(q);
    if (fileIndex === 0) return 0;
    if (fileIndex !== -1) return 1 + fileIndex / file.length;
    if (path.includes(q)) return 2;
    let prev = -1, gap = 0;
    for (const ch of q) {
      const next = path.indexOf(ch,prev+1);
      if (next === -1) return Infinity;
      gap += next-prev-1;
      prev = next;
    }
    return 3+gap;
  }
  async function quickOpen() {
    if (quick?.open) return;
    const box = quick = make('dialog','sd-quick');
    box.setAttribute('aria-label','快速打开');
    const bar = make('div','sd-quick-bar');
    const input = make('input');
    input.placeholder = '搜索文件名或路径';
    input.setAttribute('aria-label',input.placeholder);
    input.autocomplete = 'off';
    const results = make('div','sd-quick-results');
    const caption = make('div','sd-results');
    bar.append(icon('search'),input,button('关闭',()=>box.close(),'close'));
    box.append(bar,caption,results);
    let selected = 0, rows = [], loaded = !root || !!quickIndex;
    function select(i) {
      if (!rows.length) return;
      rows[selected]?.classList.remove('sd-chosen');
      selected = (i+rows.length)%rows.length;
      rows[selected].classList.add('sd-chosen');
      rows[selected].scrollIntoView({block:'nearest'});
    }
    function draw() {
      const q = canonical(input.value.trim());
      const available = new Map();
      for (const path of [...(get().recent || []), ...(quickIndex?.items || []).map(i => i.path)]) {
        const full = canonical(path);
        if (available.has(full)) continue;
        const rank = score(full,q);
        if (isFinite(rank)) available.set(full,{rank,path});
      }
      const sorted = [...available.values()].sort((a,b) => a.rank-b.rank);
      caption.textContent = (q ? '搜索结果' : '最近使用和当前文件夹') + (!loaded ? ' · 正在读取…' : quickIndex?.partial ? ' · 部分文档' : '');
      rows = sorted.slice(0,100).map(({path},i) => {
        const n = documentRow({name:name(path),path},path,() => { box.close(); run('openRecent',path); });
        n.onmousemove = () => { if (selected !== i) select(i); };
        return n;
      });
      results.replaceChildren(...rows);
      if (!rows.length) {
        if (loaded) results.append(make('div','sd-note',q ? '未找到文档' : '尚无最近文档'));
        results.append(button('打开文件…',() => { box.close(); run('open'); }));
      }
      select(0);
    }
    input.oninput = draw;
    input.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown') select(selected+1);
      else if (e.key === 'ArrowUp') select(selected-1);
      else if (e.key === 'Enter') rows[selected]?.click();
      else return;
      e.preventDefault();
    };
    box.onclose = () => box.remove();
    box.onclick = e => {
      if (e.target !== box) return;
      const r = box.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) box.close();
    };
    document.body.append(box);
    box.showModal();
    input.focus();
    draw();
    if (!loaded) {
      const version = indexing;
      const data = await collect(root, () => version !== indexing || !box.open);
      if (!box.open || version !== indexing) return;
      quickIndex = data;
      loaded = true;
      draw();
    }
  }
  window.Side = {init,update,outline,active,search,quick:quickOpen};
})();
