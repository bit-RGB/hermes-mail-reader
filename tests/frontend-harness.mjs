// Minimal deterministic React host: real plugin components, hook state/effects and event handlers.
// Not a browser/layout substitute. No third-party dependencies or mailbox traffic.
import { readFile } from 'node:fs/promises';
let serial = 0;
export const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; };
export async function mount(handler, options = {}) {
  const calls = [], downloads = [], links = [], events = [];
  let dirty = true, root, tree, current, cursor, epoch = 1;
  const instances = new Map();
  const atom = value => ({ value, get(){return this.value;}, set(next){this.value=next;dirty=true;} });
  const host = {state:{profile:atom('default'),gateway:atom('open')}};
  const react = {
    useState(initial){ const i=cursor++, owner=current; if(!(i in owner.slots)) owner.slots[i]=typeof initial==='function'?initial():initial;
      return [owner.slots[i], value=>{owner.slots[i]=typeof value==='function'?value(owner.slots[i]):value;dirty=true;}]; },
    useRef(initial){const i=cursor++;return current.slots[i]??=( {current:initial} );},
    useEffect(fn,deps){const i=cursor++,owner=current,old=owner.slots[i];if(!old || !deps || deps.some((v,j)=>!Object.is(v,old.deps[j]))){owner.slots[i]={deps,cleanup:old?.cleanup};owner.effects.push(()=>{owner.slots[i].cleanup?.();owner.slots[i].cleanup=fn();});}},
  };
  const jsx = (type,props,key) => ({type,props:props||{},key});
  const sdk = {host, atom, useValue:a=>a.get(), gatewayActivationEpoch:()=>epoch,
    ROUTES_AREA:'routes',SIDEBAR_NAV_AREA:'sidebar',Button:'button',Input:'input',
    captureGatewayFileDownload:()=>{if(options.captureDownloadError)throw Error('unavailable');const captured=epoch;events.push('capture');return async(path,name)=>{downloads.push({path,name,epoch:captured});events.push('save');};}};
  sdk.Dialog=props=>props.open?jsx('sdk-dialog',props):null;
  sdk.DialogContent=props=>jsx('section',{role:'dialog','aria-modal':true,...props});
  sdk.DialogHeader='header';sdk.DialogTitle='h2';sdk.DialogDescription='p';
  const id='mailHarness'+(++serial); globalThis[id]={react,sdk,jsx};
  const mod = (obj,names) => 'data:text/javascript,'+encodeURIComponent(names.map(n=>`export const ${n}=globalThis.${id}.${obj}.${n};`).join('\n'));
  let source = await readFile(new URL('../desktop/plugin.js',import.meta.url),'utf8');
  source = source.replaceAll("'@hermes/plugin-sdk'",JSON.stringify(mod('sdk',Object.keys(sdk)))).replaceAll("'react'",JSON.stringify(mod('react',Object.keys(react)))).replaceAll("'react/jsx-runtime'",JSON.stringify(mod('jsxModule',['jsx','jsxs'])));
  globalThis[id].jsxModule={jsx,jsxs:jsx};
  const plugin = await import('data:text/javascript,'+encodeURIComponent(source)+`#${serial}`);
  const registrations=[];
  const ctx={registerMany:r=>registrations.push(...r),rest:async(path,opts={})=>{calls.push({path,...opts});events.push(path);return handler(path,opts,calls);},os:{openExternal:async url=>{links.push(url);return options.openExternalResult ?? true;}}};
  const prefs = options.prefs ?? new Map([['language', 'zh-CN']]);
  // Pin the desktop locale for determinism (Node exposes the host's real navigator.language); tests drive language via prefs/options.
  Object.defineProperty(globalThis, 'navigator', { value: { language: options.locale ?? 'en-US' }, configurable: true, writable: true });
  ctx.storage = { get: (key, fallback) => prefs.get(key) ?? fallback, set: (key, value) => prefs.set(key, value) };
  ctx.register = row => {
    const i=registrations.findIndex(r=>r.id===row.id);
    if(i<0) registrations.push(row); else registrations[i]=row;
  };
  if (options.nativeSettings) ctx.registerSettingsPage = (page) => {
    if (typeof page.title !== 'string') throw Error('PluginSettingsPage requires a title');
    return ctx.register({...page, area:'settings'});
  };
  plugin.default.register(ctx);
  root=registrations.find(r=>r.area==='routes').render;
  const render = (node,path,visited) => {
    if(node==null || typeof node==='boolean') return null;
    if(Array.isArray(node)) return node.map((n,i)=>render(n,path+'/'+(n?.key??i),visited));
    if(typeof node!=='object')return node;
    if(typeof node.type==='function'){
      const key=path+':'+node.type.name+':'+(node.key??'');visited.add(key);
      const owner=instances.get(key)||{slots:[],effects:[]};instances.set(key,owner);current=owner;cursor=0;
      return render(node.type(node.props),key,visited);
    }
    return {...node,props:{...node.props,children:render(node.props.children,path+'/children',visited)}};
  };
  async function flush(){for(let n=0;n<35;n++){await Promise.resolve();if(dirty){dirty=false;const visited=new Set();tree=render(root(),'root',visited);for(const [key,owner] of instances){if(!visited.has(key)){owner.slots.forEach(s=>s?.cleanup?.());instances.delete(key);}}for(const owner of instances.values())for(const effect of owner.effects.splice(0))effect();} await new Promise(r=>setImmediate(r));if(!dirty)break;}return tree;}
  const all = (pred,node=tree,out=[])=>{if(Array.isArray(node)){node.forEach(n=>all(pred,n,out));}else if(node&&typeof node==='object'){if(pred(node))out.push(node);all(pred,node.props.children,out);}return out;};
  const text = (node=tree)=>Array.isArray(node)?node.map(text).join(' '):node&&typeof node==='object'?text(node.props.children):node==null?'':String(node);
  const get = label => {const found=all(n=>n.props['aria-label']===label || n.props['data-testid']===label);if(found.length!==1)throw Error(`Expected one ${label}, got ${found.length}. ${text()}`);return found[0];};
  await flush();
  return {plugin,registrations,calls,downloads,links,events,all,text,get,flush,
    async event(label,name='onClick',event={}){const n=get(label);if(n.props.disabled)throw Error('Disabled: '+label);const result=n.props[name]?.({preventDefault(){},stopPropagation(){},target:{},currentTarget:{},...event});await flush();return undefined;},
    async scope(profile='other',gateway='open'){host.state.profile.value=profile;host.state.gateway.value=gateway;epoch++;dirty=true;await flush();},
    epochOnly(){epoch++;},
    async show(area){root=registrations.find(r=>r.area===area).render;dirty=true;await flush();},
    async unmount(){for(const owner of instances.values())owner.slots.forEach(s=>s?.cleanup?.());instances.clear();delete globalThis[id];},
    ...options};
}
export const message = (id='1:1',extra={})=>({id,uid:1,sender:'发件人',address:'sender@example.test',subject:'主题 '+id,date:'2026-10-28T08:00:00Z',unread:true,starred:false,...extra});
export const listing = (items=[message()],extra={})=>({items,total:items.length,page:1,page_size:50,counts:{inbox:items.length,unread:items.length,starred:0},last_refresh:null,...extra});
export function backend(overrides={}) {return async(path,opts)=>{
  if(overrides[path])return overrides[path](opts);
  // Fixture refresh mirrors its configured inbox; explicit /refresh overrides still win.
  if(path==='/refresh' && overrides['/messages?view=inbox&page=1'])return overrides['/messages?view=inbox&page=1'](opts);
  if(path==='/account')return {configured:true,email:'demo@163.com',provider:'163',cache_notice:'缓存未加密'};
  if(path.startsWith('/messages?') || path==='/refresh' || path.startsWith('/search?'))return listing();
  if(path.endsWith('/body'))return {id:decodeURIComponent(path.split('/')[2]),text:'纯文本正文',html:'',links:[],attachments:[]};
  if(path==='/flags')return {results:opts.body.ids.map(id=>({id,ok:true,unread:opts.body.flag==='seen'?!opts.body.value:true,starred:opts.body.flag==='starred'?opts.body.value:false}))};
  throw Error('Unexpected '+path);
};}
