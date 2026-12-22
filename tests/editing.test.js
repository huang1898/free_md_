'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');

const browser = [process.env.CHROME_BIN,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/chromium','/usr/bin/google-chrome'].find(p => p && fs.existsSync(p));

function exercise() {
  window.Side = {outline() {}};
  const state = {text:'', headings:[], media:'', readonly:false};
  const editor = createEditor({state, changed(){}, selected(){}, run(){}, toast(){}});
  const rich = document.getElementById('write'), source = document.getElementById('source');
  const check = (label, expected) => {
    if (state.text !== expected) throw Error(label + ': ' + JSON.stringify(state.text));
  };
  const key = (code, opts={}) => (state.source ? source : rich).dispatchEvent(new KeyboardEvent('keydown',
    {key:code,code,bubbles:true,cancelable:true,...opts}));
  const type = (data,inputType='insertText',range) => {
    const e = new InputEvent('beforeinput',{data,inputType,bubbles:true,cancelable:true});
    if (range) Object.defineProperty(e,'getTargetRanges',{value:()=>[range]});
    (state.source ? source : rich).dispatchEvent(e);
  };
  const ime = data => {
    const el = state.source ? source : rich;
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data}));
  };
  const cases = [];
  function scenario(label,text,fn) {
    try {
      if (state.source) editor.mode(false);
      state.text=text;
      editor.reset();
      fn(text);
      cases.push([label,true]);
    } catch (e) {cases.push([label,false,e.message]);}
  }
  const table='|版本|备注|\n|---|---|\n|0\\.1|协议|';
  scenario('相同表格内移动光标无需重新解析全文',table,t=>{
    editor.jump(t.indexOf('0'));
    const render=Markdown.render;
    let calls=0;
    Markdown.render=(...args)=>{calls++;return render(...args);};
    try {
      editor.jump(t.indexOf('协议'));
      if(calls!==0) throw Error('移动光标重新解析了全文');
      type('新');check('编辑后刷新',t.replace('协议','新协议'));
      if(calls===0 || !rich.innerText.includes('新协议')) throw Error('内容变化后未刷新');
    } finally { Markdown.render=render; }
  });
  scenario('表格边界',table,t=>{
    editor.jump(t.indexOf('0'));
    type(null,'deleteContentBackward');check('退格保护左侧分隔符',t);
    editor.jump(t.indexOf('|协议'));
    type(null,'deleteContentForward');check('删除保护右侧分隔符',t);
  });
  scenario('表格内换行与撤销',table,t=>{
    editor.jump(t.indexOf('协')+1);
    key('Enter',{shiftKey:true});check('软换行',t.replace('协议','协<br>议'));
    key('KeyZ',{ctrlKey:true});check('撤销',t);
    editor.mode(true);key('Enter',{shiftKey:true});check('源码保留换行',t.replace('协议','协\n议'));
  });
  scenario('表格内输入文字',table,t=>{
    editor.jump(t.indexOf('协议'));
    type('甲|乙');check('文字竖线',t.replace('协议','甲\\|乙协议'));
    editor.command('undo');check('撤销',t);
    type('`a|b`');check('代码竖线',t.replace('协议','`a|b`协议'));
  });
  scenario('反向删除转义字符',table,t=>{
    editor.jump(t.indexOf('.1')+1);
    type(null,'deleteContentBackward');check('删除点号及转义前缀',t.replace('0\\.1','01'));
    editor.command('undo');check('撤销',t);
  });
  scenario('表格软换行删除保留源码',table.replace('协议','协<br>议'),t=>{
    editor.jump(t.indexOf('议'));
    type(null,'deleteContentBackward');check('删除整段软换行',table);
    editor.command('undo');check('回退后原文一致',t);
    editor.jump(t.indexOf('<br>'));
    type(null,'deleteContentForward');check('正向删除软换行',table);
  });
  scenario('表格中全选粘贴完整文档',table,t=>{
    key('KeyA',{ctrlKey:true});type(t+'\n\n新行');
    check('保留表格结构和段落分隔符',t+'\n\n新行');
  });
  scenario('紧凑表格的单元格末尾反斜杠',table,t=>{
    const end=t.indexOf('|协议');
    editor.jump(end);type('\\');
    check('输入时保护右侧竖线',t.slice(0,end)+'\\ '+t.slice(end));
    if (state.pos!==end+1) throw Error('补空格后光标越界');
    type('.');check('可继续输入转义句点',t.slice(0,end)+'\\. '+t.slice(end));
    editor.command('undo');
    editor.command('undo');
    check('撤销恢复原文',t);
    editor.jump(end);editor.replace('abc\\\\');
    check('双反斜杠不添加冗余空格',t.slice(0,end)+'abc\\\\'+t.slice(end));
  });
  scenario('删除末尾字符后保护分隔符',table.replace('协议','路径\\x'),t=>{
    editor.jump(t.indexOf('x')+1);type(null,'deleteContentBackward');
    check('删除末尾字符',t.replace('\\x','\\ '));
  });
  scenario('含表格的代码块和反斜杠', '```md\n'+table+'\n```',t=>{
    editor.jump(t.indexOf('.1')+1);
    type(null,'deleteContentBackward');check('代码块保留路径分隔符',t.replace('0\\.1','0\\1'));
    editor.command('undo');
    editor.jump(t.indexOf('协议'));type('|');check('代码块保留文字竖线',t.replace('协议','|协议'));
  });
  scenario('正向删除转义字符',table,t=>{
    editor.jump(t.indexOf('\\.'));
    type(null,'deleteContentForward');check('删除转义标点',t.replace('0\\.1','01'));
    editor.command('undo');editor.mode(true);
    type(null,'deleteContentForward');check('源码只删除反斜杠',t.replace('0\\.1','0.1'));
  });
  scenario('选中可见的句点',table,t=>{
    const dot=rich.querySelector('.escape')?.nextElementSibling?.firstChild;
    if (!dot) throw Error('未识别转义标记');
    getSelection().setBaseAndExtent(dot,0,dot,1);
    type('，');check('替换',t.replace('0\\.1','0，1'));
  });
  scenario('全选后组合输入、取消、撤销和重做','# 标题\n\n'+table,t=>{
    key('KeyA',{ctrlKey:true});ime('');check('取消',t);
    key('KeyA',{ctrlKey:true});ime('中文');check('提交','中文');
    key('KeyZ',{ctrlKey:true});check('撤销',t);
    key('KeyY',{ctrlKey:true});check('重做','中文');
    key('KeyZ',{ctrlKey:true});editor.mode(true);
    key('KeyA',{ctrlKey:true});ime('源码');check('源码提交','源码');
    editor.command('undo');check('源码撤销',t);
    type('清空');check('替换撤销后的全选','清空');
    if (editor.canRedo) throw Error('编辑分支未清空重做');
  });
  scenario('拼写检查替换范围','teh word',t=>{
    editor.jump(t.length);
    const node=rich.querySelector('[data-i]').firstChild;
    type('the','insertReplacementText',{startContainer:node,endContainer:node,startOffset:0,endOffset:3});
    check('只替换目标单词','the word');
    editor.command('undo');check('撤销',t);
  });
  document.body.replaceChildren(Object.assign(document.createElement('pre'),{id:'out',textContent:JSON.stringify(cases)}));
}

test('浏览器中表格、选区、组合输入与撤销保留 Markdown 原文', {skip: !browser && '请设置 CHROME_BIN'}, () => {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'freemd-editing-'));
  try {
    const page=path.join(tmp,'editor.html');
    const scripts=['enrich','commands','markdown','editing'].map(name=>{
      fs.copyFileSync(path.resolve(__dirname,'../web/'+name+'.js'),path.join(tmp,name+'.js'));
      return '<script src="'+name+'.js"></script>';
    });
    fs.writeFileSync(page,'<meta charset="utf-8"><style>.syntax:not(.shown){display:none}</style>'+
      '<div id="scroll"><article id="write" contenteditable="true"></article></div>'+
      '<div hidden><pre id="paint"></pre><textarea id="source"></textarea></div>'+
      scripts.join('')+'<script>('+exercise.toString()+')()</script>');
    const result=spawnSync(browser,['--headless','--disable-background-networking','--no-first-run',
      '--no-default-browser-check','--user-data-dir='+path.join(tmp,'profile'),'--dump-dom',pathToFileURL(page).href],
      {encoding:'utf8',windowsHide:true,timeout:30000});
    assert.equal(result.status,0,result.error?.message||result.stderr);
    const output=result.stdout.match(/<pre id="out">([^<]*)<\/pre>/)?.[1];
    assert.ok(output,result.stderr||'没有测试输出');
    const cases=JSON.parse(output.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&'));
    assert.deepEqual(cases.filter(([,passed])=>!passed),[]);
    assert.equal(cases.length,14);
  } finally {
    fs.rmSync(tmp,{force:true,recursive:true,maxRetries:3,retryDelay:100});
  }
});
