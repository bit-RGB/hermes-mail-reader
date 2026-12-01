// Real React/Chromium integration. All SDK/REST data below are synthetic fixtures.
import {ctx,host,switchEpoch,fixture} from './frontend-browser-sdk.mjs';
export async function accountsSmoke(){
 const checks=[],calls=[],A='aaaaaaaaaaaaaaaa',B='bbbbbbbbbbbbbbbb',C='cccccccccccccccc';
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const node=label=>document.querySelector(`[aria-label="${label}"]`);
 const check=(name,ok,detail={})=>{checks.push({name,ok:!!ok,...detail});if(!ok)throw Error(name+' '+JSON.stringify(detail));};
 const accounts=[{id:A,email:'first-fixture@163.com',provider:'163'},{id:B,email:'second-fixture@126.com',provider:'126'}];
 const rows=id=>Array.from({length:12},(_,i)=>({id:id+':77:'+(12-i),uid:12-i,sender:'Teknium',address:'sender@example.test',subject:`${id} · fixture ${12-i}`,date:'2026-10-29T08:00:00Z',unread:true,starred:false}));
 const cache=new Map([[A,rows(A)],[B,rows(B)]]);let active=A,offline=false;
 const meta=()=>({configured:true,...accounts.find(x=>x.id===active),accounts:accounts.map(x=>({...x})),cache_notice:'Synthetic fixture only; not a provider integration test.'});
 const listing=()=>({items:(cache.get(active)||[]).map(x=>({...x})),total:(cache.get(active)||[]).length,page:1,page_size:50,counts:{inbox:12,unread:12,starred:0},last_refresh:null});
 ctx.rest=async(path,opts={})=>{
  const url=new URL(path,'https://fixture.invalid'),route=url.pathname,scope=opts.method==='POST'?opts.body?.account_id:url.searchParams.get('account_id');
  calls.push({path,method:opts.method||'GET',account_id:scope||null});
  if(route==='/account'||(route==='/accounts'&&!opts.method))return meta();
  if(route==='/accounts/select'){if(!accounts.some(x=>x.id===opts.body.account_id))throw Error('Unknown fixture account');active=opts.body.account_id;return meta();}
  if(route==='/accounts'){if(accounts.some(x=>x.email===opts.body.email))throw {detail:{message:'该账号已添加'}};accounts.push({id:C,email:opts.body.email,provider:'163'});cache.set(C,[]);return meta();}
  if(scope!==active)throw Error('Unscoped or cross-account fixture request');
  if(route==='/refresh'){if(offline)throw {detail:{message:'模拟离线'}};if(!cache.get(active)?.length)cache.set(active,rows(active));return listing();}
  if(route==='/messages'||route==='/search')return listing();
  if(route==='/flags')return {results:opts.body.ids.map(id=>{const m=cache.get(active).find(x=>x.id===id);if(!m)return {id,ok:false,error:{message:'stale fixture id'}};if(opts.body.flag==='seen')m.unread=!opts.body.value;else m.starred=opts.body.value;return {id,ok:true,unread:m.unread,starred:m.starred};})};
  if(route.endsWith('/body'))return {id:decodeURIComponent(url.pathname.split('/')[2]),html:`<p>账号 ${active} 的隔离正文</p>`,text:'',links:[],attachments:[{id:'x',name:'fixture.txt',size:2}]};
  if(route.includes('/attachments/'))return {path:'C:/synthetic/fixture.txt',name:'fixture.txt',size:2};
  throw Error('Unexpected fixture route');
 };
 switchEpoch();host.state.profile.set('multi-account-fixture');await wait(350);
 check('entry metadata resolves before scoped cache and single refresh',calls[0]?.path==='/account'&&calls[1]?.path.endsWith('account_id='+A)&&calls.filter(x=>x.path==='/refresh').length===1,{calls:calls.slice(0,3)});
 node('切换账号').click();await wait(80);let menu=node('账号列表'),anchor=node('切换账号'),r=menu.getBoundingClientRect(),a=anchor.getBoundingClientRect();
 check('account menu opens at current anchor without clipping',r.width>180&&r.bottom<=a.top+8&&r.top>=document.querySelector('.mail-reader').getBoundingClientRect().top&&r.right<=window.innerWidth,{menu:{x:r.x,y:r.y,w:r.width,h:r.height},anchor:{x:a.x,y:a.y,w:a.width,h:a.height}});
 check('only current account is checked',node('切换到 '+A).getAttribute('aria-checked')==='true'&&node('切换到 '+B).getAttribute('aria-checked')==='false');
 menu.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await wait(30);check('Escape closes menu and restores anchor focus',!node('账号列表')&&document.activeElement===anchor);
 node('切换账号').click();await wait(30);const before=calls.length;node('切换到 '+B).click();await wait(350);
 check('selection is read back before cache and one refresh',JSON.stringify(calls.slice(before).map(x=>x.path))===JSON.stringify(['/accounts/select','/account','/messages?view=inbox&page=1&account_id='+B,'/refresh']),{calls:calls.slice(before)});
 check('selected account replaces old rows without old detail',!!node('打开 '+B+':77:12')&&!node('打开 '+A+':77:12')&&!node('邮件正文'));
 node('切换账号').click();await wait(30);const unchanged=calls.length;node('切换到 '+B).click();await wait(50);check('same-account selection is a network-free close',calls.length===unchanged&&!node('账号列表'));
 node('打开 '+B+':77:12').click();await wait(450);check('body mounted with sandbox and seen targets the same account',node('邮件正文')?.getAttribute('sandbox')===''&&calls.some(x=>x.path==='/flags'&&x.account_id===B));
 node('账号设置').click();await wait(80);check('settings use a modal with added accounts and blank add fields',!!node('已添加账号')&&!!node('账号设置表单')&&!!document.querySelector('[role=dialog]')&&node('邮箱地址').value==='');
 const value=(label,text)=>{const input=node(label);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,text);input.dispatchEvent(new Event('input',{bubbles:true}));};
 value('邮箱地址','third-fixture@163.com');value('邮箱授权码','synthetic-not-real');await wait(30);const refreshBefore=calls.filter(x=>x.path==='/refresh').length;node('保存账号').click();await wait(120);
 check('adding account retains selection/body and never refreshes',accounts.length===3&&active===B&&calls.filter(x=>x.path==='/refresh').length===refreshBefore&&!!node('邮件正文'));
 check('save clears both fields and lists new account',node('邮箱地址').value===''&&node('邮箱授权码').value===''&&node('已添加账号').textContent.includes('third-fixture@163.com'));
 node('关闭设置').click();await wait(40);node('切换账号').click();await wait(40);check('new account appears with old selection highlighted',!!node('切换到 '+C)&&node('切换到 '+B).getAttribute('aria-checked')==='true');node('切换到 '+C).click();await wait(220);
 check('newly added account can be selected and refreshed',active===C&&!!node('打开 '+C+':77:12')&&!node('打开 '+B+':77:12')&&calls.filter(x=>x.path==='/refresh').at(-1).account_id===C);
 document.body.style.fontSize='20px';document.body.style.zoom='1.5';await wait(100);
 const cell=document.querySelector('tbody td:nth-child(2)'),star=cell.querySelector('button'),cellStyle=getComputedStyle(cell),b=star.getBoundingClientRect(),c=cell.getBoundingClientRect(),scale=c.width/parseFloat(cellStyle.width);
 check('star has no ellipsis and its complete button fits at 150 percent zoom',cellStyle.textOverflow==='clip'&&b.left>=c.left&&b.right<=c.right&&cell.clientWidth-parseFloat(cellStyle.paddingLeft)-parseFloat(cellStyle.paddingRight)>=star.offsetWidth,{overflow:cellStyle.textOverflow,cellWidth:c.width,buttonWidth:b.width,scale});
 check('sender/subject keep their normal text ellipsis',getComputedStyle(document.querySelector('tbody td:nth-child(3)')).textOverflow==='ellipsis'&&getComputedStyle(document.querySelector('tbody td:nth-child(4)')).textOverflow==='ellipsis');
 document.body.style.zoom='1';document.body.style.fontSize='16px';document.documentElement.dataset.theme='dark';await wait(100);node('切换账号').click();await wait(70);
 check('selected account follows native theme highlight',getComputedStyle(node('切换到 '+C)).backgroundColor===getComputedStyle(node('收件箱')).backgroundColor&&getComputedStyle(node('账号列表')).backgroundColor!=='rgba(0, 0, 0, 0)');
 document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));await wait(40);check('outside pointer closes the anchored menu',!node('账号列表'));
 offline=true;node('切换账号').click();await wait(30);node('切换到 '+B).click();await wait(200);check('offline switch keeps only selected account cache',!!node('打开 '+B+':77:12')&&!node('打开 '+C+':77:12')&&document.querySelector('.mr-notice')?.textContent.includes('模拟离线'));
 offline=false;
 for(let i=0;i<14;i++)accounts.push({id:(i+1).toString(16).padStart(16,'0'),email:`extra-fixture-${i}@163.com`,provider:'163'});
 switchEpoch();host.state.profile.set('many-account-fixture');await wait(180);node('切换账号').click();await wait(50);
 const longMenu=node('账号列表');longMenu.scrollTop=longMenu.scrollHeight;await wait(100);
 check('overflowing account menu remains open while internally scrolling',!!node('账号列表')&&longMenu.scrollHeight>longMenu.clientHeight&&longMenu.scrollTop>0,{scrollTop:longMenu.scrollTop,clientHeight:longMenu.clientHeight,scrollHeight:longMenu.scrollHeight});
 window.multiAccountEvidence={renderer:'React 19.2.0 + Chromium; SDK/REST fixtures; not live provider',checks,calls};return window.multiAccountEvidence;
}
