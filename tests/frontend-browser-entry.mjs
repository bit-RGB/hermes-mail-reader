// Current user's entry-sync/typography/star requirements. Browser fixture only.
export async function entrySmoke(){
 const {fixture}=window.mailHarness, checks=[];
 const check=(name,ok,details={})=>{checks.push({name,ok:!!ok,...details});if(!ok)throw Error(name+JSON.stringify(details));};
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const node=label=>document.querySelector(`[aria-label="${label}"]`);
 await wait(300);
 check('entry automatically refreshes once',fixture.calls.filter(c=>c.path==='/refresh'&&c.method==='POST').length===1);
 check('top mail/manual-refresh header removed',!document.querySelector('.mr-header')&&!node('手动刷新'));
 document.body.style.fontFamily='"Microsoft YaHei", serif';document.body.style.fontSize='16px';await wait(80);
 const root=document.querySelector('.mail-reader');
 check('plugin font matches host',getComputedStyle(root).fontFamily===getComputedStyle(document.body).fontFamily&&getComputedStyle(root).fontSize===getComputedStyle(document.body).fontSize,{font:getComputedStyle(root).fontFamily,size:getComputedStyle(root).fontSize});
 check('navigation/input font matches host',['收件箱','搜索发件人或标题'].every(label=>getComputedStyle(node(label)).fontFamily===getComputedStyle(root).fontFamily));
 node('星标 100:55').click();await wait(100);const star=node('星标 100:55').querySelector('svg');
 document.documentElement.style.setProperty('--ui-accent','rgb(87, 132, 210)');await wait(30);
 check('star fill follows current host accent',getComputedStyle(star).fill==='rgb(87, 132, 210)',{fill:getComputedStyle(star).fill});
 document.documentElement.style.setProperty('--ui-accent','rgb(129, 95, 178)');await wait(30);
 check('star updates immediately on accent change',getComputedStyle(star).fill==='rgb(129, 95, 178)'&&getComputedStyle(node('星标 100:55')).backgroundColor==='rgba(0, 0, 0, 0)');
 node('打开 100:55').click();await wait(350);const frame=node('邮件正文');
 check('HTML receives host font and size',frame.srcdoc.includes('font-family:"Microsoft YaHei", serif')&&frame.srcdoc.includes('font-size:16px'));
 check('opening a message does not refresh list again',fixture.calls.filter(c=>c.path==='/refresh').length===1);
 document.body.style.fontFamily='Arial, sans-serif';await wait(120);
 check('open HTML tracks host font changes',node('邮件正文').srcdoc.includes('font-family:Arial, sans-serif'));
 check('sandbox/network protections retained',node('邮件正文').getAttribute('sandbox')===''&&node('邮件正文').srcdoc.includes("script-src 'none'")&&node('邮件正文').srcdoc.includes("connect-src 'none'"));
 document.getElementById('switch-profile').click();await wait(180);
 check('reentering valid scope refreshes once',fixture.calls.filter(c=>c.path==='/refresh').length===2);
 await wait(120);check('no polling after entry',fixture.calls.filter(c=>c.path==='/refresh').length===2);
 return {renderer:'React/Chromium; SDK/REST fixtures, not live Hermes',checks};
}
