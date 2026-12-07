import test from 'node:test';
import assert from 'node:assert/strict';
import { backend, mount } from './frontend-harness.mjs';

test('default is English, and the fallback settings switch immediately and persist', async () => {
  const prefs = new Map();
  const ui = await mount(backend(), { prefs });
  assert.equal(ui.plugin.default.name, 'Mail Reader');
  const nav = () => ui.registrations.find(r => r.area === 'sidebar').data.label;
  assert.equal(nav(), 'Mail');
  ui.get('Inbox');
  await ui.event('Open 1:1');
  const messageBefore = ui.text(ui.get('mail-plain-body'));
  await ui.event('Account settings');
  const count = ui.calls.length;
  await ui.event('Language', 'onChange', { target: { value: 'zh-CN' } });
  ui.get('收件箱');
  ui.get('账号设置弹窗');
  assert.equal(nav(), '邮件');
  assert.equal(ui.calls.length, count);
  assert.equal(ui.text(ui.get('mail-plain-body')), messageBefore);
  await ui.unmount();

  const reloaded = await mount(backend(), { prefs });
  reloaded.get('收件箱');
  await reloaded.event('账号设置');
  await reloaded.event('界面语言', 'onChange', { target: { value: 'en' } });
  reloaded.get('Inbox');
  assert.equal(prefs.get('language'), 'en');
  await reloaded.unmount();
});

test('the account dialog offers the switch even on newer hosts, and invalid preferences default to English', async () => {
  const ui = await mount(backend(), { prefs: new Map([['language', 'not-a-locale']]), nativeSettings: true });
  ui.get('Inbox');
  assert.equal(ui.registrations.some(r => r.area === 'settings'), false);
  await ui.event('Account settings');
  await ui.event('Language', 'onChange', { target: { value: 'zh-CN' } });
  ui.get('界面语言');
  await ui.event('关闭设置');
  ui.get('收件箱');
  await ui.unmount();
});

test('existing error messages change locale without refreshing or exposing raw errors', async () => {
  const handler = backend();
  const ui = await mount((path, opts) => {
    if (path === '/accounts') throw { detail: { code: 'AUTH_FAILED', message: '邮箱登录或客户端服务受限。' }, message: 'DO NOT DISPLAY' };
    return handler(path, opts);
  }, { prefs: new Map() });
  await ui.event('Account settings');
  await ui.event('Email address', 'onChange', { target: { value: 'demo@163.com' } });
  await ui.event('Email authorization code', 'onChange', { target: { value: 'test-code' } });
  await ui.event('Save account');
  assert.match(ui.text(), /Check the authorization code/);
  const count = ui.calls.length;
  await ui.event('Language', 'onChange', { target: { value: 'zh-CN' } });
  assert.match(ui.text(), /邮箱登录或客户端服务受限/);
  assert.doesNotMatch(ui.text(), /DO NOT DISPLAY|test-code/);
  assert.equal(ui.calls.length, count);
  await ui.unmount();
});

test('a mismatched message body produces a localized warning without confirming read status', async () => {
  const ui = await mount(backend({ '/messages/1%3A1/body': () => ({ id: '1:2', text: 'wrong message' }) }), { prefs: new Map() });
  await ui.event('Open 1:1');
  assert.match(ui.text(), /message ID did not match/);
  assert.doesNotMatch(ui.text(), /wrong message/);
  assert.equal(ui.calls.some(c => c.path === '/flags'), false);
  await ui.unmount();
});

test('the fallback language setting remains available when the mailbox backend is unavailable', async () => {
  const ui = await mount(backend({ '/account': () => { throw Error('offline'); } }), { prefs: new Map() });
  await ui.event('Account settings');
  assert.equal(ui.get('Save account').props.disabled, true);
  await ui.event('Language', 'onChange', { target: { value: 'zh-CN' } });
  ui.get('账号设置弹窗');
  await ui.unmount();
});

test('with no stored preference the language follows the desktop locale, and a stored choice wins', async () => {
  const zh = await mount(backend(), { prefs: new Map(), locale: 'zh-CN' });
  assert.equal(zh.registrations.find(r => r.area === 'sidebar').data.label, '邮件');
  zh.get('收件箱');
  await zh.unmount();
  const en = await mount(backend(), { prefs: new Map(), locale: 'en-US' });
  assert.equal(en.registrations.find(r => r.area === 'sidebar').data.label, 'Mail');
  en.get('Inbox');
  await en.unmount();
  const override = await mount(backend(), { prefs: new Map([['language', 'en']]), locale: 'zh-CN' });
  assert.equal(override.registrations.find(r => r.area === 'sidebar').data.label, 'Mail');
  await override.unmount();
});