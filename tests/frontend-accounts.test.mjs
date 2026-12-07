import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,listing,message,deferred} from './frontend-harness.mjs';
const A='aaaaaaaaaaaaaaaa', B='bbbbbbbbbbbbbbbb', C='cccccccccccccccc';
function fixture(options={}) {
 const state={active:A,accounts:[{id:A,email:'first@163.com',provider:'163'},{id:B,email:'second@126.com',provider:'126'}]};
 const meta=()=>({configured:!!state.active,...(state.accounts.find(x=>x.id===state.active)||{id:'',email:'',provider:''}),accounts:state.accounts.map(x=>({...x})),cache_notice:'缓存未加密'});
 const handler=async(path,opts={})=>{
  const url=new URL(path,'https://fixture.invalid'),route=url.pathname;
  if(route==='/account'||(route==='/accounts'&&!opts.method))return options.account?options.account(meta()):meta();
  if(route==='/accounts/select'){if(options.select)return options.select(opts,state,meta);state.active=opts.body.account_id;return meta();}
  if(route==='/accounts'){
   if(state.accounts.some(x=>x.email===opts.body.email))throw {detail:{code:'ACCOUNT_EXISTS',message:'该账号已添加'}};
   state.accounts.push({id:C,email:opts.body.email,provider:'163'});return meta();
  }
  const scope=opts.method==='POST'?opts.body?.account_id:url.searchParams.get('account_id');
  assert.equal(scope,state.active,'all mailbox requests must be bound to the current account');
  if(route==='/refresh'&&options.refresh)return options.refresh(state.active);
  if(route==='/messages'||route==='/search'||route==='/refresh'){
   if(route==='/search'&&options.search)return options.search(state.active,url);
   return listing([message(state.active+':77:1',{subject:'账号 '+state.active,unread:false,sender:'Teknium'})],{account_id:state.active});
  }
  if(route.endsWith('/body'))return options.body?options.body(state.active):{id:state.active+':77:1',text:'正文 '+state.active,html:'',links:[],attachments:[]};
  if(route==='/flags'&&options.flags)return options.flags(state.active,opts);
  if(route==='/flags')return {results:opts.body.ids.map(id=>({id,ok:true,unread:false,starred:opts.body.value}))};
  if(route.includes('/attachments/'))return options.download?options.download():{path:'C:/synthetic/fixture',name:'fixture'};
  throw Error('Unexpected '+route);
 };
 return {state,handler};
}
const refreshes=h=>h.calls.filter(c=>c.path==='/refresh');
const clickAccount=async(h,id)=>{await h.event('切换账号');await h.event('切换到 '+id);};

test('account anchor opens an in-place menu with exclusive checked selection',async()=>{
 const f=fixture(),h=await mount(f.handler);
 assert.equal(h.get('切换账号').props['aria-expanded'],false);
 await h.event('切换账号');
 assert.equal(h.get('账号列表').props.role,'menu');
 assert.equal(h.get('切换到 '+A).props['aria-checked'],true);
 assert.equal(h.get('切换到 '+B).props['aria-checked'],false);
 await h.event('账号列表','onKeyDown',{key:'Escape'});
 assert.equal(h.all(n=>n.props.role==='menu').length,0);await h.unmount();
});
test('switch verifies selection then loads account cache and refreshes exactly once',async()=>{
 const f=fixture(),h=await mount(f.handler);await h.event('打开 '+A+':77:1');
 const before=h.calls.length;await clickAccount(h,B);
 assert.equal(h.all(n=>n.props['data-testid']==='mail-plain-body').length,0);
 assert.equal(h.all(n=>n.props['aria-label']==='打开 '+A+':77:1').length,0);
 h.get('打开 '+B+':77:1');
 assert.deepEqual(h.calls.slice(before).map(c=>c.path),['/accounts/select','/account','/messages?view=inbox&page=1&account_id='+B,'/refresh']);
 assert.deepEqual(refreshes(h).map(c=>c.body.account_id),[A,B]);
 await h.event('切换账号');assert.equal(h.get('切换到 '+B).props['aria-checked'],true);assert.equal(h.get('切换到 '+A).props['aria-checked'],false);await h.unmount();
});
test('selecting the current account closes the menu without network requests',async()=>{
 const f=fixture(),h=await mount(f.handler),n=h.calls.length;await clickAccount(h,A);assert.equal(h.calls.length,n);assert.equal(h.all(n=>n.props.role==='menu').length,0);await h.unmount();
});
test('dialog settings list and addition preserve current detail and do not refresh or select',async()=>{
 const f=fixture(),h=await mount(f.handler);await h.event('打开 '+A+':77:1');await h.event('账号设置');
 h.get('已添加账号');assert.equal(h.all(n=>n.props.role==='dialog').length,1);assert.equal(h.get('邮箱地址').props.value,'');
 await h.event('邮箱地址','onChange',{target:{value:'third@163.com'}});await h.event('邮箱授权码','onChange',{target:{value:'synthetic-code'}});const n=h.calls.length;await h.event('保存账号');
 assert.equal(h.calls[n].path,'/accounts');assert.equal(h.calls[n].method,'POST');assert.equal(h.calls[n].body.email,'third@163.com');
 assert.equal(h.get('邮箱授权码').props.value,'');assert.equal(h.get('邮箱地址').props.value,'');assert.match(h.text(),/third@163.com/);assert.match(h.text(),/正文 aaaaaaaaaaaaaaaa/);
 assert.equal(refreshes(h).length,1);assert.equal(f.state.active,A);assert.equal(h.calls.filter(c=>c.path==='/accounts/select').length,0);await h.unmount();
});
test('duplicate add error preserves account list and clears password',async()=>{
 const f=fixture(),h=await mount(f.handler);await h.event('账号设置');await h.event('邮箱地址','onChange',{target:{value:'first@163.com'}});await h.event('邮箱授权码','onChange',{target:{value:'synthetic-code'}});await h.event('保存账号');
 assert.match(h.text(),/已添加/);assert.equal(f.state.accounts.length,2);assert.equal(h.get('邮箱授权码').props.value,'');assert.equal(f.state.active,A);await h.unmount();
});
test('delayed old body cannot appear or mark seen after account switch',async()=>{
 const old=deferred(),f=fixture({body:id=>id===A?old.promise:{id:B+':77:1',text:'新正文',html:'',attachments:[],links:[]}}),h=await mount(f.handler);
 await h.event('打开 '+A+':77:1');await clickAccount(h,B);old.resolve({id:A+':77:1',html:'<p>旧账号私密正文</p>',links:[],attachments:[]});await h.flush();
 assert.doesNotMatch(h.text(),/旧账号私密正文/);assert.equal(h.calls.filter(c=>c.path==='/flags').length,0);await h.unmount();
});
test('old iframe load and old row gesture cannot issue a request under new account',async()=>{
 const f=fixture({body:id=>({id:id+':77:1',html:'<p>fixture</p>',links:[],attachments:[]})}),h=await mount(f.handler);
 await h.event('打开 '+A+':77:1');const load=h.get('邮件正文').props.onLoad,oldClick=h.get('星标 '+A+':77:1').props.onClick;await clickAccount(h,B);const n=h.calls.length;
 load();oldClick({stopPropagation(){}});await h.flush();assert.equal(h.calls.length,n);await h.unmount();
});
test('stale download is never offered for saving after switching accounts',async()=>{
 const old=deferred(),f=fixture({body:id=>({id:id+':77:1',text:'fixture',html:'',links:[],attachments:[{id:'x',name:'x'}]}),download:()=>old.promise}),h=await mount(f.handler);
 await h.event('打开 '+A+':77:1');await h.event('下载附件 x');await clickAccount(h,B);old.resolve({path:'C:/old/private',name:'old'});await h.flush();assert.equal(h.downloads.length,0);await h.unmount();
});
test('stale search results cannot replace selected account mail',async()=>{
 const old=deferred(),f=fixture({search:()=>old.promise}),h=await mount(f.handler);
 await h.event('搜索发件人或标题','onChange',{target:{value:'old'}});await h.event('mail-search-form','onSubmit');await clickAccount(h,B);
 old.resolve(listing([message(A+':77:9',{subject:'旧账号搜索结果'})]));await h.flush();assert.doesNotMatch(h.text(),/旧账号搜索结果/);h.get('打开 '+B+':77:1');await h.unmount();
});
test('unverified switch fails closed instead of showing incorrect selected highlight',async()=>{
 const f=fixture({select:()=>{throw {detail:{message:'模拟切换失败'}};}}),h=await mount(f.handler);await clickAccount(h,B);
 assert.match(h.text(),/切换.*失败|切换.*未确认/);assert.equal(refreshes(h).length,1);assert.equal(h.all(n=>n.props['aria-label']==='打开 '+A+':77:1').length,0);await h.unmount();
});
test('second switch cannot race a pending selection',async()=>{
 const pending=deferred(),f=fixture({select:async(opts,state,meta)=>{await pending.promise;state.active=opts.body.account_id;return meta();}}),h=await mount(f.handler);
 await clickAccount(h,B);assert.equal(h.get('切换账号').props.disabled,true);pending.resolve();await h.flush();assert.equal(refreshes(h).at(-1).body.account_id,B);await h.unmount();
});
test('bootstrap waits for account identity before any mailbox read',async()=>{
 const pending=deferred(),f=fixture({account:()=>pending.promise}),h=await mount(f.handler);assert.deepEqual(h.calls.map(c=>c.path),['/account']);
 pending.resolve({configured:true,id:A,email:'first@163.com',provider:'163',accounts:f.state.accounts});await h.flush();assert.ok(h.calls.some(c=>c.path.endsWith('account_id='+A)));await h.unmount();
});
test('offline account switch retains only selected account cache',async()=>{
 const f=fixture({refresh:id=>{if(id===B)throw {detail:{message:'模拟离线'}};return listing([message(A+':77:1')]);}}),h=await mount(f.handler);
 await clickAccount(h,B);h.get('打开 '+B+':77:1');assert.match(h.text(),/模拟离线/);assert.equal(h.all(n=>n.props['aria-label']==='打开 '+A+':77:1').length,0);await h.unmount();
});
test('menu internal scrolling remains open while external scrolling dismisses it',async()=>{
 const f=fixture(),h=await mount(f.handler),oldWindow=globalThis.window,oldDocument=globalThis.document,listeners=new Map();
 globalThis.window={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener(){}};
 globalThis.document={addEventListener(){},removeEventListener(){}};
 try {
  await h.event('切换账号');const menu={contains:target=>target===menu};h.get('账号列表').props.ref.current=menu;
  listeners.get('scroll')({target:menu});await h.flush();assert.equal(h.all(n=>n.props.role==='menu').length,1);
  listeners.get('scroll')({target:{}});await h.flush();assert.equal(h.all(n=>n.props.role==='menu').length,0);
 } finally {await h.unmount();if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;}
});
test('current account label stays compact with a full email tooltip',async()=>{
 const f=fixture(),h=await mount(f.handler),css=h.all(n=>n.type==='style').map(n=>n.props.children).join('');
 assert.equal(h.get('切换账号').props.title,'first@163.com');
 assert.match(css,/\.mail-reader \.mr-account \.mr-account-label\{[^}]*white-space:nowrap/);await h.unmount();
});
test('all direct mailbox actions retain the account scope',async()=>{
 const f=fixture({body:id=>({id:id+':77:1',text:'fixture',html:'',links:[],attachments:[{id:'x',name:'x'}]})}),h=await mount(f.handler);
 await h.event('星标 '+A+':77:1');await h.event('打开 '+A+':77:1');await h.event('详情标为未读');await h.event('下载附件 x');
 await h.event('搜索发件人或标题','onChange',{target:{value:'unit'}});await h.event('mail-search-form','onSubmit');
 for(const c of h.calls.filter(c=>c.path==='/flags'||c.path.includes('/attachments/')))assert.equal(c.body.account_id,A);
 assert.ok(h.calls.some(c=>c.path.includes('/body?account_id='+A)));assert.ok(h.calls.some(c=>c.path.includes('/search?')&&c.path.endsWith('account_id='+A)));assert.equal(h.downloads.length,1);await h.unmount();
});
test('pending old flag response cannot alter the new account or keep its controls locked',async()=>{
 const pending=deferred(),f=fixture({flags:()=>pending.promise}),h=await mount(f.handler);
 await h.event('星标 '+A+':77:1');await clickAccount(h,B);
 pending.resolve({results:[{id:A+':77:1',ok:true,unread:false,starred:true}]});await h.flush();
 assert.equal(h.get('星标 '+B+':77:1').props['aria-pressed'],false);assert.equal(h.get('星标 '+B+':77:1').props.disabled,false);assert.equal(h.all(n=>n.props.className==='mr-results').length,0);await h.unmount();
});

test('star column disables ellipsis and fully accommodates the 24px button',async()=>{
 const f=fixture(),h=await mount(f.handler),css=h.all(n=>n.type==='style').map(n=>n.props.children).join('');
 assert.match(css,/\.mail-reader :is\(th,td\):nth-child\(2\)\{[^}]*text-overflow:clip/);
 assert.match(css,/\.mail-reader th:nth-child\(2\)\{width:38px\}/);await h.unmount();
});
