const { test } = require('node:test');
const assert = require('node:assert/strict');
const { math, code, diagram } = require('../web/enrich.js');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const web = file => fs.readFileSync(path.join(__dirname,'../web',file),'utf8');

test('TeX mixed scripts, radicals, fractions, integrals and display limits', () => {
  const out = math(String.raw`\sum_{i=0}^{n} \int_0^\infty \frac{\sqrt[3]{x_i^2 + 3.14}}{\alpha} \, dx`, true);
  for (const tag of ['munderover','msubsup','mfrac','mroot','mn','mi']) {
    assert.ok(out.includes('<' + tag + '>'),tag);
  }
  assert.match(out, /display="block"/);
  assert.match(out, /<mn>3\.14<\/mn>/);
  assert.match(out, /<mo>∞<\/mo>/);
  assert.match(out, /<mi>α<\/mi>/);
  assert.match(math('\\frac12'), /<mfrac><mn>1<\/mn><mn>2<\/mn><\/mfrac>/);
  assert.match(math("f''(x)"), /<msup>/);
  assert.match(math('\\vec{a}+\\hat z'), /<mover>/);
});

test('matrices, aligned rows and cases', () => {
  for (const env of ['matrix','bmatrix','pmatrix','vmatrix','cases','aligned','align*']) {
    const out = math('\\begin{'+env+'}a & b \\\\ c & d\\end{'+env+'}',true);
    assert.equal(out.match(/<mtr>/g)?.length,2);
    assert.equal(out.match(/<mtd>/g)?.length,4);
  }
  assert.match(math('\\mathbb{R} \\to \\text{中文}'),/ℝ/);
  assert.match(math('\\begin{array}{cc}x&y\\end{array}'),/<mtable/);
});

test('malformed or excessively nested TeX falls back to escaped input', () => {
  for (const s of ['\\frac{x}{','\\begin{matrix}a&b', '{'.repeat(150), '\\sqrt'.repeat(5000), '<img src=x>'.repeat(3300)]) {
    const out = math(s);
    assert.match(out, /^<code class="ink-math-source">/);
    assert.doesNotMatch(out, /<img/);
  }
  for (const s of ['\\text{</mtext><script>x</script>}', '" onclick="test', '\\constructor', '\\text{中文 &<>}']) {
    const out = math(s);
    assert.doesNotMatch(out, /<script| onclick="|<img/);
  }
});

test('syntax highlighting preserves text exactly when tags are removed', () => {
  for (const [lang,src] of [
    ['python','def f(n):\n    return n + 1  # 注释\n'],
    ['js','const y = 10.1; // abc\nreturn "abc";'],
    ['sql','SELECT ID FROM items; -- 数据\n'],
    ['cpp','class A { /* ... */ int n = 2; };'],
    ['json','{"enabled": true, "重试": 2}'],
    ['bash','echo "$HOME" # line'],
    ['html','<script>bad()</script><!-- \nhtml -->'],
    ['yaml','key: value # 1'],['csharp','public class App {}'],
    ['js', 'let emoji="👩‍💻";\n// 汉字，简体'],
  ]) {
    const out = code(src,lang);
    assert.match(out, /<span class="ink-/);
    assert.doesNotMatch(out, /<script>/);
    assert.equal(out.replace(/<\/?span[^>]*>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>')
      .replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&'),src);
  }
  assert.equal(code('<svg onload=foo()>','unknown'), '&lt;svg onload=foo()&gt;');
});

test('Mermaid flow layouts support branches, directions, loops and edge labels', () => {
  for (const dir of ['LR','RL','TB','BT','TD']) {
    const s = diagram('flowchart '+dir+'\nA[开始] --> B{条件}\nB -->|是| C((完成))\nB -.->|否| A\nC --> C','mermaid');
    assert.match(s,/^<svg/);
    assert.match(s,/<polygon/);
    assert.match(s,/是/);
    assert.match(s,/stroke-dasharray/);
    assert.doesNotMatch(s,/NaN|undefined/);
  }
  const out = diagram('graph TD;A-->B-->C;A-- yes -->D;D==>B','mermaid');
  assert.match(out, /yes/);
  assert.match(out, /stroke-width="2.8"/);
  assert.match(diagram('graph LR\nA["<script>"] --> B[&]','mermaid'),/&lt;script&gt;/);
});

test('Mermaid sequence aliases, notes, loops, automatic numbering and dashed arrows', () => {
  const out = diagram('sequenceDiagram\n participant A as 甲\n participant B as 乙\n autonumber\n A->>B: 请求\n B-->>A: 收到\n Note over A,B: <bad>\n A->>A: 验证', 'mermaid');
  for (const s of ['甲','乙','1. 请求','2. 收到','3. 验证','stroke-dasharray','&lt;bad&gt;']) assert.ok(out.includes(s),s);
  assert.doesNotMatch(out,/NaN|undefined|<bad>/);
});

test('unrecognised diagram types or syntax remain code', () => {
  for (const s of ['','gantt\n title My plan','graph TD\nA[unfinished','flowchart LR\n A --> B\nclick A href "https://example.org"', 'sequenceDiagram\n invalid']) {
    assert.equal(diagram(s,'mermaid'),null);
  }
  assert.equal(diagram('graph TD;A-->B','js'),null);
});

test('bundled KaTeX and highlight.js render offline, without trusting HTML or links', () => {
  const context = vm.createContext({console, setTimeout, clearTimeout});
  for (const script of ['vendor/render/katex.min.js','vendor/render/highlight.min.js','enrich.js']) {
    vm.runInContext(web(script),context);
  }
  assert.equal(context.katex.version,'0.19.1');
  assert.equal(context.hljs.versionString,'11.13.0');
  assert.equal(context.hljs.listLanguages().length,194);
  const out = context.Enrich.math('\\frac{t}{\\sqrt{x}}',true);
  assert.match(out,/class="katex-display"/);
  assert.match(out,/class="katex-mathml"/);
  assert.match(out,/application\/x-tex/);
  for (const src of ['\\href{https://example.org}{foo}', '\\includegraphics{file:///x.png}', '\\htmlClass{foo}{bad}']) {
    assert.doesNotMatch(context.Enrich.math(src), /<(?:a|img)\s|class="foo"/);
  }
  for (const [lang,s] of [['js','const x = 1;'],['powershell','Get-ChildItem -Path "C:"'],['python','def foo(x):'],['c++','int main() {}']]) {
    assert.match(context.Enrich.code(s,lang),/class="hljs-/);
  }
  assert.doesNotMatch(context.Enrich.code('<script>foo()</script>','html'),/<script>/);
  assert.doesNotMatch(context.Enrich.code('<foo>','__proto__'),/<foo>/);
});

test('bundled Mermaid worker renders full diagrams and rejects external or document-supplied configuration', async () => {
  let message;
  const context = vm.createContext({
    console, setTimeout, clearTimeout, structuredClone, TextEncoder, TextDecoder, URL,
    WorkerGlobalScope: class { static [Symbol.hasInstance]() { return true; } },
    importScripts(script) {
      assert.equal(script,'vendor/render/mermaid.min.js');
      vm.runInContext(web(script),context);
    },
    postMessage(data) { message = data; }
  });
  vm.runInContext(web('enrich.js'),context);
  async function render(source) {
    message = null;
    await context.onmessage({data:{source}});
    return message.svg;
  }
  for (const diagram of [
    'flowchart TD\n A[开始] --> B[结束]',
    'sequenceDiagram\n Alice->>Bob: Hello',
    'pie title Budget\n "Hardware": 40\n "Software": 60',
    'classDiagram\n Animal <|-- Duck',
    'stateDiagram-v2\n [*] --> New\n New --> [*]',
    'graph LR\n A[项目] --> B[计划] --> C[执行]'
  ]) {
    const svg = await render(diagram);
    assert.match(svg, /data-mermaid-version="13\.0\.0"/,diagram);
    assert.doesNotMatch(svg, /<script|<foreignObject|<image\s|<iframe/);
  }
  for (const diagram of [
    'invalid','graph LR\nA-->B\nclick A call proxy()', 'flowchart LR\n A@{ img: "https://example.org/image" }',
    '---\nconfig:\n  securityLevel: loose\n---\nflowchart LR\nA-->B',
    '%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\n A-->B',
    'flowchart TD;A-->B;style A fill:url(https://example.org/img.png)'
  ]) assert.equal(await render(diagram),'',diagram);
  assert.match(await render('flowchart TD;A-->B'),/<svg/);
});

test('duplicate blocks share a single asynchronous render, failure preserves the preview', async () => {
  let count = 0;
  const context = vm.createContext({
    console, setTimeout, clearTimeout,
    Worker: class {
      postMessage() { count++; queueMicrotask(() => this.onmessage({data:{svg:''}})); }
      terminate() {}
    }
  });
  vm.runInContext(web('enrich.js'),context);
  const source = 'graph TD;A-->B';
  const markup = context.Enrich.diagram(source,'mermaid');
  assert.match(markup,/<span class="ink-mermaid"/);
  assert.match(markup,/<svg/);
  const block = () => ({dataset:{mermaid:source},replaceWith(){assert.fail('preview unexpectedly replaced');}});
  const container = {querySelectorAll:() => [block(),block()]};
  await context.Enrich.hydrate(container);
  await context.Enrich.hydrate(container);
  assert.equal(count,1);
});
