(function (root) {
  'use strict';

  // Positions throughout this module use UTF-16 offsets in a document with LF endings.
  const wrappers = {
    bold: ['**', '**'], italic: ['*', '*'], strike: ['~~', '~~'], underline: ['<u>', '</u>'],
    code: ['`', '`'], highlight: ['==', '=='], sub: ['~', '~'], sup: ['^', '^'],
    math: ['$', '$'], comment: ['<!-- ', ' -->']
  };
  const tableCommands = new Set(['rowAbove', 'rowBelow', 'deleteRow', 'colLeft', 'colRight',
    'deleteCol', 'alignLeft', 'alignCenter', 'alignRight']);
  const listPrefix = /^(\s*)([-+*]|\d+[.)])([ \t]+)(?:\[([ xX])\]([ \t]+|$))?/;
  const heading = /^([ \t]{0,3})(#{1,6})(?:[ \t]+|$)/;
  const lineStart = (s, p) => p ? s.lastIndexOf('\n', p - 1) + 1 : 0;
  function lineEnd(s, p) {
    const end = s.indexOf('\n', p);
    return end < 0 ? s.length : end;
  }
  function replace(text, start, end, value, a = value.length, b = a) {
    return { text: text.slice(0, start) + value + text.slice(end), from: start + a, to: start + b };
  }
  function insertBlock(text, from, to, value, a = value.length, b = a) {
    const before = text.slice(0, from), after = text.slice(to);
    const left = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const right = !after || after.startsWith('\n\n') || value.endsWith('\n\n') ? '' :
      after.startsWith('\n') ? '\n' : '\n\n';
    return replace(text, from, to, left + value + right, left.length + a, left.length + b);
  }

  function inline(id, text, from, to) {
    let [left, right] = wrappers[id];
    const selected = text.slice(from, to);
    // Keep single marks distinct from adjacent doubled marks (e.g. italic vs bold).
    const valid = (a, b) => left.length > 1 ||
      (text[a - 1] !== left && text[b] !== right) ||
      (text.slice(a - 2, a) === left.repeat(2) && text.slice(b, b + 2) === right.repeat(2));
    const a = from - left.length, b = to + right.length;
    if (a >= 0 && text.slice(a, from) === left && text.slice(to, b) === right && valid(a, b))
      return replace(text, a, b, selected, 0, selected.length);
    if (selected.length >= left.length + right.length && selected.startsWith(left) &&
        selected.endsWith(right) && (left.length > 1 || !selected.startsWith(left + left))) {
      const inner = selected.slice(left.length, -right.length);
      return replace(text, from, to, inner, 0, inner.length);
    }
    if (from === to) {
      const start = text.slice(lineStart(text, from), from).lastIndexOf(left);
      const end = text.indexOf(right, from);
      const open = lineStart(text, from) + start;
      if (start >= 0 && end >= 0 && end <= lineEnd(text, from) &&
          valid(open, end + right.length) && !text.slice(open + left.length, end).includes(left) &&
          !text.slice(open + left.length, end).includes(right)) {
        const prefix = text.slice(lineStart(text, from), open);
        if (left !== right || prefix.split(left).length % 2 === 1)
          return replace(text, open, end + right.length, text.slice(open + left.length, end), from - open - left.length);
      }
    }
    if (id === 'code' && selected.includes('`')) {
      const size = Math.max(...selected.match(/`+/g).map(s => s.length)) + 1;
      const pad = selected.startsWith('`') || selected.endsWith('`') ? ' ' : '';
      left = '`'.repeat(size) + pad;
      right = pad + '`'.repeat(size);
    }
    return replace(text, from, to, left + selected + right, left.length, left.length + selected.length);
  }

  function clearFormat(value) {
    return value.replace(/^ {0,3}(?:#{1,6}\s+|>\s?|(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/gm, '')
      .replace(/!?\[([^\]\n]*)\]\((?:<[^>]*>|[^)\n]*)\)/g, '$1')
      .replace(/<\/?(?:u|em|s|strong|mark|del|sub|sup)>/gi, '')
      .replace(/<!--\s*([\s\S]*?)\s*-->/g, '$1')
      .replace(/(\*{1,3}|~~?|==|\^|`+|\$)(\S(?:[^\n]*?\S)?)\1/g, '$2')
      .replace(/(?<![\p{L}\d_])(_{1,2})([^_\n]+)\1(?![\p{L}\d_])/gu, '$2');
  }

  function wordAt(text, pos) {
    const start = lineStart(text, pos), line = text.slice(start, lineEnd(text, pos));
    if (!line) return null;
    const offset = Math.min(line.length - 1, pos - start);
    if (typeof Intl.Segmenter === 'function') {
      const parts = new Intl.Segmenter('zh', { granularity: 'word' }).segment(line);
      const part = parts.containing(offset);
      if (part) return { text, from: start + part.index, to: start + part.index + part.segment.length };
    }
    for (const m of line.matchAll(/[\p{L}\p{N}_]+|[^\p{L}\p{N}_]/gu))
      if (m.index + m[0].length > offset) return { text, from: start + m.index, to: start + m.index + m[0].length };
    return null;
  }

  // Ctrl+E expands from an inline span to its enclosing markup, then to the line.
  function selectScope(text, from, to, start, end) {
    const line = text.slice(start, end);
    const ranges = [];
    const add = (a, b) => {
      if (a <= from && b >= to && (a !== from || b !== to)) ranges.push({ text, from: a, to: b });
    };
    for (const [left, right] of [...Object.values(wrappers), ['__', '__'], ['_', '_']]) {
      for (let i = 0; i < line.length;) {
        const first = line.indexOf(left, i);
        if (first < 0) break;
        const last = line.indexOf(right, first + left.length);
        if (last < 0) break;
        i = last + right.length;
        if (last === first + left.length || line[first - 1] === '\\') continue;
        add(start + first + left.length, start + last);
        add(start + first, start + i);
      }
    }
    for (const m of line.matchAll(/!?\[([^\]\n]*)\]\((?:<[^>]*>|[^)\n]*)\)/g)) {
      const a = start + m.index, label = a + m[0].indexOf('[') + 1;
      add(label, label + m[1].length);
      add(a, a + m[0].length);
    }
    const prefix = line.match(heading) || line.match(listPrefix) || line.match(/^(?:>\s*)+/);
    if (prefix) add(start + prefix[0].length, end);
    add(start, end);
    return ranges.sort((a, b) => (a.to - a.from) - (b.to - b.from))[0] || { text, from: start, to: end };
  }

  function tablePipes(line) {
    const pipes = [];
    if (!line.includes('|')) return pipes;
    // Pair equal backtick runs before skipping escapes. Inside a code span even a
    // backslash immediately before the closing delimiter is just code.
    const tokens = [...line.matchAll(/`+|\|/g)];
    const next = new Map();
    for (let i = tokens.length - 1; i >= 0; i--) {
      const token = tokens[i][0];
      if (token[0] !== '`') continue;
      tokens[i].close = next.get(token.length);
      next.set(token.length, i);
    }
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      let start = token.index;
      while (start && line[start-1] === '\\') start--;
      if ((token.index - start) % 2) continue;
      if (token.close != null) i = token.close;
      else if (token[0] === '|') pipes.push(token.index);
    }
    return pipes;
  }

  // Escape only newly inserted separators. Existing Markdown and code stay byte-for-byte intact.
  function escapeCell(value, before = '', after = '') {
    value = value.replace(/\r\n?|\n/g, '<br>');
    if (!value.includes('|')) return value;
    let out = '', start = 0;
    for (const pipe of tablePipes(before + value + after)) {
      const i = pipe - before.length;
      if (i < 0 || i >= value.length) continue;
      out += value.slice(start, i) + '\\|';
      start = i + 1;
    }
    return out + value.slice(start);
  }
  // Return cell ranges in the original line so navigation does not reformat its contents.
  function cellsOf(line) {
    const pipes = tablePipes(line);
    if (!pipes.length) return null;
    if (line.slice(0, pipes[0]).trim()) pipes.unshift(-1);
    if (line.slice(pipes[pipes.length - 1] + 1).trim()) pipes.push(line.length);
    if (pipes.length < 2) return null;
    return pipes.slice(1).map((end, i) => {
      const begin = pipes[i] + 1, raw = line.slice(begin, end);
      const value = raw.trim();
      const from = begin + (value ? raw.indexOf(value) : Math.floor(raw.length / 2));
      return { value, from, to: from + value.length, end };
    });
  }
  const separator = cells => cells && cells.every(c => /^:?-+:?$/.test(c.value));
  function readTable(text, pos) {
    const here = lineStart(text, pos);
    let start = here;
    if (!text.slice(here, lineEnd(text, here)).includes('|') || fenceAt(text, here)) return null;
    while (start) {
      const prev = lineStart(text, start - 1);
      if (!cellsOf(text.slice(prev, start - 1))) break;
      start = prev;
    }
    const lines = [];
    for (let p = start; p <= text.length;) {
      const end = lineEnd(text, p), cells = cellsOf(text.slice(p, end));
      if (!cells) break;
      lines.push({ start: p, end, cells });
      p = end + 1;
    }
    const index = lines.findIndex(l => l.start === here);
    if (index < 0) return null;
    // Only the first valid header counts. A body row of dashes is still data.
    const sep = lines.findIndex((line, i) => i > 0 && i <= index + 1 &&
      separator(line.cells) && lines[i - 1].cells.length === line.cells.length);
    if (sep < 1) return null;
    const data = lines.slice(sep - 1);
    const ri = index - sep + 1, cells = data[ri].cells;
    const col = cells.findIndex(c => pos - here <= c.end);
    const cols = data.reduce((n, line) => Math.max(n, line.cells.length), 0);
    return { row: ri < 2 ? 0 : ri - 1, col: col < 0 ? cells.length - 1 : col, rows: data.length - 1,
      cols, from: data[0].start, to: data[data.length - 1].end, data };
  }
  function tableAt(text, pos) {
    const table = readTable(text, pos);
    if (!table) return null;
    const { row, col, rows, cols, from, to } = table;
    return { row, col, rows, cols, from, to };
  }
  function renderTable(text, from, to, matrix, align, row, col) {
    const lines = matrix.map(r => '| ' + r.join(' | ') + ' |');
    lines.splice(1, 0, '| ' + align.join(' | ') + ' |');
    const ri = row > 0 ? row + 1 : 0;
    const offset = lines.slice(0, ri).reduce((n, l) => n + l.length + 1, 0);
    const cell = cellsOf(lines[ri])[col];
    return insertBlock(text, from, to, lines.join('\n'), offset + cell.from, offset + cell.to);
  }
  function createTable(text, from, to, arg, header) {
    const count = (raw, fallback, min, max) => Math.max(min, Math.min(max, Math.trunc(Number(raw) || fallback)));
    const source = !header && from !== to ? text.slice(from, to).split('\n').map(s => s.split('\t')) : [];
    const rows = Math.max(source.length, count(arg.rows, 3, 2, 1000));
    const cols = header ? header.length : source.reduce((max, r) => Math.max(max, r.length), count(arg.cols, 3, 1, 100));
    // Never truncate overflow cells or allocate an unbounded grid for accidental large selections.
    if (rows * cols > 100000) return null;
    const matrix = Array.from({ length: rows }, () => Array(cols).fill(''));
    if (header) matrix[0] = header.map(c => c.value);
    else source.forEach((row, i) => {
      row.forEach((value, j) => { matrix[i][j] = escapeCell(value); });
    });
    return renderTable(text, from, to, matrix, Array(cols).fill('---'), header ? 1 : 0, 0);
  }
  function editTable(id, text, t) {
    let { row, col, cols, rows, from, to, data } = t;
    if (id === 'tab' || id === 'shiftTab' || id === 'enter') {
      if (id === 'enter') row++;
      if (id === 'tab' && ++col >= cols) { col = 0; row++; }
      if (id === 'shiftTab' && --col < 0) { col = cols - 1; row--; }
      if (row < 0) {
        const first = from + data[0].cells[0].from;
        return { text, from: first, to: first };
      }
      if (row < rows) {
        const line = data[row > 0 ? row + 1 : 0], cell = line.cells[col];
        if (cell) return { text, from: line.start + cell.from, to: line.start + cell.to };
      }
    }
    const matrix = data.map((l, index) =>
      Array.from({ length: cols }, (_, i) => l.cells[i]?.value ?? (index === 1 ? '---' : '')));
    const align = matrix.splice(1, 1)[0];
    if (row >= rows) matrix.push(Array(cols).fill(''));
    if (id === 'rowAbove' || id === 'rowBelow') {
      if (id === 'rowBelow') row++;
      matrix.splice(row, 0, Array(cols).fill(''));
    } else if (id === 'deleteRow') {
      if (rows === 1) return replace(text, from, to, '');
      matrix.splice(row, 1);
      row = Math.min(row, rows - 2);
    } else if (id === 'colLeft' || id === 'colRight') {
      if (id === 'colRight') col++;
      matrix.forEach(r => r.splice(col, 0, ''));
      align.splice(col, 0, '---');
    } else if (id === 'deleteCol') {
      if (cols === 1) return replace(text, from, to, '');
      matrix.forEach(r => r.splice(col, 1));
      align.splice(col, 1);
      col = Math.min(col, cols - 2);
    } else if (id.startsWith('align')) {
      align[col] = { alignLeft: ':---', alignCenter: ':---:', alignRight: '---:' }[id];
    }
    return renderTable(text, from, to, matrix, align, row, col);
  }

  function fenceAt(text, start) {
    let fence = null;
    for (const m of text.slice(0, start).matchAll(/^ {0,3}(`{3,}|~{3,}|\$\$)([^\n]*)/gm)) {
      if (fence) {
        if (m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null;
      } else if (m[1] !== '$$' || !m[2].trim()) fence = m[1];
    }
    return fence;
  }
  function enter(text, from, to) {
    const start = lineStart(text, from), end = lineEnd(text, to);
    const before = text.slice(start, from), after = text.slice(to, end);
    const fence = fenceAt(text, start);
    if (fence) {
      const token = before.trim();
      const closing = !after.trim() && token.length >= fence.length &&
        token.split('').every(c => c === fence[0]);
      return replace(text, from, to, closing ? '\n\n' : '\n' + before.match(/^[ \t]*/)[0]);
    }
    const open = before.match(/^( {0,3})(?:(`{3,}|~{3,})[\w+#. -]*|(\$\$))\s*$/);
    if (open && !after.trim()) {
      const close = open[2] || open[3];
      const existing = text.slice(end).split('\n').some(l => l.trim() === close);
      const value = '\n' + open[1] + (existing ? '' : '\n' + open[1] + close);
      return replace(text, from, to, value, 1 + open[1].length);
    }
    const table = readTable(text, from);
    if (table && to <= end && lineStart(text, to) === start) return editTable('enter', text, table);
    if (from === to && from === end && /^\s*\|.*\|\s*$/.test(before)) {
      const header = cellsOf(before);
      if (header && !separator(header)) return createTable(text, start, end, { rows: 2 }, header);
    }
    const quote = before.match(/^(?:[ \t]*>[ \t]?)+/)?.[0] || '';
    const content = before.slice(quote.length);
    const item = content.match(listPrefix);
    if (item) {
      if (!content.slice(item[0].length).trim() && !after.trim()) {
        // One Enter on an empty list item leaves that list, retaining the quote level.
        if (item[1].length >= 2 || item[1] === '\t')
          return replace(text, start + quote.length, end, content.replace(/^(?:\t| {1,2})/, ''));
        const gap = !quote && start > 1 && text[start - 2] !== '\n' ? '\n' : '';
        return replace(text, start + quote.length, end, gap);
      }
      const bullet = item[2].replace(/^\d+/, n => String(Number(n) + 1).padStart(n.length, '0'));
      return replace(text, from, to, '\n' + quote + item[1] + bullet + item[3] +
        (item[4] === undefined ? '' : '[ ] '));
    }
    if (quote) {
      if (!content.trim() && !after.trim()) return replace(text, start, end, quote.replace(/[ \t]*>[ \t]?$/, ''));
      return replace(text, from, to, '\n' + quote);
    }
    return replace(text, from, to, '\n\n');
  }

  function lineFormat(id, text, from, to, start, end) {
    const lines = text.slice(start, end).split('\n');
    const all = re => lines.every(l => !l.trim() || re.test(l)) && lines.some(l => l.trim());
    const remove = (id === 'blockquote' && all(/^\s*>/)) ||
      (id === 'ol' && all(/^\s*\d+[.)]\s+(?!\[[ xX]\])/)) ||
      (id === 'ul' && all(/^\s*[-+*]\s+(?!\[[ xX]\])/)) ||
      (id === 'task' && all(/^\s*(?:[-+*]|\d+[.)])\s+\[[ xX]\]/));
    const isHeading = /^h[1-6]$/.test(id);
    let number = 0;
    const changed = lines.map(line => {
      if (id === 'indent' || id === 'tab') return '  ' + line;
      if (id === 'outdent' || id === 'shiftTab') return line.replace(/^(?:\t| {1,2})/, '');
      if (lines.length > 1 && !line.trim()) return line;
      if (isHeading || ['p', 'promote', 'demote'].includes(id)) {
        const old = line.match(heading);
        const current = old ? old[2].length : 0;
        let level = isHeading ? Number(id[1]) : 0;
        if (id === 'promote') level = current ? Math.max(1, current - 1) : 6;
        if (id === 'demote') level = current && current < 6 ? current + 1 : 0;
        const body = old ? line.slice(old[0].length) : line;
        return (old ? old[1] : '') + (level ? '#'.repeat(level) + ' ' : '') + body;
      }
      if (id === 'blockquote') return remove ? line.replace(/^(\s*)>[ \t]?/, '$1') : '> ' + line;
      if (id === 'toggleTask')
        return line.replace(/^(\s*(?:[-+*]|\d+[.)])\s+\[)([ xX])\]/, (_, p, x) => p + (x === ' ' ? 'x' : ' ') + ']');
      const item = line.match(listPrefix);
      const indent = item ? item[1] : line.match(/^\s*/)[0];
      const body = line.slice(item ? item[0].length : indent.length);
      const prefix = id === 'ol' ? ++number + '. ' : id === 'task' ? '- [ ] ' : '- ';
      return indent + (remove ? '' : prefix) + body;
    });
    // Prefix edits keep the caret on the same character, including the first character of a line.
    function map(pos) {
      let out = start;
      for (let i = 0, offset = pos - start; i < lines.length; i++) {
        if (offset <= lines[i].length) return out + Math.max(0, offset + changed[i].length - lines[i].length);
        out += changed[i].length + 1;
        offset -= lines[i].length + 1;
      }
      return out;
    }
    if (id === 'toggleTask' && lines.join('\n') === changed.join('\n')) return null;
    return replace(text, start, end, changed.join('\n'), map(from) - start, map(to) - start);
  }

  function apply(id, text, from, to = from, arg = {}) {
    if (typeof text !== 'string' || !Number.isInteger(from) || !Number.isInteger(to)) return null;
    if (from > to) [from, to] = [to, from];
    if (from < 0 || to > text.length) return null;
    arg = arg || {};
    const start = lineStart(text, from);
    const end = lineEnd(text, to > from && text[to - 1] === '\n' ? to - 1 : to);
    const selected = text.slice(from, to), block = text.slice(start, end);
    if (Object.hasOwn(wrappers, id)) return inline(id, text, from, to);
    if (tableCommands.has(id) || id === 'tab' || id === 'shiftTab') {
      const table = readTable(text, from);
      if (table && to <= table.to) return editTable(id, text, table);
      if (tableCommands.has(id)) return null;
      if (id === 'tab' && from === to && !listPrefix.test(block)) return replace(text, from, to, '  ');
    }
    if (/^(?:h[1-6]|p|promote|demote|blockquote|ol|ul|task|toggleTask|indent|outdent|tab|shiftTab)$/.test(id))
      return lineFormat(id, text, from, to, start, end);
    switch (id) {
      case 'enter': return enter(text, from, to);
      case 'softEnter': return replace(text, from, to, '\n');
      case 'above': return replace(text, start, start, '\n\n', 0);
      case 'below': return replace(text, end, end, '\n\n');
      case 'table': return createTable(text, from, to, arg);
      case 'codeblock':
      case 'mathblock': {
        const value = selected || block;
        const delimiter = id === 'mathblock' ? '$$' : '`'.repeat(Math.max(3, ...Array.from(value.matchAll(/`+/g), m => m[0].length + 1)));
        const language = id === 'codeblock' ? String(arg.language || '').replace(/[^\w+#.-]/g, '') : '';
        const prefix = delimiter + language + '\n';
        return insertBlock(text, selected ? from : start, selected ? to : end, prefix + value + '\n' + delimiter,
          prefix.length + (selected ? 0 : from - start), prefix.length + (selected ? value.length : from - start));
      }
      case 'hr': return insertBlock(text, from, to, '---\n\n');
      case 'toc': return insertBlock(text, from, to, '[TOC]');
      case 'yaml': {
        const existing = text.match(/^---[ \t]*\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\n|$)/m);
        if (existing && existing.index === 0) return { text, from: text.indexOf('\n') + 1, to: text.indexOf('\n') + 1 };
        return replace(text, 0, 0, '---\n\n---\n\n', 4);
      }
      case 'footnote':
      case 'reference': {
        const note = id === 'footnote';
        let n = 1;
        const tag = () => '[' + (note ? '^' : '') + n + ']';
        while (text.includes(tag())) n++;
        const label = tag(), marker = note ? selected + label : '[' + selected + ']' + label;
        const value = text.slice(0, from) + marker + text.slice(to);
        const result = value + (value.endsWith('\n\n') ? '' : value.endsWith('\n') ? '\n' : '\n\n') + label + ': ';
        return { text: result, from: result.length, to: result.length };
      }
      case 'image':
      case 'link': {
        const image = id === 'image';
        const url = String(arg.url || '').trim().replace(/[\r\n]/g, '');
        const title = String(arg.title || selected || (image ? url.split(/[\\/]/).pop() : url)).replace(/[\[\]]/g, '\\$&');
        const href = /[\s()]/.test(url) && !/^<.*>$/.test(url) ? '<' + url.replace(/>/g, '%3E') + '>' : url;
        const value = (image ? '!' : '') + '[' + title + '](' + href + ')';
        return replace(text, from, to, value, value.length - (url ? 0 : 1));
      }
      case 'clear': {
        if (selected) {
          for (const [left, right] of Object.values(wrappers)) {
            if (from >= left.length && text.slice(from - left.length, from) === left && text.slice(to, to + right.length) === right) {
              from -= left.length;
              to += right.length;
              break;
            }
          }
          const value = clearFormat(text.slice(from, to));
          return replace(text, from, to, value, 0, value.length);
        }
        const plain = clearFormat(block);
        return replace(text, start, end, plain, Math.min(from - start, plain.length));
      }
      case 'selectLine': return { text, from: start, to: end };
      case 'selectWord': return wordAt(text, from);
      case 'selectScope': return selectScope(text, from, to, start, end);
      case 'deleteWord': {
        const range = selected ? { from, to } : wordAt(text, from);
        return range ? replace(text, range.from, range.to, '') : null;
      }
      case 'upper':
      case 'lower': {
        const range = selected ? { from, to } : wordAt(text, from);
        if (!range) return null;
        const word = text.slice(range.from, range.to);
        const value = id === 'upper' ? word.toUpperCase() : word.toLowerCase();
        return replace(text, range.from, range.to, value, 0, value.length);
      }
      case 'moveUp': {
        if (!start) return null;
        const prev = lineStart(text, start - 1);
        return replace(text, prev, end, block + '\n' + text.slice(prev, start - 1), from - start, Math.min(to, end) - start);
      }
      case 'moveDown': {
        if (end === text.length) return null;
        const next = lineEnd(text, end + 1);
        return replace(text, start, next, text.slice(end + 1, next) + '\n' + block,
          next - end + from - start, next - end + Math.min(to, end) - start);
      }
      case 'duplicate': return replace(text, end, end, '\n' + block, 1 + from - start, 1 + Math.min(to, end) - start);
      case 'deleteLine': return end < text.length ? replace(text, start, end + 1, '') : replace(text, Math.max(0, start - 1), end, '');
      default: return null;
    }
  }

  const api = { apply, tableAt, cellsOf, escapeCell };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Commands = api;
})(typeof window !== 'undefined' ? window : null);
