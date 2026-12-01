import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,backend,listing,message,deferred} from './frontend-harness.mjs';
const flags=h=>h.calls.filter(c=>c.path==='/flags');
const workspace=h=>h.all(n=>n.props.className==='mr-workspace')[0];

test('navigation uses icons, neutral ghost controls and exclusive selected state',async()=>{
 const h=await mount(backend());
 for(const label of ['收件箱','未读','星标']){
  const nav=h.get(label);assert.equal(nav.props.variant,'ghost');
  assert.ok(h.all(n=>n.type==='svg',nav).length>0,`${label} has icon`);
 }
 assert.equal(h.get('收件箱').props['aria-pressed'],true);assert.equal(h.get('未读').props['aria-pressed'],false);
 await h.event('未读');assert.equal(h.get('未读').props['aria-pressed'],true);assert.equal(h.get('收件箱').props['aria-pressed'],false);
 const css=h.all(n=>n.type==='style').map(n=>n.props.children).join('');
 assert.match(css,/--ui-control-active-background/);assert.match(css,/prefers-reduced-motion/);assert.match(css,/transition[^;]*grid-template-columns|grid-template-columns[^;]*transition/s);
 await h.unmount();
});

test('star is a neutral icon button and stays neutral when confirmed starred',async()=>{
 const h=await mount(backend());
 assert.equal(h.get('星标 1:1').props.type,'button');
 assert.ok(h.all(n=>n.type==='svg',h.get('星标 1:1')).length>0);
 await h.event('星标 1:1');assert.equal(h.get('星标 1:1').props['aria-pressed'],true);
 assert.equal(h.get('星标 1:1').props.variant,undefined,'native icon button has no SDK primary variant');
 await h.unmount();
});

test('detail starts collapsed; close cancels pending body and restores full list',async()=>{
 const d=deferred();const h=await mount(backend({'/messages/1%3A1/body':()=>d.promise}));
 assert.equal(workspace(h).props['data-reader-open'],false);
 await h.event('打开 1:1');assert.equal(workspace(h).props['data-reader-open'],true);
 await h.event('关闭详情');assert.equal(workspace(h).props['data-reader-open'],false);
 assert.equal(h.get('邮件详情').props['aria-hidden'],true);assert.equal(h.get('邮件详情').props.inert,true);
 d.resolve({id:'1:1',text:'关闭后到达的正文'});await h.flush();assert.doesNotMatch(h.text(),/关闭后到达的正文/);assert.equal(flags(h).length,0);
 await h.unmount();
});

test('closing makes queued iframe load and pending attachment save stale',async()=>{
 const d=deferred();const h=await mount(backend({'/messages/1%3A1/body':()=>({id:'1:1',html:'<p>正文</p>',attachments:[{id:'a',name:'附件'}]}),'/messages/1%3A1/attachments/a':()=>d.promise}));
 await h.event('打开 1:1');const load=h.get('邮件正文').props.onLoad;
 await h.event('下载附件 a');await h.event('关闭详情');load();
 d.resolve({path:'C:/fixture/a',name:'附件'});await h.flush();assert.equal(flags(h).length,0);assert.equal(h.downloads.length,0);
 await h.unmount();
});

test('old exit transition cannot erase a freshly reopened message; Escape closes',async()=>{
 const h=await mount(backend({'/messages?view=inbox&page=1':()=>listing([message(),message('1:2')])}));
 await h.event('打开 1:1');await h.event('关闭详情');
 const transition=h.get('邮件详情').props.onTransitionEnd;
 assert.equal(typeof transition,'function');
 await h.event('打开 1:2');const target={};transition({target,currentTarget:target,propertyName:'opacity'});await h.flush();
 assert.equal(workspace(h).props['data-reader-open'],true);assert.match(h.text(),/主题 1:2/);
 await h.event('邮件详情','onKeyDown',{key:'Escape'});assert.equal(workspace(h).props['data-reader-open'],false);
 await h.unmount();
});

test('completed exit transition removes retained private body',async()=>{
 const h=await mount(backend());await h.event('打开 1:1');await h.event('关闭详情');
 const target={};await h.event('邮件详情','onTransitionEnd',{target,currentTarget:target,propertyName:'opacity'});
 assert.equal(h.all(n=>n.type==='pre').length,0);assert.equal(h.all(n=>n.type==='iframe').length,0);
 await h.unmount();
});
