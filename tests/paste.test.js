'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');

const browser = [
  process.env.CHROME_BIN,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome'
].find(p => p && fs.existsSync(p));

const samples = [
  ['纯文本', '', '一\r\n二', '一\n二'],
  ['Windows 剪贴板格式', 'Version:1.0\r\nStartHTML:0000000105\r\nEndHTML:0000000200\r\nStartFragment:0000000137\r\nEndFragment:0000000168\r\nSourceURL:https://example.invalid/\r\n<html><body><!--StartFragment--><b>选区</b><!--EndFragment--></body></html>', '选区', '**选区**'],
  ['Windows 剪贴板中的表格行', 'Version:0.9\r\nStartHTML:-1\r\nEndHTML:-1\r\n<table><!--StartFragment--><tr><td>甲</td><td>乙</td></tr><!--EndFragment--></table>', '甲\t乙', '| 甲 | 乙 |\n| --- | --- |'],
  ['剪贴板片段中缺失标签时保留纯文本', 'Version:0.9\r\nStartHTML:-1\r\nEndHTML:-1\r\n', '甲\n乙', '甲\n乙'],
  ['代码中的 HTML 换行', '<pre>第一行<br>第二行</pre>', '', '~~~\n第一行\n第二行\n~~~'.replaceAll('~', String.fromCharCode(96))],
  ['保留从零开始的序号', '<ol start="0"><li>准备</li><li>运行</li></ol>', '', '0. 准备\n1. 运行'],
  ['单元格中连续的反斜杠和竖线', '<table><tr><td>A\\|B</td><td>C</td></tr></table>', '', '| A\\\\\\|B | C |\n| --- | --- |'],
  ['保留已有 Markdown', '<div><span># 标题</span></div><div>**粗体**</div>', '# 标题\n**粗体**', '# 标题\n**粗体**'],
  ['剪贴板元数据不改变原有换行', '<meta charset="utf-8"><style>div{color:red}</style><div>A</div><div>B</div>', 'A\nB', 'A\nB'],
  ['编辑器生成的非粗体外壳', '<b style="font-weight: normal"><p>甲</p><p>乙</p></b>', '甲\n乙', '甲\n乙'],
  ['Markdown 代码片段', '<pre># 标题\n段落</pre>', '# 标题\n段落', '# 标题\n段落'],
  ['网页富文本', '<h2>标题</h2><p>示例 <strong>粗体</strong>、<em>强调</em>、<del>删除</del>、<u>下划线</u>。</p>', '', '## 标题\n\n示例 **粗体**、*强调*、~~删除~~、<u>下划线</u>。'],
  ['Word 段落', '<p class=MsoHeading1>标题<o:p></o:p></p><p class=MsoNormal><span style="font-weight:700">项目</span>及<span style="font-style:italic">规划</span></p>', '', '# 标题\n\n**项目**及*规划*'],
  ['Word 列表', '<p class=MsoListParagraph><span>·&nbsp;</span>待办</p>', '', '- 待办'],
  ['嵌套列表', '<ol start="2"><li>苹果<ul><li>青苹果</li></ul></li><li>香蕉</li></ol>', '', '2. 苹果\n   - 青苹果\n3. 香蕉'],
  ['任务列表', '<ul><li><input type="checkbox" checked>完成</li><li><input type="checkbox">待办</li></ul>', '', '- [x] 完成\n- [ ] 待办'],
  ['链接与图片', '<a href="https://a.invalid/test?a=1&amp;b=2">详情</a><img alt="示意" src="图 片.png">', '', '[详情](https://a.invalid/test?a=1&b=2)![示意](<图 片.png>)'],
  ['引用与换行', '<blockquote><p>甲<br>乙</p></blockquote>', '', '> 甲\n> 乙'],
  ['Excel 表格', '<table><tr><td>项目</td><td align="right">数值</td></tr><tr><td>甲|乙<br>丙</td><td>1.0</td></tr></table>', '', '| 项目 | 数值 |\n| --- | ---: |\n| 甲\\|乙<br>丙 | 1.0 |'],
  ['合并单元格', '<table><tr><th colspan=2>标题</th></tr><tr><td rowspan=2>行</td><td>B</td></tr><tr><td>C</td></tr></table>', '', '| 标题 |  |\n| --- | --- |\n| 行 | B |\n|  | C |'],
  ['代码块', '<pre><code class="language-js">if (a &lt; b) {\n  run();\n}\n</code></pre>', '', '~~~js\nif (a < b) {\n  run();\n}\n~~~'.replaceAll('~', String.fromCharCode(96))],
  ['行内代码', '<code>x &lt; y</code>', '', String.fromCharCode(96) + 'x < y' + String.fromCharCode(96)],
  ['清除脚本与事件', '<script>window.ran = true</script><iframe srcdoc="<script>parent.ran=true</script>"></iframe><b onclick="window.ran=true">可见</b>', '', '**可见**'],
  ['拦截任意协议', '<a href="j&#x61;vascript:alert(1)">外链</a><img src="file:///p" alt="图片"><a href="custom:app">应用</a>', '', '外链图片应用'],
  ['不要加载图片', '<img alt="离线" src="probe.png" onerror="window.ran=true">', '', '![离线](probe.png)']
];

test('真实 HTML 模板中的离线富文本、Word、Excel 与协议过滤', { skip: !browser && '请设置 CHROME_BIN' }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inkstone-paste-'));
  try {
    const page = path.join(tmp, 'paste.html');
    fs.copyFileSync(path.resolve(__dirname, '../web/paste.js'), path.join(tmp, 'paste.js'));
    const input = JSON.stringify(samples).replaceAll('<', '\\u003c');
    fs.writeFileSync(page, '<meta charset="utf-8"><body><pre id="out"></pre><script src="paste.js"></script><script>' +
      'const rows=' + input + ';const answers=rows.map(([,html,plain])=>Paste.convert(html,plain));' +
      'setTimeout(()=>{document.getElementById("out").textContent=JSON.stringify({' +
      'answers, ran:!!window.ran, images:performance.getEntriesByType("resource").filter(e=>e.initiatorType==="img").length})},100);' +
      '</script>');
    const result = spawnSync(browser, [
      '--headless', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
      '--user-data-dir=' + path.join(tmp, 'profile'), '--virtual-time-budget=500', '--dump-dom', pathToFileURL(page).href
    ], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.equal(result.status, 0, result.error?.message || result.stderr);
    const output = result.stdout.match(/<pre id="out">([^<]*)<\/pre>/)?.[1];
    assert.ok(output, result.stderr || '没有测试输出');
    const actual = JSON.parse(output.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
    for (const [i, [label, , , expected]] of samples.entries()) assert.equal(actual.answers[i], expected, label);
    assert.equal(actual.ran, false, '粘贴内容不能执行脚本');
    assert.equal(actual.images, 0, '转换不能发起图片请求');
  } finally {
    fs.rmSync(tmp, { force: true, recursive: true, maxRetries: 3, retryDelay: 100 });
  }
});
