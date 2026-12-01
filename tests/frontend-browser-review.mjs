// Reviewer regressions in the real renderer, fixture REST only.
export async function reviewSmoke(){
 const {ctx,fixture}=await import('./frontend-browser-sdk.mjs');
 const original=ctx.rest, checks=[];const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const node=label=>document.querySelector(`[aria-label="${label}"]`);
 const check=(name,ok,details={})=>{checks.push({name,ok:!!ok,...details});if(!ok)throw Error(name+JSON.stringify(details));};
 const seed=fixture.items.slice(0,5).map(m=>({...m,unread:true,starred:false,subject:'x'}));let inserted=false;
 const listing=(items,page)=>({items:items.slice((page-1)*2,page*2).map(m=>({...m})),page,page_size:2,total:items.length,counts:{inbox:fixture.items.length,unread:fixture.items.filter(m=>m.unread).length,starred:0},last_refresh:null});
 ctx.rest=async(path,opts={})=>{
  const url=new URL(path,'http://fixture.invalid'),page=Number(url.searchParams.get('page')||1);
  if(path.startsWith('/messages?view=unread&')||path.startsWith('/search?q=x&')){
   fixture.calls.push({path,method:opts.method||'GET'});
   if(url.pathname==='/search'){
    if(page===2&&!inserted){fixture.items.unshift({...seed[0],id:'100:999',uid:999});inserted=true;}
    return listing(fixture.items,page);
   }
   return listing(fixture.items.filter(m=>m.unread),page);
  }
  return original(path,opts);
 };
 try{
  fixture.items=seed.slice(0,3).map(m=>({...m}));
  const scroll=node('邮件列表滚动区');scroll.style.display='none';node('未读').click();await wait(100);
  node('打开 100:56').click();await wait(320);node('打开 100:55').click();await wait(380);
  check('all loaded unread rows can disappear while one server row remains',document.querySelectorAll('tbody tr').length===0&&fixture.items.filter(m=>m.unread).length===1);
  check('remaining mail is not declared absent',!document.querySelector('.mr-empty').innerText.includes('没有邮件'));
  scroll.style.display='';await wait(220);
  check('resize observer refills empty visible viewport without scroll gesture',document.querySelectorAll('tbody tr').length===1&&!!node('打开 100:54')&&fixture.calls.some(c=>c.path==='/messages?view=unread&page=1&remote=true'));
  check('viewport refill retains the opened reader',node('邮件详情').getAttribute('aria-hidden')==='false'&&!!node('邮件正文'));
  fixture.items=seed.map(m=>({...m}));
  const input=node('搜索发件人或标题');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'x');input.dispatchEvent(new Event('input',{bubbles:true}));await wait(30);document.querySelector('form').requestSubmit();await wait(350);
  const paths=fixture.calls.filter(c=>c.path.startsWith('/search?q=x&')).map(c=>c.path);
  check('overlapping live search advances through source pages once',JSON.stringify(paths)===JSON.stringify(['/search?q=x&page=1','/search?q=x&page=2','/search?q=x&page=3']),{paths});
  check('overlapping search still exposes every original result',document.querySelectorAll('tbody tr').length===5&&seed.every(m=>!!node('打开 '+m.id)));
  const count=fixture.calls.length;scroll.dispatchEvent(new Event('scroll'));await wait(100);
  check('source end terminates even when deduped count is below new server total',fixture.calls.length===count&&!node('重试加载'),{visible:document.querySelectorAll('tbody tr').length,serverTotal:fixture.items.length});
  return {renderer:'React/Chromium; mutable in-memory SDK/REST fixtures',checks};
 }finally{ctx.rest=original;const scroll=node('邮件列表滚动区');if(scroll)scroll.style.display='';}
}
