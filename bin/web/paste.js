(() => {
  'use strict';

  // Clipboard markup stays in the template's inert document. Read attributes directly:
  // resolving .href or .src here would incorrectly use the editor's own origin.
  const skip = new Set('SCRIPT STYLE IFRAME OBJECT EMBED BASE LINK META TITLE NOSCRIPT TEMPLATE SVG MATH VIDEO AUDIO SOURCE CANVAS BUTTON SELECT TEXTAREA O:P'.split(' '));
  const blocks = new Set('P DIV SECTION HEADER FOOTER MAIN ARTICLE ASIDE ADDRESS FIGURE FIGCAPTION DT DD DL'.split(' '));
  const marks = {
    B: '**', STRONG: '**', I: '*', EM: '*', S: '~~', STRIKE: '~~', DEL: '~~',
    MARK: '==', SUP: '<sup>', SUB: '<sub>', U: '<u>', KBD: '<kbd>'
  };
  const tick = String.fromCharCode(96);
  const block = s => s.trim() ? '\n\n' + s.trim() + '\n\n' : '';
  const label = s => s.replace(/[[\]]/g, '\\$&').replace(/[\r\n]+/g, ' ');
  const line = s => s.trim().replace(/[ \t]*\n+[ \t]*/g, '<br>');
  const wrap = (value, mark) => value.replace(/^(\s*)([\s\S]+?)(\s*)$/, (_, left, body, right) =>
    !body.trim() ? value : left + mark + body + (mark.startsWith('<') ? '</' + mark.slice(1) : mark) + right);

  function destination(value, image) {
    const raw = (value || '').trim();
    if (!raw || /[\u0000-\u001f\u007f<>\\]/.test(raw)) return '';
    let url = raw.startsWith('//') ? 'https:' + raw : raw;
    if (/^[^/?#]*:/.test(url)) {
      if (/^https?:\/\/[^/\s]/i.test(url)) {
        try { new URL(url); } catch { return ''; }
      } else if (image ? !/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z\d+/]+=*$/i.test(url)
                       : !/^mailto:\S+$/i.test(url)) return '';
    }
    if (/[\s()]/.test(url)) url = '<' + url + '>';
    return url;
  }

  function code(node) {
    if (node.querySelector('br')) {
      node=node.cloneNode(true);
      node.querySelectorAll('br').forEach(br=>br.replaceWith('\n'));
    }
    const value = node.textContent.replace(/\r\n?/g, '\n');
    if (!value) return '';
    const max = (value.match(/`+/g) || []).reduce((m, t) => Math.max(m, t.length), 0);
    if (node.tagName === 'PRE' || value.includes('\n')) {
      const fence = tick.repeat(Math.max(3, max + 1));
      const classes = node.className + ' ' + (node.querySelector('code')?.className || '');
      const lang = classes.match(/\b(?:lang|language)-([\w#+.-]+)/i)?.[1] || '';
      return block(fence + lang + '\n' + value.replace(/\n$/, '') + '\n' + fence);
    }
    const fence = tick.repeat(max + 1);
    const pad = value.startsWith(tick) || value.endsWith(tick) ? ' ' : '';
    return fence + pad + value + pad + fence;
  }

  function list(node, children) {
    let number = node.start ?? 1;
    const items = [];
    for (const li of node.children) {
      if (li.tagName !== 'LI') continue;
      if (li.hasAttribute('value')) number = li.value;
      const prefix = node.tagName === 'OL' ? number++ + '. ' : '- ';
      const value = children(li).trim().replace(/\n[ \t]*\n+/g, '\n');
      items.push(prefix + value.replace(/\n/g, '\n' + ' '.repeat(prefix.length)));
    }
    return block(items.join('\n'));
  }

  function table(node, children) {
    const rows = [], align = [], occupied = [];
    // Bound expanded spans so a malformed clipboard cell cannot allocate a huge grid.
    let cells = 0;
    for (const tr of node.rows) {
      const row = [];
      function emptySpans() {
        while (occupied[row.length] > 0) {
          occupied[row.length]--;
          row.push('');
        }
      }
      for (const cell of tr.cells) {
        emptySpans();
        const col = row.length;
        let n = Math.min(cell.colSpan || 1, 256);
        if (col + n > 2048 || cells + col + n > 250000) throw new RangeError('表格太大');
        const value = line(children(cell)).replace(/(\\*)\|/g, (_,slashes)=>slashes.repeat(2)+'\\|');
        const alignment = cell.style.textAlign || cell.getAttribute('align');
        if (!align[col]) align[col] = alignment === 'center' ? ':---:' : alignment === 'right' ? '---:' : '---';
        for (let i = 0; i < n; i++) {
          occupied[row.length] = Math.min(cell.rowSpan || 1, 10000) - 1;
          row.push(i ? '' : value);
        }
      }
      emptySpans();
      if (row.length) rows.push(row);
      cells += row.length;
    }
    if (!rows.length) return '';
    const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
    if (width * rows.length > 250000) throw new RangeError('表格太大');
    rows.splice(1, 0, Array.from({ length: width }, (_, i) => align[i] || '---'));
    return block(rows.map(r => {
      r.length = width;
      return '| ' + r.join(' | ') + ' |';
    }).join('\n'));
  }

  function convert(html, plain = '') {
    plain = plain.replace(/\r\n?/g, '\n');
    if (!html || html.length > 16 * 1024 * 1024) return plain;
    // WinForms returns the CF_HTML envelope, while WebView's paste event
    // normally provides just HTML. Offsets in the envelope count UTF-8 bytes.
    if (/^\uFEFF?Version:[^\n]*\nStartHTML:/i.test(html)) {
      const fragment=html.match(/<!--\s*StartFragment\s*-->([\s\S]*?)<!--\s*EndFragment\s*-->/i);
      html=fragment ? fragment[1] : html.slice(Math.max(0,html.indexOf('<')));
      if (/^\s*<(?:tr|thead|tbody|tfoot)\b/i.test(html)) html='<table>'+html+'</table>';
      else if (/^\s*<t[dh]\b/i.test(html)) html='<table><tr>'+html+'</tr></table>';
    }
    const template = document.createElement('template');
    template.innerHTML = html;
    let rich = false, skipped = false;
    const root = template.content;
    // Editors often copy highlighted Markdown as a single preformatted snippet.
    const content = [...root.children].filter(el => !['META', 'STYLE', 'LINK'].includes(el.tagName));
    if (plain && content.length === 1 && content[0].tagName === 'PRE' &&
        /^(?:#{1,6}\s|[>*+-]\s|```|!\[|\|.+\||\$\$)/m.test(plain)) return plain;

    function children(node) {
      const parts = [];
      let gap = 0;
      for (const child of node.childNodes) {
        const value = render(child);
        if (!value) continue;
        if (value.startsWith('\n\n')) gap = 2;
        if (gap && value === ' ') continue;
        if (gap && parts.length) parts.push('\n'.repeat(gap));
        parts.push(value.startsWith('\n\n') ? value.slice(2, -2) : value);
        gap = value.endsWith('\n\n') ? 2 : 0;
      }
      return parts.join('');
    }
    function render(node) {
      if (node.nodeType === 3) return node.data.replace(/[\s\u00a0]+/g, ' ').replace(/[<>]/g, '\\$&');
      if (node.nodeType !== 1) return '';
      const tag = node.tagName, style = node.style;
      if (skip.has(tag.toUpperCase()) || node.hidden || style.display === 'none') {
        if (!['META', 'STYLE', 'LINK', 'O:P'].includes(tag)) skipped = true;
        return '';
      }
      if (tag === 'BR') return '\n';
      if (tag === 'INPUT' && node.type === 'checkbox') return node.checked ? '[x] ' : '[ ] ';
      if (tag === 'PRE' || tag === 'CODE' || tag === 'SAMP') { rich = true; return code(node); }
      if (tag === 'HR') { rich = true; return block('---'); }
      if (tag === 'TABLE') { rich = true; return table(node, children); }
      if (tag === 'UL' || tag === 'OL') { rich = true; return list(node, children); }
      if (tag === 'IMG') {
        rich = true;
        const url = destination(node.getAttribute('src'), true);
        const alt = label(node.getAttribute('alt') || '');
        return url ? '![' + alt + '](' + url + ')' : alt;
      }
      let value = children(node);
      if (tag === 'A') {
        const url = destination(node.getAttribute('href'), false);
        if (!url) {
          if (node.hasAttribute('href')) skipped = true;
          return value;
        }
        rich = true;
        if (node.querySelector('img') && !node.textContent.trim()) return value;
        return '[' + label(value.trim() || url) + '](' + url + ')';
      }
      if (tag === 'BLOCKQUOTE') {
        rich = true;
        return block(value.trim().replace(/^/gm, '> '));
      }
      const heading = tag.match(/^H([1-6])$/)?.[1] || node.className?.match?.(/\bMsoHeading([1-6])\b/i)?.[1];
      if (heading) {
        rich = true;
        return block('#'.repeat(Number(heading)) + ' ' + line(value));
      }
      if (tag === 'P' && (/MsoListParagraph/i.test(node.className) || /\bmso-list\s*:/i.test(node.getAttribute('style')))) {
        rich = true;
        return block(value.trim().replace(/^([•·▪◦●○]|[oü])\s*/, '- ').replace(/^(\d+)[、.)]\s*/, '$1. '));
      }
      if (marks[tag] && !(tag === 'B' && /^(normal|400)$/.test(style.fontWeight))) {
        rich = true;
        value = wrap(value, marks[tag]);
      }
      if (tag === 'SPAN' || tag === 'FONT' || tag === 'P') {
        const deco = style.textDecorationLine || style.textDecoration;
        const before = value;
        if (style.fontWeight === 'bold' || +style.fontWeight >= 600) value = wrap(value, '**');
        if (style.fontStyle === 'italic') value = wrap(value, '*');
        if (deco.includes('line-through')) value = wrap(value, '~~');
        if (deco.includes('underline')) value = wrap(value, '<u>');
        if (value !== before) rich = true;
      }
      return blocks.has(tag) ? block(value) : value;
    }

    try {
      const md = children(root).trim();
      return !rich && !skipped && plain ? plain : md;
    } catch (error) {
      if (error instanceof RangeError) return plain;
      throw error;
    }
  }

  window.Paste = { convert };
})();
