'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the worker's actual message handler, including its error replies.
const script = fs.readFileSync(path.join(__dirname, '../web/find.js'), 'utf8');
function search(text, term, options = {}) {
  let result;
  const self = { postMessage(value) { result = structuredClone(value); } };
  vm.runInNewContext(script, {self}, {filename:'find.js'});
  self.onmessage({data:{text,term,from:0,to:0,mode:'initial',replacement:'',...options}});
  assert.ok(result);
  return result;
}

test('查找九处静音，标题、强调、表格和代码都按原文 UTF-16 位置计数', () => {
  const lines = ['### 2\\.1\\.3 设置静音','🔉 **静音**','|状态|静音|','- 静音/静音',
    '~~~json','{"静音":true}','~~~','取消静音','静音模式','静音'];
  const text = lines.join('\n');
  const expected = [];
  for (let i=text.indexOf('静音');i>=0;i=text.indexOf('静音',i+2)) expected.push(i,i+2);
  const first = search(text,'静音');
  assert.equal(first.count,9);
  assert.deepEqual(first.hit,{from:expected[0],to:expected[1],index:1});
  assert.deepEqual(Array.from(first.ranges),expected);
  const last = search(text,'静音',{...first.hit,mode:'prev'});
  assert.deepEqual(last.hit,{from:expected.at(-2),to:expected.at(-1),index:9});
  const wrapped = search(text,'静音',{...last.hit,mode:'next'});
  assert.deepEqual(wrapped.hit,first.hit);
  assert.deepEqual(Array.from(wrapped.ranges),expected);
  const selected = search(text,'静音',{mode:'count',from:expected[8],to:expected[9]});
  assert.deepEqual(selected.hit,{from:expected[8],to:expected[9],index:5});
  assert.deepEqual(Array.from(selected.ranges),expected);
});

test('区分字面标点、正则表达式、大小写和无匹配', () => {
  const text = 'MUTE.1 mute.2 mute.1 MUTE!1';
  assert.deepEqual(Array.from(search(text,'mute.1').ranges),[0,6,14,20]);
  assert.deepEqual(Array.from(search(text,'mute.1',{exactCase:true}).ranges),[14,20]);
  assert.deepEqual(Array.from(search(text,'mute.\\d',{regex:true}).ranges),[0,6,7,13,14,20,21,27]);
  const noMatch = search(text,'静音');
  assert.equal(noMatch.count,0);
  assert.ok(!noMatch.hit);
  assert.deepEqual(Array.from(noMatch.ranges),[]);
  assert.ok(search(text,'[',{regex:true}).error);
});

test('替换后重新查找得到新范围，捕获组内容与位置正确', () => {
  const text = '静音-1 静音-2 静音-3';
  const first = search(text,'静音',{from:0,to:2,mode:'one',replacement:'关闭声音'});
  assert.deepEqual(first.edit,{text:'关闭声音-1 静音-2 静音-3',from:4,to:4});
  const more = search(first.edit.text,'静音',{from:first.edit.from,to:first.edit.to});
  assert.deepEqual(more.hit,{from:7,to:9,index:1});
  assert.deepEqual(Array.from(more.ranges),[7,9,12,14]);
  const all = search(text,'静音-(?<id>\\d+)',{regex:true,mode:'all',replacement:'MUTE:$<id>'});
  assert.equal(all.count,3);
  assert.equal(all.edit.text,'MUTE:1 MUTE:2 MUTE:3');
  assert.deepEqual(Array.from(search(all.edit.text,'静音').ranges),[]);
});

test('零宽匹配可循环跳转，不绘制空范围，不截断代理对', () => {
  const text='🔇静音 🔇静音';
  const options={regex:true,mode:'next'};
  const result=search(text,'(?=🔇)',options);
  assert.equal(result.count,2);
  assert.deepEqual(result.hit,{from:5,to:5,index:2});
  assert.deepEqual(Array.from(result.ranges),[]);
  const wrap=search(text,'(?=🔇)',{...options,from:5,to:5});
  assert.deepEqual(wrap.hit,{from:0,to:0,index:1});
  const mixed=search(text,'(?=🔇)|静音',{regex:true});
  assert.equal(mixed.count,4);
  assert.deepEqual(Array.from(mixed.ranges),[2,4,7,9]);
});

test('大量命中时限制高亮范围数量，计数和当前项仍覆盖全文', () => {
  const text='静音 '.repeat(6201);
  const result=search(text,'静音',{mode:'prev'});
  assert.equal(result.count,6201);
  assert.deepEqual(result.hit,{from:18600,to:18602,index:6201});
  assert.equal(result.ranges.length,10000);
  for(let i=0;i<result.ranges.length;i+=2) {
    assert.equal(text.slice(result.ranges[i],result.ranges[i+1]),'静音');
    if (i) assert.ok(result.ranges[i-1]<=result.ranges[i]);
  }
});
