// Real browser layout/interaction checks; fixture mailbox only, never real credentials.
export async function visualSmoke(){
 const checks=[];const check=(name,ok,details={})=>{checks.push({name,ok:!!ok,...details});if(!ok)throw Error(name+': '+JSON.stringify(details));};
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const node=label=>document.querySelector(`[aria-label="${label}"]`);
 const width=el=>el.getBoundingClientRect().width;
 const click=async label=>{const el=node(label);if(!el||el.disabled)throw Error('Unavailable '+label);el.click();await wait(260);};
 const pane=node('邮件详情'),list=document.querySelector('.mr-list');
 await wait(260); // Let viewport/media-query grid transitions settle before baseline measurements.
 check('initial detail collapsed',width(pane)<1,{width:width(pane)});
 const fullList=width(list);
 check('all nav entries have SVG icons',['收件箱','未读','星标'].every(label=>node(label)?.querySelector('svg')));
 check('only inbox selected',['收件箱','未读','星标'].filter(label=>node(label).getAttribute('aria-pressed')==='true').join()==='收件箱');
 check('obsolete batch buttons absent',['批量标为已读','批量标为未读','批量加星','批量取消星标'].every(label=>!node(label)));
 const initialStar=node('星标 100:55');
 check('star has no box fill/border',getComputedStyle(initialStar).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(initialStar).borderTopWidth==='0px');
 await click('星标 100:55');
 check('confirmed star still has no box fill',getComputedStyle(initialStar).backgroundColor==='rgba(0, 0, 0, 0)'&&initialStar.getAttribute('aria-pressed')==='true');
 node('打开 100:55').click();await wait(55);const during=width(pane);await wait(240);const openWidth=width(pane);
 check('right detail expands with intermediate width',during>0&&during<openWidth&&openWidth>180,{during,openWidth});
 check('opened list is narrower',width(list)<fullList,{before:fullList,after:width(list)});
 check('detail close and metadata present',!!node('关闭详情')&&pane.innerText.includes('收件人')&&!!document.querySelector('.mr-avatar'));
 document.getElementById('switch-theme').click();await wait(80);
 const rootColor=getComputedStyle(document.querySelector('.mail-reader')).color;
 check('dark theme follows host foreground',rootColor===getComputedStyle(document.body).color,{color:rootColor});
 const iframe=node('邮件正文');
 check('HTML still sandboxed and deny-all CSP',iframe?.getAttribute('sandbox')===''&&iframe.srcdoc.includes("default-src 'none'"));
 check('HTML theme colors follow dark host',iframe.srcdoc.includes('color:rgb(232, 232, 236)')&&iframe.srcdoc.includes('background:rgb(30, 30, 34)')&&/style-src 'nonce-[a-f0-9]{32}'/.test(iframe.srcdoc));
 node('关闭详情').click();await wait(50);const closing=width(pane);await wait(260);
 check('close animates then releases layout',closing>0&&closing<openWidth&&width(pane)<1&&Math.abs(width(list)-fullList)<2,{closing,closed:width(pane),openWidth,fullList,listNow:width(list)});
 check('closed detail inert and private content removed',pane.inert&&!pane.querySelector('iframe')&&!pane.querySelector('pre'));
 await click('打开 100:54');pane.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await wait(260);
 check('Escape closes detail',width(pane)<1);
 await click('未读');check('nav selection follows click',node('未读').getAttribute('aria-pressed')==='true'&&node('收件箱').getAttribute('aria-pressed')==='false');
 await click('收件箱');document.getElementById('switch-theme').click();await wait(40);
 return {renderer:'React + Chromium layout; SDK/REST fixtures (not Hermes live SDK)',checks};
}
