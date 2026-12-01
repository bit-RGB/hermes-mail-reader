import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,backend,listing,message} from './frontend-harness.mjs';
test('HTML theme CSS requires a fresh random nonce and leaves email styles/scripts/network blocked',async()=>{
 const h=await mount(backend({'/messages?view=inbox&page=1':()=>listing([message(),message('1:2')]),'/messages/1%3A1/body':()=>({id:'1:1',html:'<p>正文</p>'}),'/messages/1%3A2/body':()=>({id:'1:2',html:'<p>另一封</p>'})}));
 await h.event('打开 1:1');const first=h.get('邮件正文').props;
 assert.equal(first.sandbox,'');assert.equal(first.referrerPolicy,'no-referrer');
 const nonce=first.srcDoc.match(/<style nonce="([a-f0-9]{32})">/);assert.ok(nonce);
 assert.ok(first.srcDoc.includes(`style-src 'nonce-${nonce[1]}'`));
 for(const rule of ["default-src 'none'","script-src 'none'","connect-src 'none'","img-src 'none'","frame-src 'none'"])assert.ok(first.srcDoc.includes(rule),rule);
 assert.doesNotMatch(first.srcDoc,/unsafe-inline|unsafe-eval|allow-same-origin|allow-scripts/);
 await h.event('打开 1:2');const second=h.get('邮件正文').props.srcDoc.match(/<style nonce="([a-f0-9]{32})">/);
 assert.ok(second);assert.notEqual(nonce[1],second[1]);await h.unmount();
});
