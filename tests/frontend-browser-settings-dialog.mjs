// Synthetic integration only: real React + Chromium, SDK Dialog contract substitute.
import {ctx,host,switchEpoch} from './frontend-browser-sdk.mjs';
export async function settingsSmoke(){
 const checks=[],calls=[],A='aaaaaaaaaaaaaaaa',B='bbbbbbbbbbbbbbbb',accounts=[{id:A,email:'dialog-fixture@163.com',provider:'163'}];
 const wait=ms=>new Promise(r=>setTimeout(r,ms)),node=label=>document.querySelector(`[aria-label="${label}"]`);
 const check=(name,ok,details={})=>{checks.push({name,ok:!!ok,...details});if(!ok)throw Error(name+' '+JSON.stringify(details));};
 const meta=()=>({configured:true,...accounts[0],accounts:accounts.map(x=>({...x})),cache_notice:'合成测试；未连接真实邮箱'});
 ctx.rest=async(path,opts={})=>{
  const route=new URL(path,'https://fixture.invalid').pathname;calls.push({path,method:opts.method||'GET'});
  if(route==='/account')return meta();
  if(route==='/accounts'){if(accounts.some(x=>x.email===opts.body.email))throw {detail:{message:'该账号已添加'}};accounts.push({id:B,email:opts.body.email,provider:'126'});return meta();}
  if(route==='/messages'||route==='/refresh')return {items:[{id:A+':77:1',subject:'设置弹窗测试邮件（合成）',sender:'Fixture',address:'fixture@example.test',date:'2026-10-30T00:00:00Z',unread:false,starred:false}],total:1,page:1,page_size:50,counts:{inbox:1,unread:0,starred:0}};
  if(route.endsWith('/body'))return {id:A+':77:1',html:'',text:'打开设置不会关闭这封合成邮件。',attachments:[],links:[]};
  throw Error('Unexpected synthetic route '+route);
 };
 switchEpoch();host.state.profile.set('settings-dialog-fixture');await wait(250);node('打开 '+A+':77:1').click();await wait(300);
 const workspace=document.querySelector('.mr-workspace'),before=workspace.getBoundingClientRect(),frame=node('mail-plain-body'),n=calls.length;
 const open=async()=>{node('账号设置').focus();node('账号设置').click();await wait(60);};
 await open();let dialog=node('账号设置弹窗'),r=dialog.getBoundingClientRect(),after=workspace.getBoundingClientRect();
 check('SDK contract dialog is modal and portaled out of the mail layout',dialog.matches(':modal')&&dialog.parentElement===document.body&&!!node('已添加账号'));
 check('opening settings preserves mail layout and performs no requests',['x','y','width','height'].every(k=>Math.abs(before[k]-after[k])<.5)&&calls.length===n&&node('mail-plain-body')===frame);
 check('dialog is centered and bounded by the viewport',Math.abs(r.x+r.width/2-innerWidth/2)<1&&Math.abs(r.y+r.height/2-innerHeight/2)<1&&r.x>=0&&r.bottom<=innerHeight,{bounds:{x:r.x,y:r.y,width:r.width,height:r.height}});
 check('initial focus is inside the dialog',dialog.contains(document.activeElement));
 const value=(label,text)=>{const input=node(label);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,text);input.dispatchEvent(new Event('input',{bubbles:true}));};
 value('邮箱地址','second-fixture@126.com');value('邮箱授权码','synthetic-modal-code');await wait(20);node('关闭设置').click();await wait(40);check('explicit close dismisses the modal',!node('账号设置弹窗'));
 await open();check('reopening starts with both private fields empty',node('邮箱地址').value===''&&node('邮箱授权码').value==='');
 value('邮箱地址','second-fixture@126.com');value('邮箱授权码','synthetic-modal-code');await wait(20);const start=calls.length;node('保存账号').click();await wait(100);dialog=node('账号设置弹窗');
 check('save does not refresh or select and preserves the open message',JSON.stringify(calls.slice(start).map(x=>x.path))===JSON.stringify(['/accounts'])&&node('mail-plain-body')===frame&&!!dialog);
 check('success and new account are readable inside the dialog',dialog.textContent.includes('账号已添加')&&node('已添加账号').textContent.includes('second-fixture@126.com')&&node('邮箱授权码').value==='');
 value('邮箱地址','dialog-fixture@163.com');value('邮箱授权码','synthetic-duplicate-code');await wait(20);node('保存账号').click();await wait(80);
 check('failed save is visible in the dialog with no secret retained',dialog.textContent.includes('该账号已添加')&&!dialog.textContent.includes('synthetic-duplicate-code')&&node('邮箱授权码').value==='');
 node('关闭弹窗').click();await wait(40);check('SDK close callback dismisses and returns focus',!node('账号设置弹窗')&&document.activeElement===node('账号设置'));
 await open();document.documentElement.dataset.theme='dark';document.body.style.fontSize='16px';await wait(70);
 check('portaled settings follow the host theme',getComputedStyle(node('账号设置表单')).color===getComputedStyle(document.body).color);
 check('portaled settings inherit the host font',getComputedStyle(node('账号设置表单')).fontFamily===getComputedStyle(document.body).fontFamily&&getComputedStyle(node('账号设置表单')).fontSize==='16px');
 window.settingsDialogEvidence={renderer:'React 19.2 + Chromium; SDK/REST fixtures, not real Hermes mounting',checks,calls};return window.settingsDialogEvidence;
}
