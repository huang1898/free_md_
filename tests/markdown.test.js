'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
global.window=global;
global.Commands=require('../web/commands.js');
global.Enrich=require('../web/enrich.js');
require('../web/markdown.js');
const render=(s,pos=-1)=>Markdown.render(s,{pos,media:'https://local/',remote:false});
const visible=html=>html.replace(/<span [^>]*class="syntax[^"]*">[^<]*<\/span>/g,'').replace(/<[^>]+>/g,'')
  .replace(/&(lt|gt|amp|quot|#39);/g,(_,c)=>({lt:'<',gt:'>',amp:'&',quot:'"','#39':"'"})[c]);
const preview=s=>visible(render(s).blocks.join(''));
const sample='|版本|描述|时间|\n|---|---|---|\n|0\\.1|2\\.4\\.8 与 play\\_speed|2024/8/12|\n|0.2|HEAD\\+CMD|2025/03/05|';
test('ordinary and escaped decimal notation display identically even with the caret inside a cell',()=>{
  for(const pos of [-1,sample.indexOf('\\.'),sample.indexOf('.')+1]) {
    const html=render(sample,pos).blocks[0];
    const body=[...html.matchAll(/<td [^>]*>(.*?)<\/td>/g)].map(m=>visible(m[1]));
    assert.deepEqual(body,['0.1','2.4.8 与 play_speed','2024/8/12','0.2','HEAD+CMD','2025/03/05']);
    assert(!html.includes('syntax shown'));
    assert(html.includes('data-i="'+sample.indexOf('\\.')+'" class="syntax escape"'));
  }
});
test('all ASCII punctuation, repeated escapes, non-punctuation and Windows paths',()=>{
  for(let n=33;n<=126;n++){
    const ch=String.fromCharCode(n);
    if(!/[a-z\d]/i.test(ch)) assert.equal(preview('a\\'+ch+'b'),'a'+ch+'b');
  }
  assert.equal(preview('0\\\\.1 与 0\\\\\\.2'),'0\\.1 与 0\\.2');
  assert.equal(preview('D:\\data\\file.md \\1 \\中文 \\n'),'D:\\data\\file.md \\1 \\中文 \\n');
  assert.equal(preview('D:\\work\\.config\\app.md'),'D:\\work\\.config\\app.md');
  assert.equal(preview('\\\\server\\folder\\file.md'),'\\\\server\\folder\\file.md');
  assert.equal(preview('a\\*b\\*c'), 'a*b*c');
  assert.equal(preview('**0\\.2**'), '0.2');
  assert.equal(preview('version:\\.1'), 'version:.1');
  assert.equal(preview('*a\\*b*'), 'a*b');
  assert.equal(preview('_a\\_b_'), 'a_b');
  assert.equal(preview('**a\\**b**'), 'a**b');
  assert.equal(preview('**a\\\\**'), 'a\\');
});
test('decorated cells keep their range and distinguish compact dates from ordinary text',()=>{
  const html=render(sample).blocks[0];
  const marked=Array.from(html.matchAll(/<td [^>]*class="numeric"[^>]*>(.*?)<\/td>/g),m=>visible(m[1]));
  assert.deepEqual(marked,['0.1','2024/8/12','0.2','2025/03/05']);
});
test('inline and fenced code, math and image paths keep literal input',()=>{
  assert.equal(preview('`0\\.1`'),'0\\.1');
  assert.equal(preview('``a`b\\.0``'),'a`b\\.0');
  assert.equal(preview('```txt\n0\\.1\n```'),'0\\.1');
  assert.match(render('\\(\\frac{1}{2}\\)').blocks[0],/<math/);
  assert.match(render('![图](D:\\file\\.assets\\cover.png)').blocks[0],/D:\\file\\\.assets\\cover\.png/);
});
test('outline and table of contents preserve literal punctuation and underscores',()=>{
  const t='# 2\\.4\\.8 play\\_speed pd_filter_alpha\n\n[TOC]';
  const r=render(t);
  assert.equal(r.headings[0].title,'2.4.8 play_speed pd_filter_alpha');
  assert.equal(visible(r.blocks.at(-1)),r.headings[0].title);
});
test('preview cell offsets and editor table ranges agree',()=>{
  for(const row of ['|a\\|b|c|','|a\\\\|b|','|``a|b``|c|','|`unclosed|b|','||b|','|中文🙂|0\\.1|']) {
    const head='| a | b |\n| --- | --- |\n',t=head+row,html=render(t).blocks[0];
    const cells=[...html.matchAll(/<td data-at="(\d+)" data-end="(\d+)"/g)].map(m=>[+m[1]-head.length,+m[2]-head.length]);
    assert.deepEqual(cells,Commands.cellsOf(row).map(c=>[c.from,c.to]),row);
  }
  assert(!render('|a|b|\n|---|\n|one|two|').blocks.join('').includes('<table>'));
});
test('unclosed and longer closing fences keep prose inside literal code',()=>{
  for(const tail of ['','\n````']) {
    const html=render('```txt\n# title\n0\\.1 **literal**'+tail).blocks.join('');
    assert(!html.includes('<strong>')&&!html.includes('<h1'));
    assert(visible(html).includes('0\\.1 **literal**'));
  }
});
