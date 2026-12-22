(function (root) {
  'use strict';

  // Mermaid 13 runs without a DOM. The same script doubles as a dedicated, disposable local worker.
  // The only imported resource is the fixed full distribution. No diagram callbacks are bound.
  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
    importScripts('vendor/render/mermaid.min.js');
    root.mermaid.initialize({
      startOnLoad: false, securityLevel: 'strict', htmlLabels: false, suppressErrorRendering: true,
      maxTextSize: 40000, maxEdges: 500, fontFamily: 'Segoe UI, Microsoft YaHei, sans-serif',
      flowchart: { htmlLabels: false }, deterministicIds: true
    });
    root.onmessage = async ({ data }) => {
      let svg = '';
      try {
        const text = data.source.trim();
        // No document-supplied configuration, plugins, links, or embedded image resources.
        if (text.length > 40000 || /^(?:---|%%\s*\{)|(?:^|[;\n])\s*(?:click|link)\s|(?:https?|file|data|javascript|blob):|<\s*\/?\s*(?:img|image|script|foreignObject|iframe)\b|@import|\burl\s*\(/im.test(text)
            || /%%\s*\{/.test(text)) throw Error();
        const result = await root.mermaid.render('inkMermaid', text);
        if (result.svg.length < 3000000) svg = result.svg;
      } catch { /* Leave this block's synchronous preview or Markdown source intact. */ }
      root.postMessage({svg});
    };
    return;
  }

  function remember(cache, key, value, limit) {
    if (cache.size >= limit) cache.delete(cache.keys().next().value);
    cache.set(key,value);
    return value;
  }
  const equations = new Map(), highlighted = new Map();
  const escape = value => String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const words = value => new Set(value.trim().split(/\s+/));
  const greek = new Map();
  for (const [i, key] of 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ').entries()) {
    greek.set(key, 'αβγδϵζηθικλμνξοπρστυϕχψω'[i]);
    greek.set(key[0].toUpperCase() + key.slice(1), 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ'[i]);
  }
  const symbols = new Map(Object.entries({
    varepsilon: 'ε', vartheta: 'ϑ', varpi: 'ϖ', varphi: 'φ', varsigma: 'ς', varrho: 'ϱ',
    infty: '∞', partial: '∂', nabla: '∇', ell: 'ℓ', hbar: 'ℏ', aleph: 'ℵ', Re: 'ℜ', Im: 'ℑ',
    therefore: '∴', because: '∵', pm: '±', mp: '∓', times: '×', div: '÷', cdot: '⋅', ast: '∗',
    star: '⋆', circ: '∘', bullet: '∙', oplus: '⊕', otimes: '⊗', odot: '⊙', le: '≤', ge: '≥',
    neq: '≠', leq: '≤', geq: '≥', ne: '≠', ll: '≪', gg: '≫', approx: '≈', sim: '∼', simeq: '≃',
    cong: '≅', equiv: '≡', propto: '∝', sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬',
    iiint: '∭', oint: '∮', bigcup: '⋃', bigcap: '⋂', bigvee: '⋁', bigwedge: '⋀', bigoplus: '⨁',
    to: '→', gets: '←', mapsto: '↦', implies: '⇒', iff: '⇔', Rightarrow: '⇒', Leftarrow: '⇐',
    Leftrightarrow: '⇔', leftarrow: '←', rightarrow: '→', leftrightarrow: '↔', uparrow: '↑',
    downarrow: '↓', longrightarrow: '⟶', longleftarrow: '⟵', in: '∈', notin: '∉', ni: '∋',
    subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cap: '∩', cup: '∪', setminus: '∖',
    emptyset: '∅', varnothing: '∅', forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨',
    wedge: '∧', vee: '∨', perp: '⊥', parallel: '∥', angle: '∠', triangle: '△', degree: '°',
    ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', lbrace: '{', rbrace: '}',
    langle: '⟨', rangle: '⟩', vert: '|', Vert: '‖', '|': '‖', lvert: '|', rvert: '|',
    lVert: '‖', rVert: '‖', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', prime: '′'
  }));
  const accents = new Map(Object.entries({
    hat: '^', widehat: '^', bar: '¯', overline: '¯', underline: '_', tilde: '~', widetilde: '~',
    vec: '→', overrightarrow: '→', dot: '˙', ddot: '¨', overbrace: '⏞', underbrace: '⏟'
  }));
  const functions = words('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh exp log ln lg lim sup inf min max det dim gcd arg mod bmod Pr');
  const limits = words('lim min max sup inf sum prod coprod bigcup bigcap bigwedge bigvee bigoplus');
  const spaces = new Map(Object.entries({ ',': .167, ';': .278, ':': .222, '!': -.167, ' ': .333, quad: 1, qquad: 2, enspace: .5 }));
  const brackets = new Map(Object.entries({
    matrix: ['', ''], smallmatrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'],
    Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], cases: ['{', ''],
    array: ['', ''], aligned: ['', ''], align: ['', ''], 'align*': ['', ''], gathered: ['', ''], split: ['', '']
  }));
  // Each token consumes input once, including malformed control sequences. Commands never supply markup.
  function math(tex, display = false) {
    tex = String(tex);
    const fallback = () => '<code class="ink-math-source">' + escape(tex) + '</code>';
    if (tex.length > 32768) return fallback();
    if (root.katex) {
      const key = (display ? 'D' : 'I') + tex;
      if (equations.has(key)) return equations.get(key);
      try {
        const html = root.katex.renderToString(tex, {
          displayMode: !!display, output: 'htmlAndMathml', throwOnError: true, trust: false,
          maxExpand: 500, maxSize: 32, strict: 'ignore', macros: Object.create(null)
        });
        if (html.length < 120000) return remember(equations,key,html,128);
        return html;
      } catch { /* Editing incomplete TeX should still leave a readable preview. */ }
    }
    const tokens = tex.match(/\\(?:[a-zA-Z]+|[\s\S])|[\s\S]/gu) || [];
    let pos = 0, depth = 0;
    const next = () => tokens[pos++] || '';
    function peek() {
      while (pos < tokens.length && /^\s$/u.test(tokens[pos])) pos++;
      return tokens[pos] || '';
    }
    function required(t) {
      if (peek() !== t) throw Error();
      next();
    }
    function raw() {
      required('{');
      let level = 1, text = '';
      while (pos < tokens.length) {
        const token = next();
        if (token === '{') level++;
        if (token === '}' && --level === 0) return text;
        text += token;
      }
      throw Error();
    }
    const item = (tag, value) => '<' + tag + '>' + value + '</' + tag + '>';
    const row = value => item('mrow', value);
    const fence = c => c ? item('mo', escape(c)) : '';
    function table(env) {
      const pair = brackets.get(env);
      if (!pair) throw Error();
      if (env === 'array') raw();
      let rows = '', cells = '';
      while (pos < tokens.length) {
        cells += item('mtd', expression(['&', '\\\\', '\\end']));
        const stop = next();
        if (stop === '&') continue;
        rows += item('mtr', cells);
        cells = '';
        if (stop === '\\end') {
          if (raw() !== env) throw Error();
          const align = env === 'cases' ? ' columnalign="left"' :
            /^(?:align|split)/.test(env) ? ' columnalign="right left" columnspacing="0em"' : '';
          return row(fence(pair[0]) + '<mtable' + align + '>' + rows + '</mtable>' + fence(pair[1]));
        }
      }
      throw Error();
    }
    function atom() {
      if (++depth > 80 || !peek()) throw Error();
      const token = next();
      const result = parseToken(token);
      depth--;
      return result;
    }
    function parseToken(t) {
      if (t === '{') {
        const result = expression(['}']);
        required('}');
        return row(result);
      }
      if (t === '}') throw Error();
      if (/^\d/.test(t)) return item('mn', t);
      if (!t.startsWith('\\')) {
        if (t === '~') return '<mspace width="0.33em"/>';
        return item(/^\p{L}$/u.test(t) ? 'mi' : 'mo', escape(t === '-' ? '−' : t));
      }
      const name = t.slice(1);
      if (name === 'begin') return table(raw());
      if (name === 'sqrt') {
        if (peek() !== '[') return item('msqrt', atom());
        next();
        const index = row(expression([']']));
        required(']');
        return item('mroot', atom() + index);
      }
      if (/^[dt]?frac$/.test(name)) return item('mfrac', atom() + atom());
      if (name === 'binom') return row(fence('(') + '<mfrac linethickness="0">' + atom() + atom() + '</mfrac>' + fence(')'));
      if (name === 'overset' || name === 'underset') {
        const top = atom();
        return item(name === 'overset' ? 'mover' : 'munder', atom() + top);
      }
      if (accents.has(name)) return item(name.startsWith('under') ? 'munder' : 'mover', atom() + fence(accents.get(name)));
      if (spaces.has(name)) return '<mspace width="' + spaces.get(name) + 'em"/>';
      if (greek.has(name)) return item('mi', greek.get(name));
      if (symbols.has(name)) return fence(symbols.get(name));
      if (functions.has(name)) return item('mo', name === 'bmod' ? 'mod' : name);
      if (/^(?:left|right|middle|[bB]igg?[lr]?|displaystyle|textstyle|scriptstyle)$/.test(name)) {
        if (peek() === '.') { next(); return row(''); }
        return atom();
      }
      if (/^(?:text|textrm|mbox|operatorname|mathrm|mathsf|mathit|mathbf|mathbb|mathcal|mathtt|textbf)$/.test(name)) {
        let text = raw().replace(/\\([%{}$&#_])/g, '$1');
        if (name === 'mathbb') text = text.replace(/[A-Z]/g, ch =>
          ({ C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' })[ch] || String.fromCodePoint(0x1d538 + ch.charCodeAt(0) - 65));
        const styles = {mathbf: 'bold', textbf: 'bold', mathit: 'italic', mathsf: 'sans', mathcal: 'script', mathtt: 'mono'};
        const style = Object.hasOwn(styles, name) ? ' class="ink-' + styles[name] + '"' : '';
        return '<mtext' + style + '>' + escape(text) + '</mtext>';
      }
      return name.length === 1 ? fence(name) : item('mtext', escape(t));
    }
    function expression(stops) {
      let result = '';
      while (peek() && !stops.includes(peek())) {
        const start = peek();
        let base;
        if (/^\d$/.test(start)) {
          let n = next();
          while (pos < tokens.length && /^\d$/.test(tokens[pos])) n += next();
          if (tokens[pos] === '.' && /^\d$/.test(tokens[pos + 1])) {
            n += next();
            while (pos < tokens.length && /^\d$/.test(tokens[pos])) n += next();
          }
          base = item('mn', n);
        } else base = atom();
        let sub = '', sup = '', under = display && limits.has(start.slice(1));
        if (peek() === '\\limits' || peek() === '\\nolimits') under = next() === '\\limits';
        while (peek() === '_' || peek() === '^' || peek() === "'") {
          const type = next();
          if (type === '_') sub += atom();
          else sup += type === "'" ? fence('′') : atom();
        }
        if (sub || sup) {
          const tag = under ? (sub && sup ? 'munderover' : sub ? 'munder' : 'mover') : (sub && sup ? 'msubsup' : sub ? 'msub' : 'msup');
          result += item(tag, base + (sub && row(sub)) + (sup && row(sup)));
        } else result += base;
      }
      return result;
    }
    try {
      const lines = [];
      while (peek()) {
        lines.push(expression(['\\\\']));
        if (peek()) next();
      }
      const body = lines.length > 1 ? item('mtable', lines.map(line => item('mtr', item('mtd', line))).join('')) : lines[0] || '';
      return '<math xmlns="http://www.w3.org/1998/Math/MathML" class="ink-math" display="' +
        (display ? 'block' : 'inline') + '" aria-label="' + escape(tex) + '">' + body + '</math>';
    } catch { return fallback(); }
  }

  const reserved = words('abstract alias and as async await base begin break case catch char class continue const constexpr constructor def default defer del do double elif else elseif end enum except export extends extern false final finally float fn for foreach from func function global goto if implements import in instanceof int interface internal is lambda let long match module mut namespace new nil nonlocal not null of operator or out override package pass private protected public raise readonly ref require return self short signed sizeof static struct super switch template then this throw throws trait true try type typeof uint undefined union unsigned use using var virtual void volatile when while with yield String bool boolean string auto val consteval sealed record dynamic version include async echo done elif fi esac select until local sub dim next loop elsif print to by set nulls nothing exit each param');
  const sql = words('add all alter as asc avg by case check column constraint count create database default delete desc distinct drop else end exists foreign from full group having in index inner insert into is join key left like limit max min not null on or order outer primary references right row select set sum table then union unique update values view when where with and offset returning cast varchar bigint decimal date');
  const languages = words('js javascript jsx ts typescript tsx json jsonc css scss html xml vue svg php c h cpp cxx c++ csharp cs c# java kotlin kt swift scala rust rs go golang python py ruby rb perl r sql mysql sqlite bash sh shell zsh ps1 powershell bat cmd yaml yml toml ini dockerfile lua matlab octave dart groovy vb vbnet basic');
  function code(source, lang) {
    const value = String(source);
    let language = String(lang || '').toLowerCase().trim().split(/\s/)[0];
    if (language === 'c#') language = 'csharp';
    if (language === 'c++') language = 'cpp';
    if (root.hljs && language && value.length < 50000 && root.hljs.getLanguage(language)) {
      const key = language + '\n' + value;
      if (highlighted.has(key)) return highlighted.get(key);
      try {
        const html = root.hljs.highlight(value, {language, ignoreIllegals:true}).value;
        if (html.length < 16000) return remember(highlighted,key,html,768);
        return html;
      } catch { /* Continue with the built-in lexer. */ }
    }
    if (!languages.has(language) || value.length > 500000) return escape(value);
    const hash = /^(?:py|python|rb|ruby|perl|r|sh|bash|shell|zsh|ps1|powershell|yaml|yml|toml|dockerfile|php)$/i.test(language);
    const markup = /^(?:html|xml|vue|svg)$/.test(language);
    const database = language.includes('sql');
    const dash = database || language === 'lua';
    const slash = !dash && (!hash || language === 'php') && !markup;
    const span = (type, token) => '<span class="ink-' + type + '">' + escape(token) + '</span>';
    const token = /[A-Za-z_$][\w$]*|(?:0[xob][\da-f]+|\d+\.?\d*(?:e[+-]?\d+)?)|\s+|./iy;
    let out = '', i = 0;
    while (i < value.length) {
      const start = i, c = value[i], pair = value.slice(i, i + 2);
      let type = '';
      if ((hash && c === '#') || (slash && pair === '//') || (dash && pair === '--') ||
          (/^(?:matlab|octave)$/.test(language) && c === '%') || (language === 'ini' && c === ';')) {
        const end = value.indexOf('\n', i);
        i = end < 0 ? value.length : end;
        type = 'comment';
      } else if ((pair === '/*' && (slash || database)) || (markup && value.startsWith('<!--', i))) {
        const endMark = markup ? '-->' : '*/';
        const end = value.indexOf(endMark, i + (markup ? 4 : 2));
        i = end < 0 ? value.length : end + endMark.length;
        type = 'comment';
      } else if (c === '"' || c === "'" || c === '\x60') {
        const quote = /^py/.test(language) && value.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
        i += quote.length;
        while (i < value.length) {
          if (value.startsWith(quote, i)) { i += quote.length; break; }
          if (value[i] === '\n' && quote.length === 1 && c !== '\x60') break;
          i += value[i] === '\\' ? 2 : 1;
        }
        type = value[i] === ':' ? 'property' : 'string';
      } else {
        token.lastIndex = i;
        const word = token.exec(value)[0];
        i = token.lastIndex;
        if (/^\d/.test(word)) type = 'number';
        else if (/^[\w$]/.test(word)) {
          const lower = word.toLowerCase();
          if (markup && (value[start - 1] === '<' || value.slice(start - 2, start) === '</')) type = 'keyword';
          else if (/^(?:true|false|null|nil|none|undefined|nan|infinity)$/.test(lower)) type = 'literal';
          else if (database ? sql.has(lower) : reserved.has(word)) type = 'keyword';
          else if (value[i] === '(') type = 'function';
          else if (value[i] === ':' || (markup && value[i] === '=')) type = 'property';
          else if (word.startsWith('$')) type = 'variable';
        }
      }
      const text = value.slice(start, i);
      out += type ? span(type, text) : escape(text);
    }
    return out;
  }

  // SVG has no external style, script or marker references. This also keeps duplicate diagrams independent.
  const strip = label => label.trim().replace(/^"([\s\S]*)"$/, '$1').replace(/<br\s*\/?>/gi, '\n');
  const textWidth = text => Array.from(text).reduce((sum, c) => sum + (c.codePointAt(0) > 255 ? 14 : 8), 0);
  function wrap(text, limit) {
    const lines = [];
    let line = '', width = 0;
    for (const ch of text) {
      const w = textWidth(ch);
      if (ch === '\n' || width + w > limit) {
        lines.push(line);
        line = ''; width = 0;
        if (ch === '\n') continue;
      }
      line += ch; width += w;
    }
    return [...lines, line];
  }
  const labelAt = (x, y, lines, color = '#303548') =>
    '<text fill="' + color + '" text-anchor="middle">' + lines.map((t, i) =>
      '<tspan x="' + x + '" y="' + (y + 5 + 18 * (i - (lines.length - 1) / 2)) + '">' + escape(t) + '</tspan>'
    ).join('') + '</text>';
  const rect = (x, y, w, h, r = 4, fill = '#f0effe', stroke = '#8580b4') =>
    '<rect x="' + (x - w / 2) + '" y="' + (y - h / 2) + '" width="' + w + '" height="' + h +
    '" rx="' + r + '" fill="' + fill + '" stroke="' + stroke + '"/>';
  const path = (d, dashed = false, thick = false) =>
    '<path d="' + d + '" stroke="#606778" stroke-width="' + (thick ? 2.8 : 1.5) + '" fill="none"' +
    (dashed ? ' stroke-dasharray="5 4"' : '') + '/>';
  const arrow = (x, y, degrees) => '<path d="M0 0L-9 -4L-9 4Z" fill="#606778" transform="translate(' +
      x + ' ' + y + ') rotate(' + degrees + ')"/>';
  const svg = (name, w, h, body) => '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + name +
    '" class="ink-diagram" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h +
    '" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="14">' +
    '<rect width="100%" height="100%" rx="4" fill="#fff"/>' + body + '</svg>';

  function flow(lines, direction) {
    const nodes = new Map(), edges = [];
    const horizontal = /^(LR|RL)$/.test(direction);
    const reverse = /^(BT|RL)$/.test(direction);
    function readNode(input) {
      const match = /^([\p{L}\p{N}_][\p{L}\p{N}_.]*(?:-[\p{L}\p{N}_.]+)*)\s*/u.exec(input);
      if (!match) throw Error();
      const id = match[1];
      let rest = input.slice(match[0].length);
      let node = nodes.get(id);
      if (!node) {
        node = { label: id, shape: '[', rank: 0, incoming: 0, edges: [] };
        nodes.set(id, node);
      }
      const pair = [['((', '))'], ['([', '])'], ['[[', ']]'], ['[', ']'], ['(', ')'], ['{', '}']]
        .find(([open]) => rest.startsWith(open));
      if (pair) {
        const end = rest.indexOf(pair[1], pair[0].length);
        if (end < 0) throw Error();
        node.shape = pair[0];
        node.label = strip(rest.slice(pair[0].length, end));
        rest = rest.slice(end + pair[1].length).trim();
      }
      return [node, rest];
    }
    for (const line of lines) {
      let [a, rest] = readNode(line);
      while (rest) {
        const link = /^(-->|---|==>|-\.->|~~~|--\s+(.+?)\s+-->|==\s+(.+?)\s+==>|-\.\s+(.+?)\s+\.->)\s*(?:\|([^|]*)\|\s*)?/.exec(rest);
        if (!link) return null;
        const [b, tail] = readNode(rest.slice(link[0].length));
        const edge = { a, b, style: link[1], label: strip(link[2] || link[3] || link[4] || link[5] || '') };
        a.edges.push(edge);
        b.incoming++;
        edges.push(edge);
        a = b;
        rest = tail;
      }
    }
    if (!nodes.size || nodes.size > 100 || edges.length > 180) return null;
    // Topological layers, with a deterministic starting point for cycles.
    const pending = new Set(nodes.values());
    const layers = [];
    let maxW = 0, maxH = 0;
    while (pending.size) {
      const n = [...pending].find(n => !n.incoming) || pending.values().next().value;
      pending.delete(n);
      for (const {b} of n.edges) {
        if (pending.has(b)) {
          b.incoming--;
          b.rank = Math.max(b.rank, n.rank + 1);
        }
      }
      const layer = layers[n.rank] || (layers[n.rank] = []);
      layer.push(n);
      n.lines = wrap(n.label, 175);
      n.w = Math.max(60, ...n.lines.map(textWidth)) + 32;
      n.h = n.lines.length * 18 + 24;
      if (n.shape === '{') { n.w *= 1.55; n.h *= 1.8; }
      if (n.shape === '((') n.w = n.h = Math.max(n.w, n.h);
      maxW = Math.max(maxW, n.w);
      maxH = Math.max(maxH, n.h);
    }
    const across = Math.max(...layers.map(row => row.length));
    const colGap = horizontal ? Math.max(76, ...edges.map(e => Math.min(176, textWidth(e.label) + 28))) : 48;
    const rowGap = horizontal ? 45 : 67;
    const dx = Math.ceil(maxW + colGap), dy = Math.ceil(maxH + rowGap);
    const w = Math.ceil((horizontal ? layers.length : across) * dx - colGap + 108);
    const h = Math.ceil((horizontal ? across : layers.length) * dy - rowGap + 108);
    let shapes = '', connectors = '', labels = '';
    for (const [rank, layer] of layers.entries()) {
      const main = (reverse ? layers.length - rank - 1 : rank) - (layers.length - 1) / 2;
      for (const [index, n] of layer.entries()) {
        const cross = index - (layer.length - 1) / 2;
        const x = n.x = w / 2 + dx * (horizontal ? main : cross);
        const y = n.y = h / 2 + dy * (horizontal ? cross : main);
        const sx = n.w / 2, sy = n.h / 2;
        if (n.shape === '{') {
          shapes += '<polygon points="' + [x,y-sy,x+sx,y,x,y+sy,x-sx,y].join(' ') + '" fill="#f0effe" stroke="#8580b4"/>';
        } else {
          const radius = n.shape === '((' || n.shape === '([' ? sy : n.shape === '(' ? 10 : 2;
          shapes += rect(x,y,n.w,n.h,radius);
          if (n.shape === '[[') shapes += rect(x,y,n.w-12,n.h,0,'none');
        }
        shapes += labelAt(x, y, n.lines);
      }
    }
    for (const {a,b,style,label} of edges) {
      if (style === '~~~') continue;
      const sign = reverse ? -1 : 1;
      let x0 = a.x, y0 = a.y, x1 = b.x, y1 = b.y, midX = (x0+x1)/2, midY = (y0+y1)/2;
      let d, angle;
      if (b.rank <= a.rank || b.rank > a.rank + 1) {
        // Loop or long edge: take it around the outside of the grid.
        if (horizontal) {
          y0 -= a.h/2; y1 -= b.h/2; midY = 20;
          if (a === b) { x0 -= 13; x1 += 13; }
          d = 'M'+x0+' '+y0+' V'+midY+' H'+x1+' V'+y1;
          angle = 90;
        } else {
          x0 += a.w/2; x1 += b.w/2; midX = w-28;
          if (a === b) { y0 -= 13; y1 += 13; }
          d = 'M'+x0+' '+y0+' H'+midX+' V'+y1+' H'+x1;
          angle = 180;
        }
      } else if (horizontal) {
        x0 += sign * a.w/2; x1 -= sign * b.w/2;
        d = 'M'+x0+' '+y0+' C'+midX+' '+y0+' '+midX+' '+y1+' '+x1+' '+y1;
        angle = reverse ? 180 : 0;
      } else {
        y0 += sign * a.h/2; y1 -= sign * b.h/2;
        d = 'M'+x0+' '+y0+' C'+x0+' '+midY+' '+x1+' '+midY+' '+x1+' '+y1;
        angle = reverse ? -90 : 90;
      }
      connectors += path(d, style.startsWith('-.'), style.startsWith('=='));
      if (style.endsWith('>')) connectors += arrow(x1,y1,angle);
      if (label) {
        const wrapped = wrap(label, 150);
        const width = Math.max(...wrapped.map(textWidth)) + 10;
        const x = Math.min(w-width/2,Math.max(width/2,midX));
        labels += rect(x,midY,width,wrapped.length*18+2,2,'#fff','none') + labelAt(x,midY,wrapped);
      }
    }
    return svg('流程图',w,h,connectors+shapes+labels);
  }

  function sequence(lines) {
    const people = new Map(), events = [];
    function person(key, name) {
      key = key.trim();
      if (!people.has(key)) people.set(key, { label: key, i: people.size });
      const actor = people.get(key);
      if (name) actor.label = strip(name);
      return actor;
    }
    let number = 0;
    for (const line of lines) {
      if (line === 'autonumber') { number = 1; continue; }
      let m = /^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i.exec(line);
      if (m) { person(m[1],m[2]); continue; }
      m = /^note\s+(over|right of|left of)\s+([^:,]+)(?:,([^:]+))?\s*:\s*(.*)$/i.exec(line);
      if (m) {
        events.push({ a:person(m[2]), b:person(m[3] || m[2]), note:m[1].toLowerCase(), text:strip(m[4]) });
        continue;
      }
      m = /^([^:<>]+?)\s*(--?>>?|--?x|--?\))[+-]?\s*([^:]+):\s*(.*)$/.exec(line);
      if (!m) return null;
      events.push({ a:person(m[1]), b:person(m[3]), style:m[2], text:(number ? number++ + '. ' : '') + strip(m[4]) });
    }
    if (!people.size || people.size > 40 || events.length > 180) return null;
    const actors = [...people.values()];
    const step = Math.max(162, ...actors.map(a => Math.min(232,textWidth(a.label)+46)),
      ...events.map(e => Math.min(248, textWidth(e.text)+36)));
    const edge = Math.max(104,step*.55,events.some(e => e.note && e.note !== 'over' || e.a === e.b) ? 198 : 0);
    const w = Math.ceil((actors.length-1)*step+edge*2);
    const x = a => edge + a.i*step;
    let heads = '', body = '', tracks = '', y = 77;
    let maxHeight = 0;
    for (const a of actors) {
      a.lines = wrap(a.label,step-36);
      maxHeight = Math.max(maxHeight, 24+a.lines.length*18);
    }
    y = maxHeight+27;
    for (const e of events) {
      let start = x(e.a), end = x(e.b);
      let mid = (start+end)/2;
      const self = start === end;
      const text = wrap(e.text, self ? 150 : Math.abs(start-end)-25);
      const th = text.length*18;
      if (e.note) {
        if (e.note === 'left of') mid -= 90;
        if (e.note === 'right of') mid += 90;
        body += rect(mid,y+th/2+7, Math.max(...text.map(textWidth))+18,th+14,2,'#fff7cf','#c4ab5a');
        body += labelAt(mid,y+th/2+7,text);
        y += th+32;
        continue;
      }
      body += labelAt(self ? mid+84 : mid, y+th/2,text);
      y += th + 5;
      const d = 'M'+start+' '+y+(self ? ' h54 v24 h-54' : ' H'+end);
      body += path(d, e.style.startsWith('--'));
      if (self) y += 24;
      const angle = end > start ? 0 : 180;
      if (e.style.endsWith('x')) body += path('M'+(end-4)+' '+(y-4)+' l8 8 m0 -8 l-8 8');
      else if (e.style.endsWith('>>')) body += arrow(end,y,angle);
      else body += path('M'+end+' '+y+' l'+(end > start ? -8 : 8)+' -4 M'+end+' '+y+' l'+(end > start ? -8 : 8)+' 4');
      y += 22;
    }
    for (const a of actors) {
      const bw = Math.max(94,...a.lines.map(t => textWidth(t)+28));
      for (const cy of [12+maxHeight/2,y+maxHeight/2]) {
        heads += rect(x(a),cy,bw,maxHeight) + labelAt(x(a),cy,a.lines);
      }
      tracks += path('M'+x(a)+' '+(12+maxHeight)+' V'+y,true);
    }
    return svg('时序图',w,y+maxHeight+12,tracks+heads+body);
  }

  function nativeDiagram(source, lang) {
    const language = String(lang || '').trim().toLowerCase();
    if (!['mermaid','flow','sequence','flowchart',''].includes(language)) return null;
    const text = String(source || '').trim();
    if (!text || text.length > 20000) return null;
    try {
      const lines = text.split(/[\r\n;]+/).map(s => s.trim()).filter(s => s && !s.startsWith('%%'));
      if (lines.length > 240 || lines.some(s => s.length > 1200)) return null;
      const header = /^(?:graph|flowchart)\s+(TD|TB|LR|RL|BT)\b\s*(.*)$/i.exec(lines[0]);
      if (header) {
        lines.shift();
        if (header[2]) lines.unshift(header[2]);
        return flow(lines, header[1].toUpperCase());
      }
      if (/^sequenceDiagram$/i.test(lines[0])) return sequence(lines.slice(1));
      if (language === 'sequence') return sequence(lines);
      if (language === 'flow' || language === 'flowchart') return flow(lines,'TD');
    } catch { /* Unsupported syntax stays editable as a code block. */ }
    return null;
  }

  const rendered = new Map(), pending = new Map();
  let worker = null, queue = Promise.resolve(), serial = 0;
  function diagram(source, lang) {
    const preview = nativeDiagram(source,lang);
    const text = String(source || '').trim();
    if (!root.Worker || !text || text.length > 40000 || String(lang).toLowerCase() !== 'mermaid') return preview;
    return '<span class="ink-mermaid" data-mermaid="' + escape(text) + '">' +
      (preview || '<code class="ink-diagram-source">' + escape(text) + '</code>') + '</span>';
  }
  function renderJob(source) {
    return new Promise(resolve => {
      const stop = () => {
        if (worker) worker.terminate();
        worker = null;
        clearTimeout(timer);
        resolve('');
      };
      const timer = setTimeout(stop, 8000);
      try {
        if (!worker) worker = new Worker('enrich.js');
        worker.onerror = stop;
        worker.onmessage = ({data}) => {
          clearTimeout(timer);
          worker.onerror = worker.onmessage = null;
          resolve(data.svg || '');
        };
        worker.postMessage({source});
      } catch { stop(); }
    });
  }
  function getDiagram(source) {
    if (rendered.has(source)) return Promise.resolve(rendered.get(source));
    if (pending.has(source)) return pending.get(source);
    const job = queue.then(() => renderJob(source)).then(svg => {
      pending.delete(source);
      if (svg.length < 350000) remember(rendered,source,svg,32);
      return svg;
    });
    queue = job.catch(() => {});
    pending.set(source,job);
    return job;
  }
  // Rebuild the worker output in an inert XML document. Only geometry, text and local references
  // enter the host. Never copy HTML, scripts, event handlers, animation, links, images or CSS rules.
  const svgTags = words('svg g defs marker clipPath pattern linearGradient radialGradient stop filter feGaussianBlur feOffset feMerge feMergeNode feDropShadow feColorMatrix path rect circle ellipse polygon polyline line text tspan textPath title desc symbol use');
  function cleanSvg(source) {
    if (!source || /<!DOCTYPE|<\?xml-stylesheet/i.test(source)) return null;
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
    const svg = doc.documentElement;
    const ns = 'http://www.w3.org/2000/svg';
    if (svg.localName !== 'svg' || svg.namespaceURI !== ns || doc.querySelector('parsererror')) return null;
    const prefix = 'inkChart' + (++serial) + '-';
    for (const n of [svg,...svg.querySelectorAll('*')]) {
      if (n.namespaceURI !== ns || !svgTags.has(n.localName)) { n.remove(); continue; }
      for (const attr of [...n.attributes]) {
        const name = attr.localName.toLowerCase();
        const value = attr.value;
        if (name.startsWith('on') || name === 'base' || name === 'src' || name === 'tabindex' ||
            (attr.namespaceURI && attr.namespaceURI !== 'http://www.w3.org/2000/xmlns/')) {
          n.removeAttributeNode(attr);
        } else if (name === 'id') {
          attr.value = prefix + value;
        } else if (name === 'href') {
          if (/^#[\w.-]+$/.test(value)) attr.value = '#' + prefix + value.slice(1);
          else n.removeAttributeNode(attr);
        } else if (name !== 'xmlns') {
          const other = value.replace(/url\(\s*#[\w.-]+\s*\)/gi,'');
          if (/\\|\/\*|@import|\b(?:url|image|image-set|cross-fade|element|paint|src|expression)\s*\(|(?:https?|data|file|blob|javascript):/i.test(other))
            n.removeAttributeNode(attr);
          else if (other !== value) attr.value = value.replace(/url\(\s*#([\w.-]+)\s*\)/gi,'url(#' + prefix + '$1)');
        }
      }
    }
    svg.classList.add('ink-diagram');
    return document.importNode(svg,true);
  }
  async function hydrate(container) {
    await Promise.all([...container.querySelectorAll('.ink-mermaid[data-mermaid]')].map(async node => {
      const source = node.dataset.mermaid;
      try {
        const result = await getDiagram(source);
        if (!result || !container.contains(node) || node.dataset.mermaid !== source) return;
        const svg = cleanSvg(result);
        if (svg) node.replaceWith(svg);
      } catch { /* A failure stays local to the current block. */ }
    }));
  }

  const api = { math, code, diagram, hydrate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Enrich = api;
})(globalThis);
