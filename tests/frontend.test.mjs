import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,backend,listing,message,deferred} from './frontend-harness.mjs';
import './frontend-races.test.mjs';
import './frontend-visual.test.mjs';
import './frontend-theme.test.mjs';
import './frontend-entry.test.mjs';
import './frontend-scroll-resize.test.mjs';
import './frontend-accounts.test.mjs';
import './frontend-settings-dialog.test.mjs';
const flags=h=>h.calls.filter(c=>c.path==='/flags');

test('reader shows actual recipients, treats account-bound IDs as opaque, and theme/privacy copy is accurate',async()=>{
 const id='0123456789abcdef:77:1';
 const h=await mount(backend({'/messages?view=inbox&page=1':()=>listing([message(id,{recipient:'Team <team@example.org>'})])}));
 await h.event(`打开 ${id}`);
 assert.match(h.text(),/收件人.*Team <team@example.org>/);
 assert.deepEqual(flags(h)[0].body.ids,[id]);
 await h.event('账号设置');
 assert.doesNotMatch(h.text(),/更换账号会清空旧账号缓存/);
 const css=h.all(n=>n.type==='style').map(n=>n.props.children).join('');
 assert.doesNotMatch(css,/background:white|color:black/);
 await h.unmount();
});

test('registers native route/sidebar; entry loads cache then refreshes once; five columns',async()=>{
 const h=await mount(backend());
 assert.equal(h.plugin.default.id,'mail-reader');
 assert.equal(h.registrations.find(x=>x.area==='sidebar').data.path,'/mail-reader');
 assert.deepEqual(h.calls.map(x=>x.path).sort(),['/account','/messages?view=inbox&page=1','/refresh'].sort());
 assert.equal(h.all(n=>n.type==='th').length,5);
 assert.equal(h.all(n=>n.type==='iframe').length,0);
 await h.flush();assert.equal(h.calls.length,3);await h.unmount();
});
test('checkbox and star do not open message; confirmed flags only',async()=>{
 const h=await mount(backend());
 await h.event('选择 1:1','onChange',{target:{checked:true}});
 await h.event('星标 1:1');
 assert.equal(h.calls.filter(x=>x.path.endsWith('/body')).length,0);
 assert.deepEqual(flags(h)[0].body,{ids:['1:1'],flag:'starred',value:true});
 assert.equal(h.get('星标 1:1').props['aria-pressed'],true);await h.unmount();
});
test('HTML marks seen only after iframe load, uses empty sandbox and restrictive CSP; manual unread stays unread',async()=>{
 const h=await mount(backend({'/messages/1%3A1/body':()=>({id:'1:1',html:'<p>正文</p>',text:'正文',links:[],attachments:[]})}));
 await h.event('打开 1:1');assert.equal(flags(h).length,0);
 const iframe=h.get('邮件正文');assert.equal(iframe.props.sandbox,'');assert.match(iframe.props.srcDoc,/default-src 'none'/);
 await h.event('邮件正文','onLoad');assert.equal(flags(h).length,1);
 await h.event('详情标为未读');await h.event('邮件正文','onLoad');
 assert.equal(flags(h).length,2);assert.equal(flags(h)[1].body.value,false);
 assert.match(h.text(),/未读/);await h.unmount();
});
test('plain text commits then marks seen; body failure does not; explicit seen retry',async()=>{
 let fail=true;
 const h=await mount(backend({'/flags':opts=>{if(fail)throw Error('离线');return {results:[{id:'1:1',ok:true,unread:false,starred:false}]};}}));
 await h.event('打开 1:1');assert.equal(flags(h).length,1);assert.match(h.text(),/同步失败/);
 fail=false;await h.event('重试已读同步');assert.equal(flags(h).length,2);await h.unmount();
 const bad=await mount(backend({'/messages/1%3A1/body':()=>{throw Error('正文读取失败');}}));
 await bad.event('打开 1:1');assert.equal(flags(bad).length,0);assert.match(bad.text(),/正文读取失败/);bad.get('重试正文');await bad.unmount();
});
test('server search encodes query; paging is explicit remote read; entry refresh is one-shot',async()=>{
 const h=await mount(backend({'/search?q=A%26B&page=1':()=>listing([message()],{total:60,page_size:1})}));
 await h.event('搜索发件人或标题','onChange',{target:{value:'A&B'}});
 await h.event('mail-search-form','onSubmit');assert.ok(h.calls.some(x=>x.path==='/search?q=A%26B&page=1'));
 await h.event('邮件列表滚动区','onScroll',{currentTarget:{scrollHeight:1000,scrollTop:800,clientHeight:200}});assert.ok(h.calls.some(x=>x.path==='/search?q=A%26B&page=2'));
 await h.event('清空搜索');assert.equal(h.calls.filter(x=>x.path==='/refresh'&&x.method==='POST').length,1);
 await h.unmount();
 const p=await mount(backend({'/messages?view=inbox&page=1':()=>listing([message()],{total:60,page_size:1})}));
 await p.event('邮件列表滚动区','onScroll',{currentTarget:{scrollHeight:1000,scrollTop:800,clientHeight:200}});assert.ok(p.calls.some(x=>x.path==='/messages?view=inbox&page=2&remote=true'));await p.unmount();
});
test('current-page selection stays; obsolete batch toolbar is absent; rejected flags preserve confirmed state',async()=>{
 const h=await mount(backend({'/messages?view=inbox&page=1':()=>listing([message(),message('1:2')]),'/flags':()=>({results:[{id:'1:2',ok:false,unread:null,starred:null,error:{message:'服务器拒绝'}}]})}));
 await h.event('全选已加载邮件','onChange',{target:{checked:true}});
 assert.equal(h.get('选择 1:1').props.checked,true);assert.equal(h.get('选择 1:2').props.checked,true);
 for(const label of ['批量标为已读','批量标为未读','批量加星','批量取消星标'])assert.equal(h.all(n=>n.props['aria-label']===label).length,0,label);
 await h.event('星标 1:2');assert.deepEqual(flags(h)[0].body.ids,['1:2']);assert.match(h.text(),/1:2.*失败.*服务器拒绝/);
 assert.equal(h.get('打开 1:2').props['data-unread'],true);assert.equal(h.get('星标 1:2').props['aria-pressed'],false);await h.unmount();
});
test('selection races ignore stale body and iframe load; latest list request wins',async()=>{
 const old=deferred(), search=deferred();
 const h=await mount(backend({'/messages?view=inbox&page=1':()=>listing([message(),message('1:2')]),'/messages/1%3A1/body':()=>old.promise,'/search?q=slow&page=1':()=>search.promise}));
 await h.event('打开 1:1');await h.event('打开 1:2');
 old.resolve({id:'1:1',html:'<p>旧正文</p>',links:[],attachments:[]});await h.flush();assert.doesNotMatch(h.text(),/旧正文/);
 assert.deepEqual(flags(h).map(x=>x.body.ids),[['1:2']]);
 await h.event('搜索发件人或标题','onChange',{target:{value:'slow'}});await h.event('mail-search-form','onSubmit');
 await h.event('清空搜索');search.resolve(listing([message('9:9')]));await h.flush();assert.equal(h.all(n=>n.props['aria-label']==='打开 9:9').length,0);await h.unmount();
});
test('attachments capture download before request and save exact backend path; links explicit only',async()=>{
 const body={id:'1:1',text:'正文',html:'',links:[{label:'网站',url:'https://example.test/'},{label:'拒绝',url:'javascript:bad()'}],attachments:[{id:'a',name:'资料.pdf',size:2}]};
 const h=await mount(backend({'/messages/1%3A1/body':()=>body,'/messages/1%3A1/attachments/a':()=>({path:'C:/safe/report.pdf',name:'资料.pdf',size:2})}));
 await h.event('打开 1:1');assert.equal(h.downloads.length,0);assert.equal(h.links.length,0);
 await h.event('打开外部链接 0');assert.deepEqual(h.links,['https://example.test/']);
 assert.equal(h.all(n=>n.props['aria-label']==='打开外部链接 1').length,0);
 await h.event('下载附件 a');assert.deepEqual(h.downloads,[{path:'C:/safe/report.pdf',name:'资料.pdf',epoch:1}]);
 assert.ok(h.events.indexOf('capture')<h.events.indexOf('/messages/1%3A1/attachments/a'));await h.unmount();
});
test('scope change clears password/detail; stale downloads and read events cannot cross scope',async()=>{
 const pending=deferred();
 const h=await mount(backend({'/messages/1%3A1/body':()=>({id:'1:1',html:'<p>私密</p>',links:[],attachments:[{id:'a',name:'x'}]}),'/messages/1%3A1/attachments/a':()=>pending.promise}));
 await h.event('打开 1:1');const load=h.get('邮件正文').props.onLoad;
 await h.event('下载附件 a');await h.event('账号设置');await h.event('邮箱授权码','onChange',{target:{value:'synthetic-secret'}});
 await h.scope('other');assert.equal(h.all(n=>n.type==='iframe').length,0);await h.event('账号设置');assert.equal(h.get('邮箱授权码').props.value,'');
 load();pending.resolve({path:'C:/old',name:'old'});await h.flush();assert.equal(h.downloads.length,0);assert.equal(flags(h).length,0);await h.unmount();
});
test('account settings password; saves exact contract, clears secret and does not refresh',async()=>{
 const h=await mount(backend({'/account':()=>({configured:false,email:'',provider:'',cache_notice:'缓存未加密'}),'/accounts':opts=>({configured:true,id:'bbbbbbbbbbbbbbbb',email:opts.body.email,provider:'126',accounts:[{id:'bbbbbbbbbbbbbbbb',email:opts.body.email,provider:'126'}],cache_notice:'缓存未加密'})}));
 assert.match(h.text(),/配置/);await h.event('账号设置');assert.equal(h.get('邮箱授权码').props.type,'password');
 await h.event('邮箱地址','onChange',{target:{value:'demo@126.com'}});await h.event('邮箱授权码','onChange',{target:{value:'synthetic-secret'}});await h.event('保存账号');
 assert.deepEqual(h.calls.find(x=>x.path==='/accounts'&&x.method==='POST').body,{email:'demo@126.com',authorization_code:'synthetic-secret'});
 assert.equal(h.get('邮箱授权码').props.value,'');assert.match(h.text(),/重新进入.*自动/);assert.equal(h.calls.filter(x=>x.path==='/refresh').length,0);await h.unmount();
});
