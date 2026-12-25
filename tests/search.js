// Exercise the real worker, renderer and WebView2 paint surface in an isolated profile.
window.smoke=async function({s,editor,run,call,$}) {
  const results=[], pause=ms=>new Promise(r=>setTimeout(r,ms));
  const original=s.text, term='静音', field=$('find'), counter=$('matches');
  const ranges=name=>Array.from(CSS.highlights.get(name)||[]);
  const current=()=>ranges('find-current');
  const others=()=>ranges('find-match');
  function check(label,condition) {
    if(!condition) throw Error(label+' failed ('+counter.textContent+', '+current().length+' active, '+others().length+' others)');
    results.push(label);
  }
  async function wait(label,fn) {
    for(let i=0;i<100&&!fn();i++) await pause(35);
    check(label,fn());
  }
  function type(value) {
    field.value=value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function key(key,shiftKey=false) {
    field.dispatchEvent(new KeyboardEvent('keydown',{key,shiftKey,bubbles:true,cancelable:true}));
  }
  function visible() {
    const rect=current()[0]?.getBoundingClientRect();
    const view=$(s.source?'source':'scroll').getBoundingClientRect();
    return rect?.width>0 && rect.top>=view.top && rect.bottom<=view.bottom && rect.left>=view.left && rect.right<=view.right;
  }
  async function snap(name) {
    await document.fonts.ready;await pause(130);await call('snapshot',{name});
  }
  if(original.split(term).length!==10) {
    const lines=['### 2\\.1\\.3 设置静音','正文静音','**静音模式**','- `静音`','静音到音响、静音到耳机',
      '> 静音','```json\n{"mode":"静音"}\n```','|功能|说明|\n|---|---|\n|开关|是否静音。|'];
    editor.apply({text:lines.join('\n\n'+'一段文字\n\n'.repeat(18)),from:0,to:0});
  }
  const baseline=s.text, offsets=Array.from(baseline.matchAll(/静音/g),m=>m.index);
  await run('find');type(term);
  await wait('首个匹配',()=>counter.textContent==='1 / 9');
  await snap('window');
  check('搜索框保持焦点',document.activeElement===field);
  check('当前匹配高亮',current().length===1 && current()[0].toString()===term && visible());
  check('其余匹配高亮',others().length===8 && others().every(r=>r.toString()===term));
  const originalRange=current()[0];
  for(let i=1;i<9;i++) {
    if(i===1) $('findbar').querySelector('[data-act=findNext]').click();
    else key('Enter');
    await wait('定位第 '+(i+1)+' 处',()=>counter.textContent===(i+1)+' / 9' && s.from===offsets[i]);
    check('可见且保留焦点 '+(i+1),visible() && current()[0].toString()===term && document.activeElement===field);
    if(i===1) check('翻页复用原文高亮',others().includes(originalRange));
    if(i===4) await snap('table');
  }
  key('F3');await wait('从末尾绕回开头',()=>s.from===offsets[0]);
  key('Enter');key('Enter');key('Enter');
  await wait('连续按三次 Enter',()=>s.from===offsets[3] && counter.textContent==='4 / 9');
  key('Enter',true);key('Enter',true);key('Enter',true);
  await wait('连续反向查找',()=>s.from===offsets[0]);
  key('Enter',true);await wait('从开头回到末尾',()=>s.from===offsets[8]);
  await run('source');
  await wait('源码视图高亮',()=>current()[0]?.startContainer && $('paint').contains(current()[0].startContainer) && visible());
  field.focus();key('F3',true);
  await wait('源码跳转',()=>s.from===offsets[7] && current()[0]?.toString()===term && visible());
  await snap('source');
  await run('source');
  await wait('返回正文仍高亮',()=>current()[0]?.startContainer && $('write').contains(current()[0].startContainer) && visible());
  check('切换与查找没有改写内容',s.text===baseline);
  field.focus();type('找不到的短语987654321');
  await wait('无结果清除高亮',()=>counter.textContent==='0 / 0' && !current().length && !others().length);
  type('');await wait('清空计数',()=>counter.textContent==='');
  type(term);await wait('再次查找',()=>current().length>0);
  key('Escape');
  check('关闭清除高亮',$('findbar').hidden && !current().length && !others().length);
  const sample='### 静音测试\n\n**静音**，静音\n\n|操作|说明|\n|---|---|\n|开关|静音|\n\n```json\n{"静音":true}\n```';
  editor.apply({text:sample,from:0,to:0});
  await run('theme','Night');await run('replace');type(term);
  await wait('深色主题标题、加粗、表格、代码',()=>current().length===1 && others().length===4);
  await snap('guide');
  const second=sample.indexOf(term,sample.indexOf(term)+1);
  editor.jump(second,second+term.length);
  check('手选第二处同步计数和高亮',counter.textContent==='2 / 5' && current()[0].startContainer.parentElement.closest('strong'));
  editor.jump(0);
  check('选区移开后清除当前色',counter.textContent==='0 / 5' && !current().length && others().length===5);
  editor.jump(sample.indexOf(term),sample.indexOf(term)+term.length);
  field.focus();
  $('replacement').value='有声';$('replaceOne').click();
  await wait('替换后更新',()=>counter.textContent==='1 / 4' && current().length===1 && others().length===3);
  $('replaceAll').click();
  await wait('全部替换清除标记',()=>counter.textContent==='0 / 0' && !current().length && !others().length);
  await run('undo');await wait('撤销后重建标记',()=>current().length+others().length===4);
  field.focus();type('静[音]');$('regex').click();
  await wait('正则匹配',()=>current().length===1 && others().length===3);
  type('[');await wait('正则错误清除标记',()=>field.getAttribute('aria-invalid')==='true' && !current().length && !others().length);
  $('hideFind').click();
  check('关闭后回到编辑器',document.activeElement===$('write'));
  const hidden='[说明](./private-file.md)\n\n```js\nconst mode = "mute";\n```';
  editor.apply({text:hidden,from:0,to:0});
  await run('find');$('regex').click();type('private-file');
  await wait('隐藏地址提供源码入口',()=>counter.textContent==='1 / 1' && $('findSource') && !$('findSource').hidden);
  $('findSource').click();
  await wait('进入源码定位地址',()=>s.source && visible() && current()[0].toString()==='private-file' && $('findSource').hidden);
  await run('source');field.focus();type('mode = "mute"');
  await wait('跨代码高亮节点的完整匹配',()=>current().map(r=>r.toString()).join('')==='mode = "mute"');
  Find.close();
  check('高亮不污染文本或导出',s.text===hidden && !Exporter.copy(hidden,s,'copyHtml').includes('find-current'));
  const longLine='```txt\n'+'a'.repeat(280)+'静音\n```';
  editor.apply({text:longLine,from:0,to:0});
  await run('find');type(term);
  await wait('横向滚动代码块显示结果',()=>current()[0]?.toString()===term && visible() && $('write').querySelector('pre').scrollLeft>0);
  Find.close();
  const many='静音 '.repeat(5001);
  editor.apply({text:many,from:0,to:0});
  await run('findPrev');
  await wait('超过 5000 处仍能定位最后一处',()=>counter.textContent==='5001 / 5001' && current()[0]?.toString()===term && visible());
  check('超量匹配仍保持上限和完整计数',others().length===5000 && field.getAttribute('aria-invalid')==='false');
  Find.close();
  await call('report',{data:JSON.stringify({results})});
};
