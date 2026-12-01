// Run only against frontend-browser.html: all traffic stays in its in-memory REST fixture.
// await (await import('./frontend-browser-smoke.mjs')).smoke()
export async function smoke() {
 const {fixture}=window.mailHarness;
 const checks=[];
 const check=(name,ok)=>{checks.push({name,ok:Boolean(ok)});if(!ok)throw Error(name);};
 const wait=()=>new Promise(r=>setTimeout(r,100));
 const node=label=>document.querySelector(`[aria-label="${label}"]`);
 const click=async label=>{const el=node(label);if(!el||el.disabled)throw Error(`Unavailable ${label}`);el.click();await wait();};
 const type=async(label,value)=>{const input=node(label);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));await wait();};
 check('initial cache then one entry refresh',fixture.calls.length===3&&fixture.calls[0].path==='/account'&&fixture.calls[1].path==='/messages?view=inbox&page=1'&&fixture.calls[2].path==='/refresh'&&fixture.calls[2].method==='POST');
 check('five columns, 50 compact rows',document.querySelectorAll('th').length===5&&document.querySelectorAll('tbody tr').length===50);
 await click('选择 100:55');await click('星标 100:55');
 check('checkbox/star never open body',!fixture.calls.some(c=>c.path.endsWith('/body')));
 await click('打开 100:55');
 const iframe=node('邮件正文');
 check('HTML sandbox empty and CSP deny-all',iframe?.getAttribute('sandbox')===''&&iframe.srcdoc.includes("default-src 'none'"));
 check('HTML rendered then confirmed read',fixture.items.find(m=>m.id==='100:55').unread===false);
 await click('详情标为未读');await wait();
 check('manual unread remains unread',fixture.items.find(m=>m.id==='100:55').unread===true);
 check('no automatic attachment downloads',fixture.downloads.length===0);
 await click('下载附件 attachment-1');
 check('download exact backend path/name',fixture.downloads.length===1&&fixture.downloads[0].path==='C:/fixture/接口确认清单.pdf'&&fixture.downloads[0].name==='接口确认清单.pdf');
 const listScroll=node('邮件列表滚动区');listScroll.scrollTop=listScroll.scrollHeight;listScroll.dispatchEvent(new Event('scroll'));await wait();
 check('scroll continuation appends all 56 rows without closing reader',fixture.calls.at(-1).path==='/messages?view=inbox&page=2&remote=true'&&document.querySelectorAll('tbody tr').length===56&&Boolean(node('邮件正文')));
 document.getElementById('offline').click();document.getElementById('switch-profile').click();await wait();
 check('offline entry refresh keeps cache and reports failure',document.querySelectorAll('tbody tr').length===50&&document.body.innerText.includes('离线'));
 document.getElementById('offline').click();
 await type('搜索发件人或标题','设备');document.querySelector('form').requestSubmit();await wait();
 check('server search encoded and all fixture matches',fixture.calls.at(-1).path==='/search?q=%E8%AE%BE%E5%A4%87&page=1'&&document.querySelectorAll('tbody tr').length===14&&[...document.querySelectorAll('tbody tr')].every(r=>r.innerText.includes('设备')));
 await click('账号设置');await type('邮箱授权码','synthetic-browser-secret');
 document.getElementById('switch-profile').click();await wait();await click('账号设置');
 check('scope switch clears detail and password',!document.querySelector('iframe')&&!document.querySelector('pre')&&node('邮箱授权码').value==='');
 await click('关闭设置');
 return {renderer:'React 19.2.0 + browser DOM; SDK/REST fixtures',checks,calls:fixture.calls,downloads:fixture.downloads};
}
