// Native layout checks against the isolated fixture mailbox only.
export async function scrollResizeSmoke(){
 const checks=[];const check=(name,ok,details={})=>{checks.push({name,ok:!!ok,...details});if(!ok)throw Error(name+': '+JSON.stringify(details));};
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const node=label=>document.querySelector(`[aria-label="${label}"]`);
 const width=el=>el.getBoundingClientRect().width;
 const {fixture}=window.mailHarness;
 await wait(300);
 check('no page footer or previous/next buttons',!document.querySelector('.mr-pagination')&&!node('上一页')&&!node('下一页')&&!/共 \d+ 封|第 \d+ \/ \d+ 页/.test(document.body.innerText));
 const scroll=node('邮件列表滚动区'),th=document.querySelector('th');
 const initialTop=th.getBoundingClientRect().top;
 scroll.scrollTop=300;scroll.dispatchEvent(new Event('scroll'));await wait(100);
 check('header remains fixed while rows scroll',Math.abs(th.getBoundingClientRect().top-initialTop)<2&&document.querySelector('tbody tr').getBoundingClientRect().bottom<th.getBoundingClientRect().bottom,{scrollTop:scroll.scrollTop,headerTop:th.getBoundingClientRect().top});
 check('light header background is opaque host surface',getComputedStyle(th).backgroundColor===getComputedStyle(document.body).backgroundColor&&getComputedStyle(th).backgroundColor==='rgb(250, 250, 250)',{background:getComputedStyle(th).backgroundColor});
 document.getElementById('switch-theme').click();await wait(100);
 check('scrolled header updates to opaque dark theme',getComputedStyle(th).backgroundColor===getComputedStyle(document.body).backgroundColor&&getComputedStyle(th).backgroundColor==='rgb(30, 30, 34)',{background:getComputedStyle(th).backgroundColor});
 scroll.scrollTop=0;node('打开 100:55').click();await wait(350);
 check('reader has a keyboard-focusable vertical divider',node('调整详情宽度').getAttribute('role')==='separator'&&node('调整详情宽度').tabIndex===0&&node('调整详情宽度').getAttribute('aria-orientation')==='vertical');
 scroll.scrollTop=scroll.scrollHeight;scroll.dispatchEvent(new Event('scroll'));await wait(160);
 check('scroll continuation retains 50 original plus 6 next messages',document.querySelectorAll('tbody tr').length===56&&fixture.calls.some(c=>c.path==='/messages?view=inbox&page=2&remote=true'));
 check('continuation keeps selected HTML body and reader open',node('邮件详情').getAttribute('aria-hidden')==='false'&&Boolean(node('邮件正文'))&&node('打开 100:55').getAttribute('data-selected')==='true');
 const calls=fixture.calls.length;scroll.dispatchEvent(new Event('scroll'));await wait(100);
 check('end does not repeatedly request another page',fixture.calls.length===calls);
 const measure=()=>({reader:width(node('邮件详情')),list:width(document.querySelector('.mr-list')),ratio:Number(node('调整详情宽度').getAttribute('aria-valuenow')),frame:width(node('邮件正文')),callCount:fixture.calls.length,rows:document.querySelectorAll('tbody tr').length});
 const before=measure();
 window.mailResizeProof={checks,before,measure,check,async finish(){
  await wait(260); // Let the final pointer-up commit/any resumed transition settle.
  const after=measure();check('native pointer drag widens reader and narrows list',after.reader>before.reader+60&&after.list<before.list-60,{before,after});
  check('drag preserves body dimensions, rows and REST activity',after.frame>200&&after.rows===56&&after.callCount===before.callCount,{after});
  const divider=node('调整详情宽度');divider.focus();divider.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await wait(260);
  check('keyboard nudges divider without fetching',measure().reader<after.reader&&fixture.calls.length===calls,{afterKeyboard:measure()});
  node('关闭详情').click();await wait(260);check('close still releases full list width',width(node('邮件详情'))<1&&!node('调整详情宽度')&&!node('邮件正文'));
  node('打开 100:55').click();await wait(300);check('reopen retains adjusted reader share',measure().ratio===after.ratio-2||measure().ratio===after.ratio-3,{beforeClose:after.ratio,reopened:measure().ratio});
  return {renderer:'Chromium + React; SDK/REST fixtures, native CDP pointer drag',checks};
 }};
 return {checks,readyForNativeDrag:true,before};
}
