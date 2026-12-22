// Export from the same Markdown snapshot regardless of source mode, focus or selection.
(() => {
  'use strict';
  let busy = false;
  const output = () => document.getElementById('output');
  const remoteUrl = /^https?:\/\//i;
  const inlineImage = /^data:image\/(?:png|jpeg|gif|webp);base64,/i;

  // A template keeps resources inert while copying or embedding local files.
  function render(text, ctx) {
    const tpl = document.createElement('template');
    tpl.innerHTML = Markdown.render(text, { ...ctx, pos: -1 }).blocks.join('');
    const content = tpl.content;
    content.querySelectorAll('.syntax').forEach(n => n.remove());
    content.querySelectorAll('input[type=checkbox]').forEach(n => n.disabled = true);
    content.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
    // The editor handles local document links itself. Preserve portable,
    // relative file references when the HTML leaves the editor.
    for (const link of content.querySelectorAll('a[data-url][href="#"]')) {
      const url=link.dataset.url.trim();
      if (!/^[\\/]|[:\u0000-\u001f\u007f]/.test(url) && /\.(?:md|markdown|mdown|mkdn?|qmd|rmd|txt)(?:#.*)?$/i.test(url))
        link.setAttribute('href',url.replaceAll('\\','/'));
    }
    for (const img of content.querySelectorAll('img')) {
      img.removeAttribute('title');
      if (!img.hasAttribute('src')) missing(img, '未加载远程图片');
    }
    return content;
  }

  function missing(img, reason = '图片不可用') {
    const label = document.createElement('span');
    label.textContent = '［' + reason + (img.alt ? ' · ' + img.alt : '') + '］';
    label.className = 'definition';
    img.replaceWith(label);
  }

  // Standalone HTML cannot depend on the editor's KaTeX font files. Keep the
  // semantic tree only, with the source as an accessible name rather than a
  // second visible representation.
  function portableMath(content) {
    for (const katex of content.querySelectorAll('.katex')) {
      const math = katex.querySelector('math');
      if (!math) continue;
      const display = katex.closest('.katex-display');
      const source = math.querySelector('annotation[encoding="application/x-tex"]');
      if (source) {
        math.setAttribute('aria-label',source.textContent);
        source.remove();
      }
      math.setAttribute('display',display ? 'block' : 'inline');
      math.setAttribute('class','ink-math');
      (display || katex).replaceWith(math);
    }
  }

  function plain(content) {
    portableMath(content);
    for (const chart of content.querySelectorAll('[data-mermaid]')) chart.replaceWith(chart.dataset.mermaid);
    for (const n of content.querySelectorAll('img, math, svg, input, hr, br')) {
      if (n.localName === 'img') n.replaceWith(n.alt || '［图片］');
      else if (n.localName === 'math') n.replaceWith(n.getAttribute('aria-label') || n.textContent);
      else if (n.localName === 'svg') n.replaceWith([...n.querySelectorAll('text')].map(t => t.textContent).join(' '));
      else if (n.localName === 'input') n.replaceWith(n.checked ? '☒' : '☐');
      else if (n.localName === 'hr') n.replaceWith('———');
      // Empty cells have a direct BR for caret placement. Markdown line
      // breaks are inside their own inline wrapper and must remain visible.
      else n.replaceWith(n.parentElement.matches('.gap,.empty,td,th') ? '' : '\n');
    }
    content.querySelectorAll('.bullet').forEach(n => n.append(' '));
    return [...content.children].map(n => {
      if (n.matches('.gridwrap')) return [...n.querySelectorAll('tr')].map(tr =>
        [...tr.cells].map(cell => cell.textContent).join('\t')).join('\n');
      if (n.matches('.toc')) return [...n.children].map(link => link.textContent).join('\n');
      return n.textContent;
    }).join('\n');
  }

  function cleanedHTML(content, bare) {
    const box = document.createElement('div');
    box.append(content);
    for (const n of box.querySelectorAll('*')) {
      // Diagram geometry and colors use internal SVG selectors, even when the
      // surrounding article is exported without its theme.
      if (n.closest('svg')) continue;
      for (const key of n.getAttributeNames()) {
        if (key.startsWith('data-') && key !== 'data-lang') n.removeAttribute(key);
      }
      if (bare) {
        if (n.matches('td,th') && n.style.textAlign) n.setAttribute('align',n.style.textAlign);
        if (n.matches('.bullet')) n.append(' ');
        if (n.matches('.toc a')) n.after(document.createElement('br'));
        n.removeAttribute('class');
        n.removeAttribute('style');
      }
    }
    box.querySelectorAll('span:not([class]):not([style])').forEach(n => {
      if (!n.closest('svg')) n.replaceWith(...n.childNodes);
    });
    return box.innerHTML;
  }

  function copy(text, ctx, kind) {
    const content = render(text, ctx);
    if (kind === 'copyPlain') return plain(content);
    portableMath(content);
    // Clipboard conversion is synchronous. Keep the local renderer's SVG, or
    // use a preformatted source block when Mermaid has not produced one yet.
    for (const chart of content.querySelectorAll('[data-mermaid]')) {
      if (chart.querySelector('svg')) continue;
      const pre = document.createElement('pre');
      pre.textContent = chart.dataset.mermaid;
      chart.replaceWith(pre);
    }
    for (const img of content.querySelectorAll('img')) {
      const url = img.dataset.url || '';
      if (remoteUrl.test(url) || inlineImage.test(url)) continue;
      // The editor's temporary media URL is meaningless in another application.
      if (/^[a-z]:[\\/]/i.test(url)) img.setAttribute('src','file:///' + url.replaceAll('\\','/'));
      else if (/^file:\/\/\//i.test(url) || !/^(?:[a-z]+:|[\\/]{2})/i.test(url)) img.setAttribute('src',url);
      else missing(img);
    }
    return cleanedHTML(content, true);
  }

  async function embed(content, call) {
    const cache = new Map();
    for (const img of content.querySelectorAll('img')) {
      const url = img.dataset.url || '';
      if (remoteUrl.test(url) || inlineImage.test(url)) continue;
      if (!cache.has(url)) {
        let data;
        try { data = await call('image',{url}); } catch { data = null; }
        cache.set(url,data);
      }
      const data = cache.get(url);
      if (data) img.setAttribute('src',data);
      else missing(img);
    }
  }

  function themeCSS() {
    const styles = [];
    for (const sheet of document.styleSheets) {
      if (!sheet.href || !/\/(?:editor|enrich|highlight(?:\.min)?)\.css$/.test(sheet.href)) continue;
      for (const rule of sheet.cssRules) {
        const selector = rule.selectorText || '';
        if (!sheet.href.endsWith('/editor.css') || selector === '*' || selector.startsWith(':root') ||
          selector.includes('.paper') || selector === 'input[type="checkbox"]') styles.push(rule.cssText);
      }
    }
    const computed = getComputedStyle(document.documentElement);
    const vars = ['--width','--size','--leading'].map(k => k + ':' + computed.getPropertyValue(k));
    styles.push(':root{' + vars.join(';') + '}body{margin:0}.paper{padding-bottom:45px}.paper img{cursor:default}',
      '@media print{body{print-color-adjust:exact}.paper{max-width:100%;padding:0}' +
      '.paper img,.paper tr,.paper .equation{break-inside:avoid}.paper pre.codebox{white-space:pre-wrap;overflow:visible}}');
    return styles.join('\n').replace(/<\/style/gi,'<\\/style');
  }

  async function html(content, ctx, bare, call) {
    portableMath(content);
    await Enrich.hydrate?.(content);
    await embed(content, call);
    const title = content.querySelector('h1')?.textContent || ctx.path?.split(/[\\/]/).pop() || '未命名';
    const theme = document.documentElement.dataset.theme || 'Github';
    const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; img-src data:" +
      (ctx.remote ? " https:" : "") + (bare && !content.querySelector('svg') ? "" : "; style-src 'unsafe-inline'");
    return '<!doctype html>\n<html lang="zh-CN"' + (bare ? '' : ' data-theme="' + Markdown.esc(theme) + '"') +
      '>\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta http-equiv="Content-Security-Policy" content="' + policy + '"><meta name="referrer" content="no-referrer">' +
      '<title>' + Markdown.esc(title) + '</title>' + (bare ? '' : '\n<style>' + themeCSS() + '</style>') +
      '</head>\n<body><article' + (bare ? '' : ' class="paper"') + '>' +
      cleanedHTML(content,bare) + '</article></body></html>\n';
  }

  async function decoded(img) {
    let timer;
    try {
      const limit = new Promise((_,reject) => { timer = setTimeout(reject,12000); });
      await Promise.race([img.decode(),limit]);
      if (!img.naturalWidth) missing(img);
    } catch { missing(img); }
    finally { clearTimeout(timer); }
  }

  async function snapshot(kind, content, call) {
    const page = output();
    const png = kind === 'png';
    const focused = document.activeElement;
    const scroll = png ? [...document.querySelectorAll('#scroll,#source,.sd-body')].map(n =>
      [n,n.scrollLeft,n.scrollTop]) : [];
    await Enrich.hydrate?.(content);
    page.replaceChildren(content);
    try {
      // Let the browser resolve layout-dependent font faces before printing,
      // including when source mode has never displayed the document.
      page.style.cssText = 'position:fixed;top:0;left:-100000px;visibility:hidden;pointer-events:none';
      page.hidden = false;
      page.getBoundingClientRect();
      await Promise.all([...page.querySelectorAll('img')].map(decoded));
      await document.fonts.ready;
      if (png) {
        // Use document width, even in a narrow window, and capture beyond the viewport.
        page.style.cssText = 'position:absolute;left:0;top:0;margin:0;max-width:none;' +
          'width:calc(var(--width) + 80px);padding:40px;background:var(--bg)';
        for (const n of page.querySelectorAll('pre.codebox')) {
          n.style.whiteSpace = 'pre-wrap';
          n.style.overflow = 'visible';
        }
        document.body.classList.add('exporting');
        page.getBoundingClientRect();
        await document.fonts.ready;
      } else {
        page.hidden = true;
        page.removeAttribute('style');
      }
      if (kind === 'print') return await call('print');
      // Querying layout here also flushes the new screenshot styles before capture.
      const width = png ? Math.ceil(page.getBoundingClientRect().width) : 0;
      const height = png ? Math.ceil(page.getBoundingClientRect().height) : 0;
      return await call('export',{kind,data:'',width,height});
    } finally {
      page.hidden = true;
      page.removeAttribute('style');
      if (png) {
        document.body.classList.remove('exporting');
        focused?.focus({preventScroll:true});
        for (const [node,x,y] of scroll) node.scrollTo(x,y);
      }
      // ShowPrintUI returns before the system preview has finished rendering.
      if (kind !== 'print') page.replaceChildren();
    }
  }

  async function run(kind, ctx, call) {
    if (busy) throw new Error('已有导出任务正在进行。');
    busy = true;
    try {
      const {text} = ctx;
      let data;
      if (['docx','epub','rtf'].includes(kind)) data = text;
      else {
        const content = render(text, ctx);
        if (['png','pdf','print'].includes(kind)) return await snapshot(kind,content,call);
        if (kind === 'txt') data = plain(content);
        else if (kind === 'html' || kind === 'plainHtml') data = await html(content,ctx,kind === 'plainHtml',call);
        else throw new Error('不支持此导出格式。');
      }
      return await call('export',{kind,data,width:0,height:0});
    } finally { busy = false; }
  }

  window.addEventListener('afterprint', () => { if (!busy) output()?.replaceChildren(); });
  window.Exporter = {run,copy};
})();

