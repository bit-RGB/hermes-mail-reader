// Browser-only SDK stand-in. Never shipped/installed with the plugin.
import {createElement,useSyncExternalStore,createContext,useContext,useRef,useEffect} from 'react';
import {createPortal} from 'react-dom';
export const atom=initial=>{let value=initial;const listeners=new Set();return {get:()=>value,set:next=>{value=next;listeners.forEach(fn=>fn());},subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};};
export const host={state:{profile:atom('default'),gateway:atom('open')}};
export const useValue=atom=>useSyncExternalStore(atom.subscribe,atom.get);
export const ROUTES_AREA='routes',SIDEBAR_NAV_AREA='sidebar';
export const Button=props=>createElement('button',props),Input=props=>createElement('input',props);
// SDK UI contract substitute, not the real Hermes Dialog. Native dialog gives real
// browser modality/focus for integration checks; only production imports the SDK.
const DialogState=createContext(null);
export function Dialog({open,onOpenChange,children}) {return open?createElement(DialogState.Provider,{value:onOpenChange},createPortal(children,document.body)):null;}
export function DialogContent({children,style,onCloseAutoFocus,...props}) {
 const change=useContext(DialogState),ref=useRef(null);
 useEffect(()=>{const previous=document.activeElement;ref.current.showModal();return()=>{ref.current?.close();let prevented=false;onCloseAutoFocus?.({preventDefault(){prevented=true;}});if(!prevented&&previous?.isConnected)previous.focus();};},[]);
 return createElement('dialog',{...props,ref,role:'dialog','aria-modal':true,className:'sdk-dialog-fixture',
  style:{position:'fixed',inset:0,margin:'auto',height:'fit-content',padding:24,border:'1px solid var(--ui-stroke-secondary)',borderRadius:12,background:'var(--ui-bg)',color:'var(--ui-text-primary)',...style},
  onCancel:e=>{e.preventDefault();e.stopPropagation();change(false);},
  onClick:e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)change(false);}},
  createElement('style',null,'.sdk-dialog-fixture::backdrop{background:color-mix(in srgb,CanvasText 30%,transparent)}'),
  createElement('button',{'aria-label':'关闭弹窗',onClick:()=>change(false),style:{position:'absolute',right:10,top:8}},'×'),children);
}
export const DialogHeader=props=>createElement('header',props),DialogTitle=props=>createElement('h2',props),DialogDescription=props=>createElement('p',props);

let epoch=1;export const gatewayActivationEpoch=()=>epoch;export const switchEpoch=()=>epoch++;
const initial=()=>Array.from({length:56},(_,i)=>({id:`100:${56-i}`,uid:56-i,sender:['项目协作组','设备供应商','研究所办公室','采购协作组'][i%4],address:'sender@example.test',subject:['接口联调资料与确认事项','设备发货安排，请查阅','本周项目进度与下阶段安排','采购合同及物料清单'][i%4],date:'2026-10-28T07:42:00Z',unread:i%3!==0,starred:i%5===0}));
export const fixture={calls:[],downloads:[],links:[],offline:false,items:initial(),email:'demo@163.com'};
export const captureGatewayFileDownload=()=>{const captured=epoch;return async(path,name)=>{fixture.downloads.push({path,name,epoch:captured});};};
const counts=()=>({inbox:fixture.items.length,unread:fixture.items.filter(m=>m.unread).length,starred:fixture.items.filter(m=>m.starred).length});
function listing(url){const page=Number(url.searchParams.get('page')||1),view=url.searchParams.get('view'),q=url.searchParams.get('q')||'';const items=fixture.items.filter(m=>(!view||view==='inbox'||(view==='unread'?m.unread:m.starred))&&(!q||m.subject.includes(q)||m.sender.includes(q)));return {items:items.slice((page-1)*50,page*50).map(m=>({...m})),page,page_size:50,total:items.length,counts:counts(),last_refresh:null};}
export const ctx={os:{openExternal:async url=>fixture.links.push(url)},rest:async(path,opts={})=>{
 fixture.calls.push({path,method:opts.method||'GET'}); // Deliberately never retain account payload/secret.
 if(fixture.offline && path!=='/account' && !path.startsWith('/messages?'))throw {detail:{code:'OFFLINE',message:'模拟断网：主动联网操作失败；本地列表仍可用'}};
 const url=new URL(path,'http://fixture.invalid');
 if(path==='/account'){if(opts.method==='PUT'){fixture.email=opts.body.email;fixture.items=[];}return {configured:true,email:fixture.email,provider:fixture.email.endsWith('@126.com')?'126':'163',cache_notice:'本地列表和已打开正文缓存未加密；模拟数据不写磁盘'};}
 if(url.pathname==='/messages'||url.pathname==='/search'||path==='/refresh')return listing(url);
 if(path==='/flags'){return {results:opts.body.ids.map(id=>{const m=fixture.items.find(m=>m.id===id);if(!m)return {id,ok:false,unread:null,starred:null,error:{message:'邮件已失效'}};if(opts.body.flag==='seen')m.unread=!opts.body.value;else m.starred=opts.body.value;return {id,ok:true,unread:m.unread,starred:m.starred};})};}
 if(path.endsWith('/body')){const id=decodeURIComponent(path.split('/')[2]);return {id,html:Number(id.split(':')[1])%2?'<p>您好：</p><p>资料已整理完毕，请核对<strong>接口和状态定义</strong>。</p><ol><li>通讯接口与状态信号</li><li>异常处理和超时恢复</li></ol><p>谢谢。<br>项目协作组</p>':'',text:'您好：\n\n请查阅附件中的接口说明和确认清单。\n\n此为隔离测试样例，不是真实邮件。',links:[{label:'示例文档',url:'https://example.test/'}],attachments:[{id:'attachment-1',name:'接口确认清单.pdf',size:2048}]};}
 if(path.includes('/attachments/'))return {path:'C:/fixture/接口确认清单.pdf',name:'接口确认清单.pdf',size:2048};
 throw {detail:{message:'模拟接口未实现'}};
}};
