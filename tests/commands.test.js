'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { apply, tableAt, cellsOf } = require('../web/commands.js');

const again = (id, r, arg) => apply(id, r.text, r.from, r.to, arg);
const end = (id, text) => apply(id, text, text.length);
const selection = r => r.text.slice(r.from, r.to);

test('格式化中文和代理对，支持反向选区，命令再次执行撤销格式', () => {
  const source = '甲😀中国乙';
  for (const id of ['bold', 'italic', 'underline', 'strike', 'code', 'highlight', 'sub', 'sup', 'math', 'comment']) {
    const r = apply(id, source, 5, 1);
    assert.equal(selection(r), '😀中国');
    assert.deepEqual(again(id, r), { text: source, from: 1, to: 5 }, id);
  }
  assert.deepEqual(apply('bold', '**中国**', 3), { text: '中国', from: 1, to: 1 });
  assert.equal(apply('italic', '**中国**', 2, 4).text, '***中国***');
  assert.deepEqual(end('italic', '甲'), { text: '甲**', from: 2, to: 2 });
  assert.equal(apply('code', 'a`b', 0, 3).text, '``a`b``');
});

test('标题、选择整行、引用和有序列表只改变所选行', () => {
  const r = apply('h3', '甲\n乙\n丙', 0, 4);
  assert.deepEqual(r, { text: '### 甲\n### 乙\n丙', from: 4, to: 12 });
  assert.equal(again('promote', r).text, '## 甲\n## 乙\n丙');
  assert.equal(again('demote', r).text, '#### 甲\n#### 乙\n丙');
  assert.equal(again('p', r).text, '甲\n乙\n丙');
  assert.equal(apply('ol', '甲\n乙\n丙', 0, 4).text, '1. 甲\n2. 乙\n丙');
  assert.equal(apply('blockquote', '甲\n乙\n丙', 0, 3).text, '> 甲\n> 乙\n丙');
  assert.equal(selection(apply('selectLine', '甲\n乙\n丙', 2)), '乙');
  assert.equal(selection(apply('selectWord', '键入 Hello 世界', 5)), 'Hello');
  assert.equal(apply('upper', '键入 Hello 世界', 5).text, '键入 HELLO 世界');
});

test('列表格式互转，任务切换、缩进和退出', () => {
  const task = apply('task', '1. 甲\n2. 乙', 0, 9);
  assert.equal(task.text, '- [ ] 甲\n- [ ] 乙');
  assert.equal(again('toggleTask', task).text, '- [x] 甲\n- [x] 乙');
  assert.equal(again('ul', task).text, '- 甲\n- 乙');
  assert.equal(again('task', task).text, '甲\n乙');
  assert.equal(again('tab', task).text, '  - [ ] 甲\n  - [ ] 乙');
  assert.equal(again('shiftTab', again('tab', task)).text, task.text);
  assert.equal(end('enter', '09. 甲').text, '09. 甲\n10. ');
  assert.equal(end('enter', '- [x] 甲').text, '- [x] 甲\n- [ ] ');
  assert.equal(end('enter', '> * 甲').text, '> * 甲\n> * ');
  assert.equal(end('enter', '  - ').text, '- ');
  assert.equal(end('enter', '- 甲\n- ').text, '- 甲\n\n');
  assert.equal(end('enter', '- ').text, '');
  assert.equal(end('enter', '> ').text, '');
  assert.equal(end('enter', '> 甲').text, '> 甲\n> ');
  assert.equal(apply('enter', '甲乙', 1).text, '甲\n\n乙');
  assert.equal(apply('softEnter', '甲乙', 1).text, '甲\n乙');
});

test('代码围栏与公式回车补全，已有闭合标记时不再插入，代码中禁用列表', () => {
  for (const [open, close] of [['```js', '```'], ['~~~~c++', '~~~~'], ['$$', '$$']]) {
    const r = end('enter', open);
    assert.deepEqual(r, { text: open + '\n\n' + close, from: open.length + 1, to: open.length + 1 });
    assert.equal(apply('enter', open + '\n' + close, open.length).text, r.text);
    assert.equal(end('enter', r.text).text, r.text + '\n\n');
    assert.equal(end('enter', open + '\n  - a').text, open + '\n  - a\n  ');
  }
  assert.equal(apply('codeblock', 'a\n```', 0, 5, { language: 'js' }).text, '````js\na\n```\n````');
  assert.equal(apply('mathblock', 'a+b', 0, 3).text, '$$\na+b\n$$');
});

test('表格回车建表、定位、操作、Tab 跨行和自动扩行', () => {
  const r = end('enter', '|名|值|');
  assert.equal(r.text, '| 名 | 值 |\n| --- | --- |\n|  |  |');
  assert.deepEqual(tableAt(r.text, r.from), { row: 1, col: 0, rows: 2, cols: 2, from: 0, to: r.text.length });
  const next = again('tab', r);
  assert.equal(tableAt(next.text, next.from).col, 1);
  assert.deepEqual(again('shiftTab', next), r);
  const extra = again('tab', next);
  assert.equal(tableAt(extra.text, extra.from).rows, 3);
  assert.equal(again('deleteRow', extra).text, r.text);
  for (const cmd of ['rowAbove', 'rowBelow', 'colLeft', 'colRight']) {
    const changed = again(cmd, next);
    assert.equal(again(cmd.startsWith('row') ? 'deleteRow' : 'deleteCol', changed).text, r.text);
  }
  assert.ok(again('alignCenter', next).text.includes('| --- | :---: |'));
  assert.ok(again('alignLeft', next).text.includes('| --- | :--- |'));
  assert.ok(again('alignRight', next).text.includes('| --- | ---: |'));
  assert.equal(apply('deleteRow', '不是表格', 0), null);
  assert.equal(tableAt('a | b', 1), null);
});

test('非标准外框、转义竖线和粘贴 TSV 表格', () => {
  const text = '甲 | 乙\n--- | ---\na\\|b | c';
  const cell = apply('tab', text, 0);
  assert.equal(cell.text, text);
  assert.equal(selection(cell), '乙');
  assert.equal(selection(again('tab', cell)), 'a\\|b');
  const tsv = '甲\t乙\n一\t二';
  const r = apply('table', tsv, 0, tsv.length, { rows: 2, cols: 2 });
  assert.equal(r.text, '| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |');
  assert.equal(selection(r), '甲');
  const more = '甲\t乙\t丙\n一\t二\t三\n1\t2\t3';
  const full = apply('table', more, 0, more.length, { rows: 2, cols: 2 });
  assert.ok(full.text.includes('| 甲 | 乙 | 丙 |'));
  assert.ok(full.text.endsWith('| 1 | 2 | 3 |'));
  const fenced = '```txt\n' + text + '\n```';
  assert.equal(tableAt(fenced, 8), null);
  assert.equal(apply('rowAbove', fenced, 9), null);
});

test('渲染和导航共享同一组源码偏移，转义点、竖线和代码内容不丢失', () => {
  const cases = [
    ['| 0\\.1 | 2\\.4\\.8 |', ['0\\.1', '2\\.4\\.8']],
    ['| a\\|b | c |', ['a\\|b', 'c']],
    ['| a\\\\| b |', ['a\\\\', 'b']],
    ['| a\\\\\\|b | c |', ['a\\\\\\|b', 'c']],
    ['| `a|b` | c |', ['`a|b`', 'c']],
    ['|`a|b\\`|c|', ['`a|b\\`','c']],
    ['|``a|b\\``|c|', ['``a|b\\``','c']],
    ['| ``a`|b`` | c |', ['``a`|b``', 'c']],
    ['| `未闭合 | c |', ['`未闭合', 'c']],
    ['| \\`a | b |', ['\\`a', 'b']],
    ['| 中文😀 |  |', ['中文😀', '']],
    ['名称 | 描述', ['名称', '描述']]
  ];
  for (const [line, expected] of cases) {
    const cells = cellsOf(line);
    assert.deepEqual(cells.map(c => c.value), expected, line);
    for (const c of cells) assert.equal(line.slice(c.from, c.to), c.value);
  }
  assert.equal(cellsOf('文字 \\| 转义'), null);
  assert.equal(cellsOf('`a|b`'), null);
});

test('行内代码和未成表的转义竖线不干扰相邻表格，修改列不拆分原文', () => {
  const table = '| 版本 | 备注 | 名称 |\n| --- | --- | --- |\n| 0\\.1 | ``a`|b`` | 甲\\|乙 |';
  const code = table.indexOf('``');
  assert.equal(tableAt(table, code).cols, 3);
  assert.equal(selection(apply('tab', table, table.indexOf('0'))), '``a`|b``');
  assert.equal(selection(apply('tab', table, code)), '甲\\|乙');
  const extra = apply('colRight', table, code);
  assert.equal(again('deleteCol', extra).text, table);
  const doc = 'a\\|b\n' + table;
  assert.equal(tableAt(doc, doc.indexOf('甲')).col, 2);
  const first = apply('shiftTab', table, table.indexOf('版本'));
  assert.equal(first.from, table.indexOf('版本'));
  assert.equal(first.from, first.to);
});

test('表格中间的分隔符样式数据行不会使后续编辑误更改表头', () => {
  const table='| 版本 | 描述 |\n| --- | ---: |\n| 0\\.1 | 初版 |\n| --- | --- |\n| 0\\.2 | 修订 |';
  const pos=table.indexOf('修订');
  assert.deepEqual(tableAt(table,pos),{row:3,col:1,rows:4,cols:2,from:0,to:table.length});
  const changed=apply('alignCenter',table,pos);
  assert.equal(changed.text,table.replace('---:',':---:'));
});

test('表格 TSV 中保留完整行内代码、反斜杠和文字竖线', () => {
  const tsv='版本\t备注\n0\\.1\t`a|b`';
  assert.equal(apply('table',tsv,0,tsv.length,{rows:2,cols:2}).text,
    '| 版本 | 备注 |\n| --- | --- |\n| 0\\.1 | `a|b` |');
});

test('链接图片用 Markdown 转义，脚注自动查重，已有 YAML 不重复创建', () => {
  assert.equal(apply('link', '链接', 0, 2, { url: 'https://test.invalid' }).text, '[链接](https://test.invalid)');
  assert.equal(apply('image', '', 0, 0, { url: 'C:\\甲 乙\\a.png', title: '图[1]' }).text, '![图\\[1\\]](<C:\\甲 乙\\a.png>)');
  assert.deepEqual(apply('link', '名称', 0, 2), { text: '[名称]()', from: 5, to: 5 });
  assert.equal(end('footnote', '甲[^1]乙').text, '甲[^1]乙[^2]\n\n[^2]: ');
  assert.equal(apply('reference', '甲', 0, 1).text, '[甲][1]\n\n[1]: ');
  const yaml = end('yaml', '标题');
  assert.deepEqual(again('yaml', yaml), yaml);
  assert.equal(yaml.text, '---\n\n---\n\n标题');
  assert.equal(apply('clear', '**甲**', 2, 3).text, '甲');
  assert.equal(end('clear', '# 甲 ~~乙~~ [链接](url)').text, '甲 乙 链接');
});

test('移动、复制及删除首尾行，确保选区和字节不丢失', () => {
  const s = '甲\n乙\n丙';
  const moved = apply('moveDown', s, 0, 3);
  assert.deepEqual(moved, { text: '丙\n甲\n乙', from: 2, to: 5 });
  assert.equal(again('moveUp', moved).text, s);
  assert.equal(apply('moveUp', s, 0), null);
  assert.equal(end('moveDown', s), null);
  assert.equal(end('duplicate', s).text, '甲\n乙\n丙\n丙');
  assert.equal(apply('deleteLine', s, 0).text, '乙\n丙');
  assert.equal(end('deleteLine', s).text, '甲\n乙');
  assert.equal(apply('deleteLine', s, 2).text, '甲\n丙');
  assert.equal(apply('unknown', s, 0), null);
  assert.equal(apply('bold', s, -1, 2), null);
});

test('选择当前格式由内向外扩展，删除单词保留其它内容', () => {
  const text = '# 前 **重点** 后';
  const first = apply('selectScope', text, 7);
  assert.equal(selection(first), '重点');
  const next = again('selectScope', first);
  assert.equal(selection(next), '**重点**');
  assert.equal(selection(again('selectScope', next)), '前 **重点** 后');
  assert.equal(selection(apply('selectScope', '[链接](example.com)', 2)), '链接');
  assert.equal(apply('deleteWord', '文档 Windows 版', 5).text, '文档  版');
  assert.equal(apply('deleteWord', '甲乙丙丁', 1, 3).text, '甲丁');
});
