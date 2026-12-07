import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,backend,listing,message,deferred} from './frontend-harness.mjs';
const bottom={currentTarget:{scrollHeight:1000,scrollTop:740,clientHeight:260}};
const rows=h=>h.all(n=>n.type==='tr'&&n.props['aria-label']?.startsWith('打开 '));
const first=()=>listing([message(),message('1:2')],{page_size:2,total:3});
const last=()=>listing([message('1:3')],{page:2,page_size:2,total:3});
const fixtures=extra=>backend({'/messages?view=inbox&page=1':first,'/messages?view=inbox&page=2&remote=true':last,...extra});

test('scroll view has no pagination footer, page counts or prev/next controls',async()=>{
 const h=await mount(fixtures());assert.equal(h.all(n=>n.props.className==='mr-pagination').length,0);
 assert.equal(h.all(n=>['上一页','下一页'].includes(n.props['aria-label'])).length,0);
 assert.doesNotMatch(h.text(),/共 3 封|第 1 \/ 2 页/);assert.equal(typeof h.get('邮件列表滚动区').props.onScroll,'function');await h.unmount();
});
test('bottom scroll appends all next rows without closing reader or losing selection; end stops',async()=>{
 const h=await mount(fixtures());await h.event('选择 1:1','onChange',{target:{checked:true}});await h.event('打开 1:1');
 await h.event('邮件列表滚动区','onScroll',bottom);
 assert.equal(rows(h).length,3);assert.equal(h.get('选择 1:1').props.checked,true);assert.match(h.text(),/纯文本正文/);
 assert.equal(h.get('打开 1:1').props['data-unread'],false);
 const n=h.calls.length;await h.event('邮件列表滚动区','onScroll',bottom);assert.equal(h.calls.length,n);await h.unmount();
});
test('duplicate scroll gestures start one request; overlapping page IDs stay unique',async()=>{
 const pending=deferred();const h=await mount(fixtures({'/messages?view=inbox&page=2&remote=true':()=>pending.promise}));
 const scroll=h.get('邮件列表滚动区').props.onScroll;scroll(bottom);scroll(bottom);await h.flush();
 assert.equal(h.calls.filter(c=>c.path.includes('page=2')).length,1);assert.equal(h.get('邮件列表滚动区').props['aria-busy'],true);
 pending.resolve(listing([message('1:2'),message('1:3')],{page:2,page_size:2,total:3}));await h.flush();assert.equal(rows(h).length,3);await h.unmount();
});
test('failed continuation preserves rows and explicit retry loads same page',async()=>{
 let fail=true;const h=await mount(fixtures({'/messages?view=inbox&page=2&remote=true':()=>{if(fail)throw {detail:{message:'模拟后续离线'}};return last();}}));
 await h.event('邮件列表滚动区','onScroll',bottom);assert.equal(rows(h).length,2);assert.match(h.text(),/模拟后续离线/);
 fail=false;await h.event('重试加载');assert.equal(rows(h).length,3);assert.equal(h.calls.filter(c=>c.path==='/refresh').length,1);await h.unmount();
});
test('filter switch invalidates pending continuation response',async()=>{
 const pending=deferred();const h=await mount(fixtures({'/messages?view=inbox&page=2&remote=true':()=>pending.promise,'/messages?view=starred&page=1':()=>listing([message('9:9',{starred:true})])}));
 await h.event('邮件列表滚动区','onScroll',bottom);await h.event('星标');pending.resolve(last());await h.flush();
 assert.equal(rows(h).length,1);h.get('打开 9:9');assert.equal(h.all(n=>n.props['aria-label']==='打开 1:3').length,0);await h.unmount();
});
test('filtered rows removed by read-state do not skip next mail when offsets shift',async()=>{
 const h=await mount(fixtures({'/messages?view=unread&page=1':first,'/messages?view=unread&page=1&remote=true':()=>listing([message('1:2'),message('1:3')],{page_size:2,total:2})}));
 await h.event('未读');await h.event('打开 1:1');assert.equal(rows(h).length,1);
 await h.event('邮件列表滚动区','onScroll',bottom);assert.equal(rows(h).length,2);h.get('打开 1:3');assert.match(h.text(),/纯文本正文/);await h.unmount();
});
test('reader divider supports constrained pointer drag and keyboard without network calls',async()=>{
 const h=await mount(backend());await h.event('打开 1:1');
 const workspace=h.all(n=>n.props.className==='mr-workspace')[0];
 workspace.props.ref.current={getBoundingClientRect:()=>({left:0,width:1200}),querySelector:()=>({getBoundingClientRect:()=>({width:145})})};
 const divider=h.get('调整详情宽度');assert.equal(divider.props.role,'separator');assert.equal(divider.props['aria-orientation'],'vertical');
 const initial=divider.props['aria-valuenow'];const target={setPointerCapture(){},hasPointerCapture:()=>true,releasePointerCapture(){}};
 const calls=h.calls.length;
 await h.event('调整详情宽度','onPointerDown',{button:0,pointerId:1,currentTarget:target});
 await h.event('调整详情宽度','onPointerMove',{pointerId:1,clientX:500});assert.ok(h.get('调整详情宽度').props['aria-valuenow']>initial);
 await h.event('调整详情宽度','onPointerMove',{pointerId:1,clientX:-9999});assert.ok(h.get('调整详情宽度').props['aria-valuenow']<90);
 await h.event('调整详情宽度','onPointerUp',{pointerId:1,currentTarget:target});
 const beforeKey=h.get('调整详情宽度').props['aria-valuenow'];await h.event('调整详情宽度','onKeyDown',{key:'ArrowRight'});assert.ok(h.get('调整详情宽度').props['aria-valuenow']<beforeKey);
 assert.equal(h.calls.length,calls);await h.unmount();
});
test('closing cancels resize and stale pointer movement cannot change layout ratio',async()=>{
 const h=await mount(backend());await h.event('打开 1:1');const root=h.all(n=>n.props.className==='mr-workspace')[0];
 root.props.ref.current={getBoundingClientRect:()=>({left:0,width:1200}),querySelector:()=>({getBoundingClientRect:()=>({width:145})})};
 await h.event('调整详情宽度','onPointerDown',{button:0,pointerId:1,currentTarget:{setPointerCapture(){}}});
 const move=h.get('调整详情宽度').props.onPointerMove;await h.event('关闭详情');
 const closed=h.all(n=>n.props.className==='mr-workspace')[0];const ratio=closed.props.style['--mr-reader-fr'];move({pointerId:1,clientX:1});await h.flush();
 assert.equal(h.all(n=>n.props.className==='mr-workspace')[0].props.style['--mr-reader-fr'],ratio);assert.equal(h.all(n=>n.props.className==='mr-workspace')[0].props['data-resizing'],false);await h.unmount();
});
test('sticky header has an explicit opaque theme surface rather than inherited transparency',async()=>{
 const h=await mount(backend());const css=h.all(n=>n.type==='style').map(n=>n.props.children).join('');
 const rule=css.match(/\.mail-reader th\{([^}]+)\}/)?.[1]||'';assert.match(rule,/position:sticky/);assert.match(rule,/background:var\(--mr-surface/);assert.doesNotMatch(rule,/background:inherit|background:transparent/);await h.unmount();
});
test('body finishing during continuation waits and automatically confirms read afterwards',async()=>{
 const pendingBody=deferred(),pendingPage=deferred();const h=await mount(fixtures({'/messages/1%3A1/body':()=>pendingBody.promise,'/messages?view=inbox&page=2&remote=true':()=>pendingPage.promise}));
 await h.event('打开 1:1');await h.event('邮件列表滚动区','onScroll',bottom);
 pendingBody.resolve({id:'1:1',text:'异步正文',html:'',links:[],attachments:[]});await h.flush();
 assert.equal(h.calls.filter(c=>c.path==='/flags').length,0);assert.doesNotMatch(h.text(),/已读同步失败/);
 pendingPage.resolve(last());await h.flush();assert.equal(h.calls.filter(c=>c.path==='/flags').length,1);assert.equal(h.get('打开 1:1').props['data-unread'],false);await h.unmount();
});
test('closing reader cancels read deferred behind continuation',async()=>{
 const pendingBody=deferred(),pendingPage=deferred();const h=await mount(fixtures({'/messages/1%3A1/body':()=>pendingBody.promise,'/messages?view=inbox&page=2&remote=true':()=>pendingPage.promise}));
 await h.event('打开 1:1');await h.event('邮件列表滚动区','onScroll',bottom);pendingBody.resolve({id:'1:1',text:'异步正文',html:'',links:[],attachments:[]});await h.flush();
 await h.event('关闭详情');pendingPage.resolve(last());await h.flush();assert.equal(h.calls.filter(c=>c.path==='/flags').length,0);assert.equal(h.get('打开 1:1').props['data-unread'],true);await h.unmount();
});
test('unconfigured cached view never connects for continuation',async()=>{
 const h=await mount(fixtures({'/account':()=>({configured:false,email:''})}));await h.event('邮件列表滚动区','onScroll',bottom);
 assert.deepEqual(h.calls.map(c=>c.path),['/account','/messages?view=inbox&page=1']);await h.unmount();
});
test('server search continuation appends its next server page rather than local filtering',async()=>{
 const h=await mount(fixtures({'/search?q=%E4%B8%BB%E9%A2%98&page=1':first,'/search?q=%E4%B8%BB%E9%A2%98&page=2':last}));
 await h.event('搜索发件人或标题','onChange',{target:{value:'主题'}});await h.event('mail-search-form','onSubmit');await h.event('打开 1:1');
 await h.event('邮件列表滚动区','onScroll',bottom);assert.equal(rows(h).length,3);assert.ok(h.calls.some(c=>c.path==='/search?q=%E4%B8%BB%E9%A2%98&page=2'));assert.match(h.text(),/纯文本正文/);await h.unmount();
});
test('empty filtered viewport auto-fills remaining unread mail instead of declaring empty',async()=>{
 const h=await mount(fixtures({'/messages?view=unread&page=1':first,'/messages?view=unread&page=1&remote=true':()=>listing([message('1:3')],{page:1,page_size:2,total:1})}));
 await h.event('未读');await h.event('打开 1:1');assert.equal(rows(h).length,1);
 h.get('邮件列表滚动区').props.ref.current={clientHeight:500,scrollHeight:100,scrollTop:0};
 await h.event('打开 1:2');assert.equal(rows(h).length,1);h.get('打开 1:3');assert.ok(h.calls.some(c=>c.path==='/messages?view=unread&page=1&remote=true'));assert.match(h.text(),/纯文本正文/);await h.unmount();
});
test('overlapping search pages advance by requested page, not unique row count, and finish',async()=>{
 const h=await mount(fixtures({'/search?q=x&page=1':()=>listing([message(),message('1:2')],{page_size:2,total:5}),'/search?q=x&page=2':()=>listing([message('1:2'),message('1:3')],{page:2,page_size:2,total:6}),'/search?q=x&page=3':()=>listing([message('1:4'),message('1:5')],{page:3,page_size:2,total:6})}));
 await h.event('搜索发件人或标题','onChange',{target:{value:'x'}});await h.event('mail-search-form','onSubmit');await h.event('邮件列表滚动区','onScroll',bottom);assert.equal(rows(h).length,3);
 await h.event('邮件列表滚动区','onScroll',bottom);assert.equal(rows(h).length,5);h.get('打开 1:5');
 const n=h.calls.length;await h.event('邮件列表滚动区','onScroll',bottom);assert.equal(h.calls.length,n);assert.deepEqual(h.calls.filter(c=>c.path.startsWith('/search')).map(c=>c.path),['/search?q=x&page=1','/search?q=x&page=2','/search?q=x&page=3']);await h.unmount();
});
test('queued old scroll callback cannot repeat a settled continuation page',async()=>{
 const h=await mount(fixtures());const oldScroll=h.get('邮件列表滚动区').props.onScroll;oldScroll(bottom);await h.flush();
 const calls=h.calls.length;oldScroll(bottom);await h.flush();assert.equal(h.calls.length,calls);assert.equal(rows(h).length,3);await h.unmount();
});
test('scope switch discards pending continuation and cannot add old account rows',async()=>{
 let other=false;const pending=deferred();const h=await mount(fixtures({'/messages?view=inbox&page=1':()=>other?listing([message('9:9')]):first(),'/messages?view=inbox&page=2&remote=true':()=>pending.promise}));
 await h.event('邮件列表滚动区','onScroll',bottom);other=true;await h.scope('another');pending.resolve(last());await h.flush();
 assert.equal(rows(h).length,1);h.get('打开 9:9');assert.equal(h.all(n=>n.props['aria-label']==='打开 1:3').length,0);assert.equal(h.calls.filter(c=>c.path==='/flags').length,0);await h.unmount();
});
