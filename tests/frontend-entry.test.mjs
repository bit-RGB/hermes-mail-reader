import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,backend,listing,message,deferred} from './frontend-harness.mjs';
const refreshes=h=>h.calls.filter(c=>c.path==='/refresh');
test('entering configured mail page auto refreshes exactly once and has no top header',async()=>{
 const h=await mount(backend());
 assert.equal(refreshes(h).length,1);assert.equal(refreshes(h)[0].method,'POST');
 assert.equal(h.all(n=>n.props.className==='mr-header').length,0);
 assert.equal(h.all(n=>n.props['aria-label']==='手动刷新').length,0);
 await h.flush();await h.event('打开 1:1');await h.flush();assert.equal(refreshes(h).length,1);
 await h.unmount();
});
test('unconfigured account never connects or auto refreshes',async()=>{
 const h=await mount(backend({'/account':()=>({configured:false,email:''})}));
 assert.equal(refreshes(h).length,0);assert.ok(h.calls.some(c=>c.path.startsWith('/messages?')));await h.unmount();
});
test('cache resolves before one entry refresh and survives refresh failure',async()=>{
 const cache=deferred();const h=await mount(backend({'/messages?view=inbox&page=1':()=>cache.promise,'/refresh':()=>{throw {detail:{message:'模拟离线'}};}}));
 assert.equal(refreshes(h).length,0);
 cache.resolve(listing([message('8:8')]));await h.flush();assert.equal(refreshes(h).length,1);
 assert.equal(h.all(n=>n.props['aria-label']==='打开 8:8').length,1);assert.match(h.text(),/模拟离线/);await h.unmount();
});
test('late old account result cannot start refresh in another scope',async()=>{
 const old=deferred();let n=0;const h=await mount(backend({'/account':()=>++n===1?old.promise:{configured:false,email:''}}));
 await h.scope('other');old.resolve({configured:true,email:'old@163.com'});await h.flush();
 assert.equal(refreshes(h).length,0);await h.unmount();
});
test('startup identity gates mailbox gestures until scoped cache and refresh can run',async()=>{
 const account=deferred();const h=await mount(backend({'/account':()=>account.promise}));
 assert.equal(h.get('清空搜索').props.disabled,true);assert.equal(h.calls.length,1);
 account.resolve({configured:true,email:'demo@163.com'});await h.flush();
 assert.equal(refreshes(h).length,1);assert.equal(h.get('清空搜索').props.disabled,false);await h.unmount();
});
test('cached rows cannot open before account identity; later opens never re-refresh',async()=>{
 const account=deferred();const h=await mount(backend({'/account':()=>account.promise}));
 assert.equal(h.all(n=>n.props['aria-label']==='打开 1:1').length,0);
 account.resolve({configured:true,email:'demo@163.com'});await h.flush();await h.event('打开 1:1');
 assert.equal(refreshes(h).length,1);assert.match(h.text(),/纯文本正文/);await h.unmount();
});
test('font inherits host and confirmed star fill references host theme directly',async()=>{
 const h=await mount(backend());const css=h.all(n=>n.type==='style').map(n=>n.props.children).join('');
 assert.match(css,/\.mail-reader\{[^}]*font:inherit/);assert.doesNotMatch(css,/--ui-font-family|font:13px/);
 assert.match(css,/\.mr-star\[aria-pressed=true\] svg\{[^}]*fill:var\(--ui-accent/);
 assert.match(css,/\.mail-reader (?:button|:is\(button,input\))[^}]*font-family:inherit/);
 await h.unmount();
});
