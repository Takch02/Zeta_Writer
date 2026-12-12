const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const base = path.resolve(__dirname, '../dist');
const read = (file) => readFileSync(path.join(base, file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));

test('팝업과 독립 체험방의 빌드 결과의 모든 로컬 경로가 연결된다', () => {
  const popup = manifest.action.default_popup;
  const guide = 'guide/guide.html';
  for (const entry of [popup, guide]) {
    const html = read(entry);
    const assets = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
      .filter(([, url]) => {
        if (url.startsWith('#')) {
          assert.ok(html.includes('id="' + url.slice(1) + '"'), url);
          return false;
        }
        return url !== 'https://zeta-ai.io/ko/rooms';
      })
      .map((m) => path.posix.join(path.posix.dirname(entry), m[1]));
    if (entry === popup) {
      assert.ok(!assets.includes(guide));
      assert.doesNotMatch(html, /id="spacing"/);
      assert.match(html, /<details>[^]*id="clear"[^]*<\/details>/);
    }
    assert.ok(assets.some((file) => file.endsWith('.js')));
    for (const file of assets) {
      assert.ok(!file.startsWith('../') && existsSync(path.join(base, file)), file);
      if (file.endsWith('.js')) new vm.Script(read(file));
    }
  }
});

test('오프라인 페이지에는 배포한 체험방과 동일한 스크립트와 스타일이 들어 있다', () => {
  const html = read('../index.html');
  assert.doesNotMatch(html, /<script src=|<link rel="stylesheet"/);
  assert.ok(html.includes(read('guide/guide.js')));
  assert.ok(html.includes(read('guide/guide.css')));
  assert.equal(html.match(/src="data:image\/svg\+xml;base64,/g).length, 2);
});

test('빌드한 팝업은 설정과 삭제 요청을 올바른 발신 경로로 워커에 보낸다', async () => {
  class HTMLInputElement {}
  const controls = {};
  const clear = { dataset: {} },
    status = {};
  const document = {
    getElementById: (id) => (controls[id] ??= new HTMLInputElement()),
    querySelector: (s) => (s === '#clear' ? clear : status),
  };
  let handle;
  const data = { 'profile:봄': [], 'roomPlot:1': {} };
  const session = { 'seen:1': ['하늘'] };
  const area = (values) => ({
    get: async (keys) => ({ ...keys, ...values }),
    set: async (update) => Object.assign(values, update),
    remove: async (keys) => keys.forEach((key) => delete values[key]),
    clear: async () => Object.keys(values).forEach((key) => delete values[key]),
  });
  const runtime = {
    id: 'writer',
    getURL: (file) => 'chrome-extension://writer/' + file,
    onMessage: {
      addListener: (fn) => {
        handle = fn;
      },
    },
    sendMessage: (msg) =>
      new Promise((resolve) =>
        handle(
          msg,
          { id: runtime.id, url: runtime.getURL(manifest.action.default_popup) },
          resolve,
        ),
      ),
  };
  const chrome = { runtime, storage: { local: area(data), session: area(session) } };
  vm.runInNewContext(read(manifest.background.service_worker), { chrome });
  vm.runInNewContext(read(manifest.action.default_popup.replace('.html', '.js')), {
    chrome,
    document,
    HTMLInputElement,
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controls.profiles.checked, true);
  controls.profiles.checked = false;
  await controls.profiles.onchange();
  assert.equal(data.profiles, false);
  assert.equal(data['profile:봄'], undefined);
  assert.equal(data['roomPlot:1'], undefined);
  assert.deepEqual(Object.keys(session), ['seen:1']);
  await clear.onclick();
  assert.ok(session['seen:1']);
  await clear.onclick();
  assert.deepEqual(session, {});
  assert.equal(data.rosterReset, 1);
});
