import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,backend,listing,message,deferred} from './frontend-harness.mjs';
const flags=h=>h.calls.filter(c=>c.path==='/flags');

test('epoch-only activation recovers on the next gesture without writing stale scope',async()=>{
 const h=await mount(backend());
 await h.event('账号设置');await h.event('邮箱授权码','onChange',{target:{value:'synthetic-secret'}});
 h.epochOnly();await h.event('账号设置');
 assert.equal(h.calls.filter(c=>c.path==='/refresh').length,2); // One per valid mount, no stale gesture refresh.
 assert.equal(h.calls.filter(c=>c.path==='/account').length,2);
 await h.event('账号设置');assert.equal(h.get('邮箱授权码').props.value,'');
 await h.flush();assert.equal(h.calls.filter(c=>c.path==='/refresh').length,2);
 await h.unmount();
});

test('unavailable external browser capability reports actionable failure',async()=>{
 const h=await mount(backend({'/messages/1%3A1/body':()=>({id:'1:1',text:'正文',links:[{label:'网站',url:'https://example.test/'}]})}),{openExternalResult:false});
 await h.event('打开 1:1');await h.event('打开外部链接 0');
 assert.match(h.text(),/无法打开外部链接/);
 await h.unmount();
});

test('failed refresh preserves confirmed cached list; server search failure never looks like local results',async()=>{
 const h=await mount(backend({'/refresh':()=>{throw {detail:{code:'OFFLINE',message:'离线，请稍后重试'}};},'/search?q=bad&page=1':()=>{throw {detail:{message:'服务器搜索受限'}};}}));
 assert.equal(h.calls.filter(c=>c.path==='/refresh').length,1);assert.equal(h.all(n=>n.props['aria-label']==='打开 1:1').length,1);assert.match(h.text(),/离线/);
 await h.event('搜索发件人或标题','onChange',{target:{value:'bad'}});await h.event('mail-search-form','onSubmit');assert.equal(h.all(n=>n.props['aria-label']==='打开 1:1').length,0);assert.match(h.text(),/未退回本地搜索/);await h.unmount();
});
test('nested keyboard and pointer events do not open a row; queued iframe load is stale after selection changes',async()=>{
 const h=await mount(backend({'/messages?view=inbox&page=1':()=>listing([message(),message('1:2')]),'/messages/1%3A1/body':()=>({id:'1:1',html:'<p>正文</p>'})}));
 const row=h.get('打开 1:1');row.props.onKeyDown({key:'Enter',target:{},currentTarget:{},preventDefault(){}});row.props.onClick({target:{closest:()=>true}});await h.flush();assert.equal(h.calls.filter(c=>c.path.endsWith('/body')).length,0);
 await h.event('打开 1:1');const oldLoad=h.get('邮件正文').props.onLoad;await h.event('打开 1:2');oldLoad();await h.flush();assert.deepEqual(flags(h).map(x=>x.body.ids),[['1:2']]);await h.unmount();
});
test('explicit unread while body pending suppresses delayed auto seen; iframe render errors never mark seen',async()=>{
 const d=deferred();const h=await mount(backend({'/messages/1%3A1/body':()=>d.promise}));
 await h.event('打开 1:1');await h.event('详情标为未读');d.resolve({id:'1:1',text:'正文'});await h.flush();assert.deepEqual(flags(h).map(x=>x.body.value),[false]);await h.unmount();
 const bad=await mount(backend({'/messages/1%3A1/body':()=>({id:'1:1',html:'<p>正文</p>'})}));
 await bad.event('打开 1:1');await bad.event('邮件正文','onError');assert.equal(flags(bad).length,0);bad.get('重试正文');await bad.unmount();
});
test('unresolved startup identity gates settings; late identity cannot cross profile boundary',async()=>{
 const account=deferred();let count=0;
 const h=await mount(backend({'/account':()=>++count===1?account.promise:{configured:true,email:'new@126.com',provider:'126'}}));
 assert.equal(h.get('账号设置').props.disabled,true);
 assert.equal(h.all(n=>n.props['aria-label']==='打开 1:1').length,0);
 await h.scope('other');account.resolve({configured:true,email:'old@163.com'});await h.flush();
 assert.doesNotMatch(h.text(),/old@163/);assert.equal(flags(h).length,0);assert.equal(h.calls.filter(c=>c.path==='/refresh').length,1);await h.unmount();
});
test('gateway activation change without profile change invalidates pending body',async()=>{
 const d=deferred();const h=await mount(backend({'/messages/1%3A1/body':()=>d.promise}));await h.event('打开 1:1');await h.scope('default','open');d.resolve({id:'1:1',text:'旧网关正文'});await h.flush();assert.doesNotMatch(h.text(),/旧网关正文/);assert.equal(flags(h).length,0);await h.unmount();
});
test('missing requested flag response supplies per-id failure; duplicate star gestures are locked until settlement',async()=>{
 const d=deferred();const h=await mount(backend({'/messages?view=inbox&page=1':()=>listing([message(),message('1:2')]),'/flags':()=>d.promise}));
 const click=h.get('星标 1:2').props.onClick;click({stopPropagation(){}});click({stopPropagation(){}});await h.flush();assert.equal(flags(h).length,1);assert.equal(h.get('星标 1:1').props.disabled,true);
 d.resolve({results:[{id:'1:1',ok:true,unread:false,starred:false}]});await h.flush();assert.match(h.text(),/1:2.*失败.*未返回/);assert.equal(h.get('打开 1:2').props['data-unread'],true);await h.unmount();
});
test('unread view restores row/count after explicit unread on an opened message',async()=>{
 const h=await mount(backend({'/messages?view=unread&page=1':()=>listing([message()],{counts:{inbox:1,unread:1,starred:0}})}));
 await h.event('未读');await h.event('打开 1:1');assert.equal(h.all(n=>n.props['aria-label']==='打开 1:1').length,0);assert.equal(h.text(h.get('未读')).trim(),'未读 0');
 await h.event('详情标为未读');assert.equal(h.all(n=>n.props['aria-label']==='打开 1:1').length,1);assert.equal(h.text(h.get('未读')).trim(),'未读 1');await h.unmount();
});

test('native download capture failure is recoverable and never starts an attachment request',async()=>{
 const h=await mount(backend({'/messages/1%3A1/body':()=>({id:'1:1',text:'正文',attachments:[{id:'a',name:'x'}]})}),{captureDownloadError:true});
 await h.event('打开 1:1');await assert.doesNotReject(()=>h.get('下载附件 a').props.onClick());await h.flush();assert.match(h.text(),/附件下载失败/);assert.equal(h.get('下载附件 a').props.disabled,false);assert.equal(h.calls.filter(c=>c.path.includes('/attachments/')).length,0);await h.unmount();
});

test('errors never echo authorization code/raw transport payload; close settings erases password',async()=>{
 const h=await mount(backend({'/account':()=>({configured:false,email:''}),'/accounts':()=>{throw Error('raw synthetic-secret');}}));await h.event('账号设置');await h.event('邮箱地址','onChange',{target:{value:'demo@163.com'}});await h.event('邮箱授权码','onChange',{target:{value:'synthetic-secret'}});await h.event('保存账号');assert.doesNotMatch(h.text(),/synthetic-secret|raw/);assert.equal(h.get('邮箱授权码').props.value,'');
 await h.event('邮箱授权码','onChange',{target:{value:'discard'}});await h.event('关闭设置');await h.event('账号设置');assert.equal(h.get('邮箱授权码').props.value,'');await h.unmount();
});
