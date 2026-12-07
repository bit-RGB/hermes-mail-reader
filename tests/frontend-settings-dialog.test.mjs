import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,listing,message,backend,deferred} from './frontend-harness.mjs';
const A='aaaaaaaaaaaaaaaa', B='bbbbbbbbbbbbbbbb';
function fixture(options={}) {
 const state={accounts:[{id:A,email:'first@163.com',provider:'163'}]};
 const meta=()=>({configured:true,...state.accounts[0],accounts:state.accounts.map(x=>({...x})),cache_notice:'缓存未加密'});
 const handler=backend({'/account':()=>meta(),'/accounts':async opts=>{
   if(options.pending)await options.pending.promise;
   if(options.error)throw {detail:{message:'模拟保存失败'}};
   state.accounts.push({id:B,email:opts.body.email,provider:'126'});return meta();
 }});
 const scopedHandler=(path,opts)=>{const route=new URL(path,'https://fixture.invalid').pathname;if(route==='/messages'||route==='/refresh')return listing([message(A+':77:1',{unread:false})]);if(route.endsWith('/body'))return {id:A+':77:1',text:'纯文本正文',html:'',links:[],attachments:[]};return handler(path,opts);};
 return {state,handler:scopedHandler,meta};
}
const requireModal=h=>{const dialogs=h.all(n=>n.type==='sdk-dialog');assert.equal(dialogs.length,1,'settings must use the SDK Dialog, not an inline section');return dialogs[0];};
const fill=async h=>{await h.event('邮箱地址','onChange',{target:{value:'second@126.com'}});await h.event('邮箱授权码','onChange',{target:{value:'synthetic-dialog-code'}});};

test('settings opens a controlled SDK dialog with native header and unchanged reader',async()=>{
 const f=fixture(),h=await mount(f.handler);await h.event('打开 '+A+':77:1');const n=h.calls.length;
 await h.event('账号设置');const dialog=requireModal(h);assert.equal(dialog.props.open,true);
 assert.equal(h.get('账号设置弹窗').props.role,'dialog');assert.match(h.text(h.get('账号设置弹窗')),/账号设置.*163.*126/);
 h.get('已添加账号');h.get('邮箱地址');assert.match(h.text(),/纯文本正文/);assert.equal(h.calls.length,n);await h.unmount();
});
test('explicit close clears both private fields and reopening starts blank',async()=>{
 const h=await mount(fixture().handler);await h.event('账号设置');requireModal(h);await fill(h);await h.event('关闭设置');
 assert.equal(h.all(n=>n.props['aria-label']==='邮箱授权码').length,0);await h.event('账号设置');requireModal(h);
 assert.equal(h.get('邮箱地址').props.value,'');assert.equal(h.get('邮箱授权码').props.value,'');await h.unmount();
});
test('SDK controlled dismissal handles Escape and X through shared field cleanup',async()=>{
 const h=await mount(fixture().handler);await h.event('账号设置');await fill(h);const dialog=requireModal(h);
 dialog.props.onOpenChange(false);await h.flush();assert.equal(h.all(n=>n.props.role==='dialog').length,0);
 await h.event('账号设置');assert.equal(h.get('邮箱地址').props.value,'');assert.equal(h.get('邮箱授权码').props.value,'');await h.unmount();
});
test('successful add remains in the dialog with visible status and no refresh or selection',async()=>{
 const f=fixture(),h=await mount(f.handler);await h.event('打开 '+A+':77:1');await h.event('账号设置');requireModal(h);await fill(h);const n=h.calls.length;
 await h.event('保存账号');requireModal(h);assert.deepEqual(h.calls.slice(n).map(c=>c.path),['/accounts']);
 assert.match(h.text(h.get('账号设置弹窗')),/账号已添加/);assert.equal(f.state.accounts.length,2);assert.equal(h.get('邮箱授权码').props.value,'');assert.match(h.text(),/纯文本正文/);await h.unmount();
});
test('save error is readable inside the modal without leaking the authorization code',async()=>{
 const h=await mount(fixture({error:true}).handler);await h.event('账号设置');requireModal(h);await fill(h);await h.event('保存账号');
 assert.match(h.text(h.get('账号设置弹窗')),/模拟保存失败/);assert.doesNotMatch(h.text(),/synthetic-dialog-code/);assert.equal(h.get('邮箱授权码').props.value,'');await h.unmount();
});
test('closing during submitted save is possible and completion does not reopen the dialog',async()=>{
 const pending=deferred(),f=fixture({pending}),h=await mount(f.handler);await h.event('账号设置');requireModal(h);await fill(h);await h.event('保存账号');
 assert.equal(h.get('关闭设置').props.disabled,false);await h.event('关闭设置');assert.equal(h.all(n=>n.props.role==='dialog').length,0);
 pending.resolve();await h.flush();assert.equal(f.state.accounts.length,2);assert.equal(h.all(n=>n.props.role==='dialog').length,0);
 await h.event('账号设置');assert.equal(h.get('邮箱授权码').props.value,'');assert.equal(h.get('邮箱地址').props.value,'');await h.unmount();
});
test('SDK close autofocus explicitly restores the external settings trigger',async()=>{
 const h=await mount(fixture().handler);await h.event('账号设置');const content=h.get('账号设置弹窗');
 assert.equal(typeof content.props.onCloseAutoFocus,'function','an external button is not a DialogTrigger');
 let focused=0,prevented=false;h.get('邮件').props.ref.current={querySelector:selector=>{assert.equal(selector,'[data-mail-settings-trigger]');return {focus:()=>focused++};}};
 content.props.onCloseAutoFocus({preventDefault(){prevented=true;}});assert.equal(focused,1);assert.equal(prevented,true);await h.unmount();
});

test('pending-save dismissal focuses the page when the settings trigger is disabled',async()=>{
 const pending=deferred(),h=await mount(fixture({pending}).handler);await h.event('账号设置');await fill(h);await h.event('保存账号');
 assert.equal(h.get('账号设置').props.disabled,true);const callback=h.get('账号设置弹窗').props.onCloseAutoFocus;
 let pageFocus=0,disabledFocus=0;const page=h.get('邮件');page.props.ref.current={querySelector:()=>({disabled:true,focus:()=>disabledFocus++}),focus:()=>pageFocus++};
 await h.event('关闭设置');callback({preventDefault(){}});assert.equal(pageFocus,1);assert.equal(disabledFocus,0);assert.equal(page.props.tabIndex,-1);
 pending.resolve();await h.flush();assert.equal(h.all(n=>n.props.role==='dialog').length,0);await h.unmount();
});

