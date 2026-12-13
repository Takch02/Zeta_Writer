// Component contract tests for the actual view + MV3 scripts, with a minimal in-memory DOM.
// This does not emulate Chrome layout, IME processing, permissions or the Zeta backend.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {load}=require('./modules.cjs');
const run = (ctx, file) =>
  vm.runInContext(readFileSync(path.join(__dirname, '../dist', file + '.js'), 'utf8'), ctx, {
    filename: file + '.js',
  });
const outer = { origin: 'https://zeta-ai.io', tab: { id: 88 }, frameId: 0 };
const frame = { origin: 'https://frame.pingpong.ai', tab: { id: 88 }, frameId: 3 };
function browser() {
  let room = { room: 'abc', title: '테스트', plot:'x' },
    handler;
  const area = () => ({
    data: {},
    async get(keys) {
      if (typeof keys === 'string') return { [keys]: this.data[keys] };
      return { ...keys, ...this.data };
    },
    async clear() { this.data = {}; },
    async remove(keys) { for (const key of keys) delete this.data[key]; },
    async set(data) {
      Object.assign(this.data, data);
    },
  });
  const chrome = {
    storage: { local: area(), session: area() },
    runtime: {
      id: "writer", getURL: path => "chrome-extension://writer/" + path,
      onMessage: {
        addListener(fn) {
          handler = fn;
        },
      },
    },
    tabs: {
      async sendMessage(tab, msg, opt) {
        assert.equal(tab, 88);
        if (msg.type === 'readRoom') {
          assert.equal(opt.frameId, 0);
          return { ...room };
        }
      },
    },
  };
  const ctx = vm.createContext({ chrome });
  run(ctx, 'background/worker');
  const call = (msg, sender = frame) => new Promise((resolve) => handler(msg, sender, resolve));
  return { call, chrome, room };
}
test('워커는 같은 탭의 상위 문서에서 방을 조회하고, 공개 소개를 로컬에 기록', async () => {
  const { call, chrome, room } = browser();
  await call({ type: 'profile', title: '테스트', plot: 'x', cards: [{ name: '봄' }] }, outer);
  assert.equal((await call({ type: 'context' })).cards[0].name, '봄');
  assert.equal(chrome.storage.local.data.profileRevision, 1);
  assert.ok(chrome.storage.local.data['profile:테스트']);
  assert.deepEqual(chrome.storage.session.data, {});
  room.title = '다른 작품';
  assert.equal((await call({ type: 'context' })).cards.length, 0);
  room.room = '';
  assert.equal(await call({ type: 'context' }), null);
});
test('동명 작품은 자동 연결하지 않고 외부 발신 요청은 거부', async () => {
  const { call } = browser();
  for (const plot of ['a', 'b'])
    await call({ type: 'profile', title: '테스트', plot, cards: [{ name: plot }] }, outer);
  assert.equal((await call({ type: 'context' })).cards.length, 0);
  assert.equal(
    await call({ type: 'context' }, { ...frame, origin: 'https://unrelated.invalid' }),
    undefined,
  );
});
test('공개 소개 저장을 끈 경우 수집하지 않음', async () => {
  const { call, chrome } = browser();
  chrome.storage.local.data.profiles = false;
  await call({ type: 'profile', title: '테스트', plot: 'x', cards: [{ name: '봄' }] }, outer);
  assert.deepEqual(chrome.storage.session.data, {});
});
class Element {
  constructor(tag) {
    this.tag = tag;
    this.style = {};
    this.attrs = {};
    this.listeners = {};
    this.children = [];
    this.textContent = '';
    this.classList = {
      toggle: (key, on) => {
        const c = new Set((this.className || '').split(' '));
        if (on) c.add(key);
        else c.delete(key);
        this.className = [...c].join(' ');
      },
    };
    this.isConnected = true;
    this.offsetWidth = 410;
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  setAttribute(k, v) {
    this.attrs[k] = v;
  }
  toggleAttribute(k, v) {
    this.attrs[k] = v;
  }
  get lastChild() {
    return this.children.at(-1);
  }
  append(...arr) {
    for (const e of arr)
      if (typeof e === 'string') this.textContent += e;
      else {
        e.parentElement = this;
        this.children.push(e);
      }
  }
  prepend(e) {
    e.parentElement = this;
    this.children.unshift(e);
  }
  replaceChildren(...els) {
    // Removing a focused subtree leaves the document body active.
    if (this.doc && this.descendants().includes(this.doc.activeElement))
      this.doc.activeElement = this.doc.body;
    this.children = [];
    this.append(...els);
  }
  before(e) {
    const p = this.parentElement;
    e.parentElement = p;
    p.children.splice(p.children.indexOf(this), 0, e);
  }
  remove() {
    this.isConnected = false;
    if (this.parentElement)
      this.parentElement.children = this.parentElement.children.filter((x) => x !== this);
  }
  descendants() {
    return this.children.flatMap((c) => [c, ...c.descendants()]);
  }
  querySelectorAll(q) {
    if (q.includes('[data-speaker-name]')) return this.labels || [];
    if (q === 'textarea') return this.descendants().filter((c) => c.tag === 'textarea');
    if (q.startsWith('.'))
      return this.descendants().filter((c) => c.className?.split(' ').includes(q.slice(1)));
    if (q === '[aria-label="Chat messages"] button img[alt]')
      return this.images || [{ alt: '수원' }, { alt: '별하' }];
    return [];
  }
  querySelector(q) {
    return this.querySelectorAll(q)[0];
  }
  closest() {
    return null;
  }
  attachShadow() {
    this.shadowRoot = new Element('shadow');
    return this.shadowRoot;
  }
  addEventListener(k, fn, opts) {
    (this.listeners[k] ??= new Set()).add(fn);
    opts?.signal?.addEventListener('abort', () => this.listeners[k].delete(fn));
  }
  dispatchEvent(e) {
    const obj = {
      target: this,
      composedPath() { return [this.target]; },
      preventDefault() {
        this.prevented = true;
      },
      stopImmediatePropagation() {
        this.stopped = true;
      },
      ...e,
    };
    for (const fn of this.listeners[obj.type] || []) fn(obj);
    return obj;
  }
  click() {
    this.dispatchEvent({ type: 'click' });
  }
  getBoundingClientRect() {
    return { width: this.offsetWidth };
  }
  setSelectionRange(a, b) {
    this.selectionStart = a;
    this.selectionEnd = b;
  }
  focus() {
    this.doc.activeElement = this;
  }
  blur() {
    if (this.doc.activeElement !== this) return;
    this.doc.activeElement = this.doc.body;
    this.dispatchEvent({type:'blur'});
  }
  scrollIntoView() {}
  get value() {
    return this.val || '';
  }
  set value(v) {
    this.val = v;
  }
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
const lookup = (key, extra = {}) => key('/', {code:'Slash', ...extra});
async function mounted(failSettings = false, entry = false) {
  const doc = new Element('doc'),
    body = new Element('body'),
    box = new Element('box'),
    row = new Element('row'),
    area = new Element('area'),
    input = new Element('textarea');
  doc.body = body;
  doc.hasFocus = () => true;
  doc.append(body);
  body.append(box);
  box.append(row);
  row.append(area);
  area.append(input);
  input.placeholder = '내용 입력하기';
  input.maxLength = 5000;
  input.setSelectionRange(0, 0);
  doc.createElement = (tag) => Object.assign(new Element(tag), { doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.execCommand = () => false;
  input.doc = doc;
  input.focus();
  const { call, chrome, room } = browser();
  if (failSettings) {
    const local = chrome.storage.local;
    const get = local.get;
    local.get = async function(keys) {
      if (keys.tab) {
        local.get = get;
        throw Error('temporary failure');
      }
      return get.call(this,keys);
    };
  }
  let refresh, storageChange;
  let observe, mutateComposer;
  const frame = new Element('window');
  const parentWindow = {};
  if (entry) {
    input.blur();
    frame.top = parentWindow;
    parentWindow.requests = 0;
    parentWindow.postMessage = data => {
      if (data === 'zw:composer-ready') parentWindow.requests++;
    };
  }
  const context = vm.createContext({
    innerHeight: 720,
    innerWidth: 480,
    AbortController,
    clearTimeout,
    setTimeout,
    setInterval: () => {},
    document: doc,
    top: parentWindow,
    window: frame,
    IntersectionObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(node) { frame.reveal = () => this.fn([{target:node, isIntersecting:true}]); }
      disconnect() { frame.reveal = null; }
    },
    HTMLTextAreaElement: Element,
    InputEvent: class {
      constructor(type) {
        this.type = type;
      }
    },
    location: { hostname: 'frame.pingpong.ai' },
    MutationObserver: class {
      constructor(fn) {
        this.fn = fn;
      }
      observe(node, options) {
        if (options.attributeFilter?.includes('alt')) observe = this.fn;
        if (options.attributeFilter?.includes('readonly')) mutateComposer = this.fn;
      }
    },
    getComputedStyle: (e) => ({
      backgroundColor: 'rgb(33, 33, 34)',
      display: 'flex',
      flexDirection: e === box ? 'column' : 'row',
    }),
    chrome: {
      storage: { ...chrome.storage, onChanged: { addListener(fn) { storageChange = fn; } } },
      runtime: { id: 'writer', sendMessage: call, onMessage: { addListener: (f) => (refresh = f) } },
    },
  });
  // Exercise the actual injection order, including the outer-page guards.
  const manifest = require('../dist/manifest.json');
  for (const file of manifest.content_scripts[0].js) run(context, file.slice(0, -3));
  await tick();
  const type = (value) => {
    input.value = value;
    input.setSelectionRange(value.length, value.length);
    input.dispatchEvent({ type: 'input' });
  };
  const key = (key, other = {}) => doc.dispatchEvent({ type: 'keydown', target: input, key, ...other });
  const host = () => box.children.find((n) => n.tag === 'zeta-writer');
  const root = () => host().shadowRoot;
  const button = (label) =>
    root()
      .descendants()
      .find((n) => n.attrs['aria-label'] === label);
  const update = async () => {
    refresh({ type: 'refreshWriter' });
    await tick();
  };
  const change = async (names) => {
    doc.images = names.map((alt) => typeof alt === "string" ? { alt } : alt);
    observe();
    await new Promise((resolve) => setTimeout(resolve, 130));
    await tick();
  };
  const search = (value) => {
    const field = root().querySelector('.search');
    field.value = value;
    field.dispatchEvent({ type: 'input' });
    return field;
  };
  return { parentWindow, doc, input, host, root, type, key, button, update, box, room, chrome, change, search, frame, mutateComposer, storageChange };
}
test('실제 뷰 연결부터 Tab 입력, 메뉴 선택, Enter 전달까지', async () => {
  const { key, type, input, root, button } = await mounted();
  assert.ok(button('지문 넣기 또는 나가기'));
  type('안녕 ');
  assert.ok(key('Tab').prevented);
  assert.equal(input.value, '안녕 **');
  assert.equal(input.selectionStart, 4);
  key('Tab');
  assert.equal(input.value, '안녕 ');
  type('/웃');
  assert.equal(root().querySelectorAll('.row').length, 0);
  assert.equal(key('Enter').prevented, undefined);
  assert.equal(input.value, '/웃');
  type('초안 ');
  assert.ok(lookup(key).prevented);
  const field = root().querySelector('.search');
  field.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  field.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(root().querySelector('.roster-title').textContent, '별하');
  assert.equal(input.value, '초안 ');
  assert.ok(key('Escape').prevented);
  assert.equal(key('Escape').prevented, undefined);
  assert.equal(root().querySelector('.panel').hidden, true);
  assert.equal(input.value, '초안 ');
  assert.equal(key('Enter', { isComposing: true }).prevented, undefined);
});
test('메모 UI를 없애고 이전 메모가 공개 프로필을 가리지 않음', async () => {
  const { type, button, update, box, room, chrome, host, input, root } = await mounted();
  chrome.storage.local.data['notes:abc'] = [{ name: '별하', text: '이전 메모' }];
  const text =
    '외모: ' + '단정한 인상. '.repeat(65) + '\n성격: 쾌활하다. 낯을 가린다.\n기타: 마지막 문장.';
  chrome.storage.local.data['profile:테스트'] = [{ plot: 'x', cards: [{ name: '별하', text }] }];
  await update();
  type('안녕');
  button('등장인물 목록').click();
  assert.equal(button('별하 편집'), undefined);
  assert.equal(button('별하 소개 보기').title, '');
  assert.equal(
    button('별하 소개 보기').querySelector('.excerpt').textContent,
    '쾌활하다. 낯을 가린다.',
  );
  button('별하 소개 보기').click();
  assert.deepEqual(root().querySelectorAll('.term').map(t => t.textContent), ['외모', '성격', '기타']);
  assert.equal(root().querySelectorAll('.description').at(-1).textContent, '마지막 문장.');
  assert.equal(input.value, '안녕');
  room.room = 'second';
  await update();
  assert.equal(root().querySelector('.bio'), undefined);
  assert.equal(box.children.length, 2);
  chrome.storage.local.data.enabled = false;
  await update();
  assert.equal(host(), undefined);
  assert.equal(input.value, '안녕');
});
test('읽는 도중 마우스 이탈과 발화자 추가에도 상세가 유지되며 이전 위치로 복귀', async () => {
  const { type, button, input, root, doc, change } = await mounted();
  type('작성 중');
  button('등장인물 목록').click();
  root().querySelector('.rows').scrollTop = 142;
  button('별하 소개 보기').click();
  const bio = root().querySelector('.bio');
  bio.scrollTop = 90;
  doc.dispatchEvent({ type: 'pointerout' });
  await change(['새별']);
  assert.equal(root().querySelector('.bio'), bio);
  assert.equal(bio.scrollTop, 90);
  button('목록으로 돌아가기').click();
  assert.ok(button('새별 소개 보기'));
  assert.equal(root().querySelector('.rows').scrollTop, 142);
  assert.equal(input.value, '작성 중');
});
test('인물 상세와 Esc 복귀 후 초안과 선택 범위 유지', async () => {
  const { type, input, button, key, root } = await mounted();
  type('안녕 *고개를 든다*');
  input.setSelectionRange(4, 7);
  button('등장인물 목록').click();
  assert.equal(button('수원 넣기'), undefined);
  button('수원 소개 보기').click();
  assert.equal(button('다음 인물'), undefined);
  assert.equal(button('이전 인물'), undefined);
  assert.equal(root().querySelectorAll('.page').length, 0);
  assert.equal(root().querySelector('.roster-title').textContent, '수원');
  key('Escape');
  assert.equal(root().querySelector('.panel').hidden, true);
  assert.equal(input.value, '안녕 *고개를 든다*');
  assert.deepEqual([input.selectionStart, input.selectionEnd], [4, 7]);
});
test('이름표와 뒤늦게 뜬 아바타 중복 제거, 상세 열람 전후 인물 수 유지', async () => {
  const { doc, change, button, root, chrome } = await mounted();
  const make = (name, user = false) => ({
    textContent: name,
    parentElement: { innerText: name + '\n내 이름은 별과 같아.' },
    getAttribute: () => null,
    closest: () => (user ? {} : null),
  });
  doc.labels = [make('해솔'), make('해솔'), make('나'), make('시스템'), make('내 별명', true)];
  await change(['수원', '별하']);
  assert.deepEqual([...chrome.storage.session.data['seen:abc']], ['수원', '별하', '해솔']);
  assert.equal(root().querySelector('.count').textContent, '3');
  assert.doesNotMatch(root().querySelector('.count').className, /fresh/);
  button('등장인물 목록').click();
  assert.equal(root().querySelectorAll('.badge').length, 0);
  await change(['해솔']);
  assert.equal(root().querySelectorAll('.row').length, 3);
  button('해솔 소개 보기').click();
  assert.match(root().querySelector('.description').textContent, /내 이름은 별/);
  assert.doesNotMatch(JSON.stringify(chrome.storage.session.data), /내 이름은 별/);
  button('목록으로 돌아가기').click();
  assert.equal(root().querySelector('.count').textContent, '3');
  assert.doesNotMatch(root().querySelector('.count').className, /fresh/);
});
test('검색 중 새 인물을 추가해도 검색어 유지, 작품에 등록된 사람은 중복 표시하지 않음', async () => {
  const { chrome, update, change, button, root, search, input } = await mounted();
  chrome.storage.local.data['profile:테스트'] = [
    { plot: 'x', cards: [{ name: '은하', text: '동료' }] },
  ];
  await update();
  button('등장인물 목록').click();
  const field = search('은');
  await change(['은하', '은별']);
  assert.equal(root().querySelector('.search'), field);
  assert.equal(field.value, '은');
  assert.equal(root().querySelectorAll('.row').length, 2);
  assert.equal(root().querySelectorAll('.badge').length, 0);
  assert.ok(button('은별 소개 보기'));
  assert.equal(input.value, '');
});
test('열린 목록에 새 발화자 자동 등록. 스크롤 후에도 이름 유지, 중복 없음', async () => {
  const { button, root, change, chrome, box, update } = await mounted();
  button('등장인물 목록').click();
  await change(['준', '민', '찬', '도윤', '준']);
  assert.ok(button('도윤 소개 보기'));
  assert.ok(button('별하 소개 보기'));
  assert.equal(root().querySelector('.count').textContent, '6');
  assert.equal(root().querySelectorAll('.row').length, 6);
  assert.equal(chrome.storage.session.data['seen:abc'].length, 6);
  await update();
  await update();
  assert.equal(box.children.length, 2);
});

test('이름에 마우스를 올리면 공개 소개가 나타나고 벗어나면 닫힘', async () => {
  const { doc, root, chrome, update } = await mounted();
  chrome.storage.local.data['profile:테스트'] = [
    { plot: 'x', cards: [{ name: '별하', text: '말수가 적은 친구' }] },
  ];
  await update();
  const target = {
    childElementCount: 0,
    textContent: '별하',
    closest: (q) => (q.startsWith('[aria-label') ? {} : null),
    getBoundingClientRect: () => ({ left: 30, top: 120, bottom: 145 }),
  };
  const tip = root().querySelector('.tip');
  doc.dispatchEvent({ type: 'pointerover', target });
  assert.equal(tip.hidden, false);
  assert.equal(tip.lastChild.textContent, '말수가 적은 친구');
  doc.dispatchEvent({ type: 'pointerout', target });
  assert.equal(tip.hidden, true);
});

test('Tab을 끄면 원래 포커스 이동을 유지하고 지문 버튼은 사용 가능', async () => {
  const { chrome, update, key, button, input } = await mounted();
  chrome.storage.local.data.tab = false;
  await update();
  assert.equal(key('Tab').prevented, undefined);
  button('지문 넣기 또는 나가기').click();
  assert.equal(input.value, '**');
});

test('미리보기와 표현 UI를 제거하고 지문 상태만 표시', async () => {
  const { type, root, button, key } = await mounted();
  type('긴 대사');
  key('Tab');
  assert.equal(root().querySelector('.state').textContent, '지문 입력 중');
  assert.equal(button('표현 목록'), undefined);
  assert.equal(button('미리보기 전환'), undefined);
  assert.equal(root().querySelector('.preview'), undefined);
});

test('이전 방에서 늦게 도착한 인물 목록은 새 방에 저장하지 않음', async () => {
  const { room, change, chrome, update, button, root } = await mounted();
  room.room = 'xyz';
  await change(['이전 방']);
  assert.equal(chrome.storage.session.data['seen:xyz'], undefined);
  await update();
  button('등장인물 목록').click();
  assert.equal(root().querySelector('.count').textContent, '1');
  assert.equal(button('별하 소개 보기'), undefined);
});
test('소개 없는 이름은 최근 대사를 즉석에서 확인하고 원문은 저장하지 않음', async () => {
  const { doc, button, chrome } = await mounted();
  const line = '<script>안녕</script>';
  doc.images = [
    { alt: '별하', closest: () => ({ nextElementSibling: { innerText: '별하\n' + line } }) },
  ];
  button('등장인물 목록').click();
  button('별하 소개 보기').click();
  assert.equal(doc.activeElement.querySelector('.description').textContent, '“' + line + '”');
  assert.doesNotMatch(JSON.stringify([chrome.storage.session.data, chrome.storage.local.data]), /안녕/);
});
test('세션 동안 같은 방을 다시 열면 앞서 등록된 이름 복원', async () => {
  const { room, change, update, button } = await mounted();
  await change(['서윤']);
  room.room = 'other';
  await update();
  await change(['다른 인물']);
  room.room = 'abc';
  await update();
  button('등장인물 목록').click();
  assert.ok(button('서윤 소개 보기'));
  assert.ok(button('수원 소개 보기'));
});

test('지문만 적었을 때 Enter를 가로채지 않고 닫는 별표를 보존', async () => {
  const { input, key, type, root } = await mounted();
  key('Tab');
  assert.equal(input.value, '**');
  type('*고개를 끄덕인다*');
  input.setSelectionRange(input.value.length - 1, input.value.length - 1);
  input.dispatchEvent({ type: 'select' });
  assert.match(root().querySelector('.state').textContent, /Enter 전송/);
  assert.equal(key('Enter').prevented, undefined);
  assert.equal(input.value, '*고개를 끄덕인다*');
  key('Tab');
  assert.equal(input.value, '*고개를 끄덕인다* ');
  assert.equal(input.selectionStart, input.value.length);
});
test('Backspace와 Tab으로 빈 지문을 취소할 때 원래 공백은 보존', async () => {
  const { input, key, type } = await mounted();
  for (const s of ['안녕', '안녕 ', '', '안녕\n']) {
    for (const cancel of ['Backspace', 'Tab']) {
      type(s);
      key('Tab');
      key(cancel);
      assert.equal(input.value, s);
      assert.equal(input.selectionStart, s.length);
    }
  }
});
test('한글 조합 중 변환·삭제 금지, 빈 지문 바깥 Backspace 전달', async () => {
  const { input, key, type } = await mounted();
  type('가');
  assert.equal(key('Backspace').prevented, undefined);
  assert.equal(key('Tab', { isComposing: true }).prevented, undefined);
  key('Tab');
  assert.equal(key('Backspace', { keyCode: 229 }).prevented, undefined);
  assert.equal(input.value, '가 **');
});
test('일반 초안에는 전체 지문 버튼이 없고 브라우저 단축키를 가로채지 않는다', async () => {
  const { input, key, type, button } = await mounted();
  const plain = '다시 앞을 바라본다';
  type(plain);
  assert.equal(button('전체 지문'), undefined);
  for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
    for (const [start, end] of [[2, 2], [2, 5]]) {
      input.setSelectionRange(start, end);
      for (const letter of ['i', 'ㅑ']) {
        const event = key(letter, { ...modifier, code: 'KeyI' });
        assert.equal(event.prevented, undefined);
        assert.equal(event.stopped, undefined);
        assert.equal(input.value, plain);
        assert.deepEqual([input.selectionStart, input.selectionEnd], [start, end]);
      }
    }
  }
});
test('드래그한 구간에 Tab과 지문 버튼으로 서식 추가 및 제거', async () => {
  const { input, key, type, button } = await mounted();
  const plain = '응 웃으며 안녕';
  const marked = '응 *웃으며* 안녕';
  for (const apply of [() => key('Tab'), () => button('지문 넣기 또는 나가기').click()]) {
    for (const [start, end] of [
      [2, 7],
      [3, 6],
    ]) {
      type(plain);
      input.setSelectionRange(2, 5);
      apply();
      assert.equal(input.value, marked);
      input.setSelectionRange(start, end);
      apply();
      assert.equal(input.value, plain);
      assert.equal(input.value.slice(input.selectionStart, input.selectionEnd), '웃으며');
    }
  }
});
test('검색칸에서 한글 조합 중 Enter는 무시하고 완료 후 상세 보기', async () => {
  const { input, key, type, root, search, chrome, update } = await mounted();
  chrome.storage.local.data['profile:테스트'] = [
    { plot: 'x', cards: [{ name: '별하', text: '성격: 다정함' }] },
  ];
  await update();
  type('하늘 ');
  lookup(key);
  const field = search('별');
  assert.ok(root().querySelector('.bio'));
  search('다정');
  assert.equal(
    field.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true }).prevented,
    undefined,
  );
  assert.equal(root().querySelectorAll('.row').length, 1);
  assert.ok(field.dispatchEvent({ type: 'keydown', key: 'Enter' }).prevented);
  assert.equal(root().querySelector('.roster-title').textContent, '별하');
  key('Escape');
  assert.equal(root().querySelector('.panel').hidden, true);
  assert.equal(input.value, '하늘 ');
});
test('검색 단축키 비활성화와 붙여넣기는 원문 보존', async () => {
  const { input, key, type, chrome, root, update } = await mounted();
  type('안녕 @별하 ');
  assert.equal(root().querySelector('.panel').hidden, true);
  chrome.storage.local.data.shortcuts = false;
  await update();
  assert.equal(lookup(key).prevented, undefined);
  assert.equal(input.value, '안녕 @별하 ');
});
test('내 설정은 방별로 복원, 이름만 다시 읽어도 기존 설명 유지', async () => {
  const { call, chrome, room } = browser();
  const put = (player) => call({ type: 'player', room: 'abc', player }, outer);
  assert.ok(await put({ name: '수원', text: '마술부 소속' }));
  await put({ name: '수원', text: '', partial: true });
  assert.equal((await call({ type: 'context' })).player.text, '마술부 소속');
  assert.equal(chrome.storage.local.data["player:abc"].text, "마술부 소속");
  room.room = 'xyz';
  assert.equal(await put({ name: '은하', text: '내용' }), false);
  assert.equal((await call({ type: 'context' })).player, null);
  room.room = 'abc';
  await put({ name: '은하', text: '', partial: true });
  assert.equal((await call({ type: 'context' })).player.text, '');
});
test('이전 자동 연결 설정 무시 및 외부 프레임의 임의 프로필 변경 차단', async () => {
  const { call, chrome } = browser();
  const message = { type: 'player', room: 'abc', player: { name: '수원', text: '등장' } };
  await call(message, frame);
  assert.deepEqual(chrome.storage.session.data, {});
  chrome.storage.local.data.playerSync = false;
  assert.equal(await call(message, outer), true);
  chrome.storage.local.data.enabled = false;
  assert.equal(await call(message, outer), false);
  assert.deepEqual(chrome.storage.session.data, {});
});
test('이전에 자동 등록한 내 이름은 프로필을 연결하거나 수정해도 한 번만 표시한다', async () => {
  const { chrome, update, button, root, search } = await mounted();
  button('등장인물 목록').click();
  assert.ok(button('수원 소개 보기'));
  for (const text of ['사진부', '방송부']) {
    chrome.storage.local.data['player:abc'] = { name: '수원', text };
    await update();
    assert.ok(button('내 설정 보기'));
    assert.equal(button('수원 소개 보기'), undefined);
    assert.equal(root().querySelector('.count').textContent, '1');
    assert.equal(root().querySelectorAll('.row').length, 2);
  }
  search('수원');
  assert.equal(root().querySelectorAll('.row').length, 1);
  button('내 설정 보기').click();
  assert.equal(root().querySelector('.description').textContent, '방송부');
});
test('작품 공개 소개에 있는 동명이인은 내 프로필과 구별한다', async () => {
  const { key, search, chrome, update, button, root, input } = await mounted();
  chrome.storage.local.data['profile:테스트'] = [{ plot:'x', cards:[{name:'수원',text:'축구부'}] }];
  chrome.storage.local.data['player:abc'] = { name: '수원', text: '사진부' };
  await update();
  lookup(key);
  assert.ok(button('내 설정 보기'));
  assert.ok(button('수원 소개 보기'));
  assert.equal(root().querySelector('.count').textContent, '2');
  assert.equal(root().querySelectorAll('.row').length, 3);
  button('내 설정 보기').click();
  assert.equal(root().querySelector('.description').textContent, '사진부');
  button('목록으로 돌아가기').click();
  search('수원');
  assert.equal(root().querySelectorAll('.row').length, 2);
  search('나');
  assert.equal(root().querySelectorAll('.row').length, 0);
  assert.equal(root().querySelector('.description').textContent, '사진부');
  assert.equal(key('Enter').prevented, true);
  assert.equal(root().querySelector('.description').textContent, '사진부');
  assert.equal(input.value, '');
});

test('첫 설정에서 선택한 프로필은 창이 닫히고 같은 작품의 방으로 이어질 때만 전달', async () => {
  const listeners = {},
    sent = [];
  let observer, timer;
  const location = { hostname: 'zeta-ai.io', pathname: '/ko/plots/plot-a/profile' };
  const current = { room: '', title: '' };
  const win = { addEventListener() {} };
  const doc = {
    body: {},
    addEventListener: (event, fn) => {
      listeners[event] = fn;
    },
    querySelector: () => ({ textContent: '하늘 아래' }),
    querySelectorAll: () => [],
  };
  const edit = {
    isConnected: true,
    getAttribute: () => '대화 프로필 편집',
    querySelector: () => ({ value: '아라' }),
    querySelectorAll: () => [{ value: '천문부장' }],
  };
  const button = { innerText: '이 프로필 선택하기', closest: () => edit };
  const click = () => listeners.click({ isTrusted: true, target: { closest: () => button } });
  const context = vm.createContext({
    location,
    document: doc,
    window: win,
    top: win,
    ZWProfile: { context: () => current },
    MutationObserver: class {
      constructor(fn) {
        observer = fn;
      }
      observe() {}
      disconnect() {}
    },
    setTimeout(fn) {
      timer = fn;
      return 1;
    },
    clearTimeout() {
      timer = null;
    },
    chrome: {
      runtime: {
        id: 'writer',
        sendMessage: async (m) => {
          sent.push(m);
          return true;
        },
      },
      storage: { local: { get: async (v) => v }, onChanged: { addListener(fn) { listeners.storage = fn; } } },
    },
  });
  load(context,'content/player',{'content/profile': context.ZWProfile});
  await tick();
  click();
  observer();
  assert.equal(sent.length, 0);
  edit.isConnected = false;
  current.room = 'other';
  current.title = '다른 작품';
  observer();
  assert.equal(sent.length, 0);
  current.room = '';
  current.title = '';
  edit.isConnected = true;
  click();
  listeners.keydown({ key: 'Escape' });
  edit.isConnected = false;
  current.room = 'first';
  current.title = '하늘 아래';
  observer();
  assert.equal(sent.length, 0);
  current.room = '';
  current.title = '';
  edit.isConnected = true;
  click();
  edit.isConnected = false;
  current.room = 'first';
  current.title = '하늘 아래';
  observer();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].room, 'first');
  assert.equal(sent[0].player.name, '아라');
  assert.equal(sent[0].player.text, '천문부장');
  doc.querySelectorAll = () => [{getClientRects:()=>[{}],getAttribute:()=> 'Chat menu',
    querySelectorAll:()=>[{children:[{innerText:'대화 프로필'},{innerText:'아라'}]}]}];
  observer();
  observer();
  assert.equal(sent.length,2);
  listeners.storage({profiles:{newValue:false}},'local');
  await tick();
  assert.equal(sent.length,3);
  assert.equal(timer, null);
});

test('도감 목록에서 화살표가 있는 행을 누르면 한 명의 원문이 열리고 다시 목록으로 돌아온다', async () => {
  const { chrome, update, button, root, input, type } = await mounted();
  const text =
    '관계: 옆 반 친구\n성격: 장난기가 많다. 집에서는 과묵하다.\n기타: ' +
    '별을 관찰한다. '.repeat(45) +
    '마지막 문장.';
  chrome.storage.local.data['profile:테스트'] = [{ plot: 'x', cards: [{ name: '별하', text }] }];
  await update();
  type('고개를 든다.');
  button('등장인물 목록').click();
  const row = button('별하 소개 보기');
  assert.equal(row.querySelector('.cue').textContent, '성격');
  assert.equal(row.querySelector('.facts'), undefined);
  assert.equal(row.querySelector('.excerpt').textContent, '장난기가 많다. 집에서는 과묵하다.');
  assert.equal(row.lastChild.tag, 'svg');
  assert.equal(root().querySelector('.bio'), undefined);
  row.click();
  assert.equal(root().querySelector('.roster-title').textContent, '별하');
  assert.ok(
    root()
      .querySelectorAll('.description')
      .some((el) => el.textContent.endsWith('마지막 문장.')),
  );
  button('목록으로 돌아가기').click();
  assert.ok(button('별하 소개 보기'));
  assert.equal(input.value, '고개를 든다.');
});

test('제목과 이름 표기가 다르면 두 표기로 검색해도 한 카드만 유지', async () => {
  const { chrome, update, button, root, search } = await mounted();
  chrome.storage.local.data['profile:테스트'] = [
    {
      plot: 'x',
      cards: [{ name: '별하', text: '이름: 별아\n성격: 끈기가 있다.\n기타: 가람의 친구.' }],
    },
  ];
  await update();
  button('등장인물 목록').click();
  for (const query of ['별하', '별아']) {
    search(query);
    assert.equal(root().querySelectorAll('.row').length, 1);
    assert.ok(button('별하 소개 보기'));
  }
  search('가람');
  assert.equal(root().querySelectorAll('.row').length, 1);
  assert.equal(root().querySelector('.cue').textContent, '소개 일치');
  assert.match(root().querySelector('.excerpt').textContent, /가람의 친구/);
  search('없는 이름');
  assert.equal(root().querySelectorAll('.row').length, 0);
});
test('성격 우선 발췌, 다른 사람과의 관계, 초안과 검색어 유지', async () => {
  const { chrome, update, button, root, search, type, input } = await mounted();
  const text = '직업: 선생님\n\n**성격**\n- 다정함\n\n해솔과의 관계: 첫째 제자.\n  마지막 줄.';
  chrome.storage.local.data['profile:테스트'] = [{plot:'x',cards:[{name:'별하',text}]}];
  await update();
  type('내 초안');
  button('등장인물 목록').click();
  search('별하');
  assert.equal(root().querySelector('.cue').textContent, '성격');
  assert.equal(root().querySelector('.excerpt').textContent, '다정함');
  button('별하 소개 보기').click();
  assert.ok(root().querySelectorAll('.term').some(t=>t.textContent==='해솔과의 관계'));
  assert.equal(button('원문 보기'), undefined);
  assert.ok(root().querySelector('.formatted'));
  button('목록으로 돌아가기').click();
  assert.equal(root().querySelector('.search').value,'별하');
  assert.equal(input.value,'내 초안');
});

test('첫 줄 정보는 이름 옆에, 상세는 원래 순서와 작품별 제목을 유지한다', async () => {
  const { chrome, update, button, root } = await mounted();
  const text = '25 ｜ 남 ｜ 3세대\n외모\n단발\n소원\n소풍\n성격\n외향적이다.\n말투\n존댓말\n기피 대상\n폭우';
  const cards=[{name:'별하',text,headings:[3,9]},{name:'수원',text:'18살(고2)\n필름 사진을 찍는다.다음 이야기.'}];
  chrome.storage.local.data['profile:테스트'] = [{plot:'x',cards}];
  await update();
  button('등장인물 목록').click();
  assert.equal(button('수원 소개 보기').querySelector('.basics').textContent,'18살(고2)');
  assert.equal(button('수원 소개 보기').querySelector('.excerpt').textContent,'필름 사진을 찍는다.');
  assert.equal(button('별하 소개 보기').querySelector('.excerpt').textContent,'외향적이다.');
  button('별하 소개 보기').click();
  assert.deepEqual(root().querySelectorAll('.term').map(t=>t.textContent),['외모','소원','성격','말투','기피 대상']);
  assert.equal(root().querySelector('.description').textContent,'25 ｜ 남 ｜ 3세대');
  assert.equal(button('원문 보기'), undefined);
  assert.ok(root().querySelector('.formatted'));
});

test('도감에서 아이콘 제목을 원래 순서로 렌더링하고 긴 제목 아래에 본문을 둔다', async () => {
  const { chrome, update, button, root } = await mounted();
  const text = '◈ 성별/나이: 여성, 25세\n◈ 성격: 차분 / 신중\n◈ 팀원을 대하는 태도: 친절함\n◈ 서하를 대하는 태도: 편하게 말함';
  chrome.storage.local.data['profile:테스트'] = [{plot:'x',cards:[{name:'별하',text}]}];
  await update();
  button('등장인물 목록').click();
  assert.equal(button('별하 소개 보기').querySelector('.excerpt').textContent,'차분 / 신중');
  button('별하 소개 보기').click();
  assert.deepEqual(root().querySelectorAll('.term').map(t=>t.textContent),
    ['성별/나이','성격','팀원을 대하는 태도','서하를 대하는 태도']);
  assert.equal(root().querySelectorAll('.part').length,4);
  assert.equal(root().querySelectorAll('.stacked').length,2);
  assert.equal(button('원문 보기'), undefined);
  assert.ok(root().querySelector('.formatted'));
});

test('한 줄 소개에서 성격 일곱 항목을 목록으로 보여준다', async () => {
  const { chrome, update, button, root } = await mounted();
  const values = ['매우 신중함','낯을 많이 가림','용감함','성실함','장난기 있음','예의 바름','차분함'];
  const text = '■나이 27세  ■외모 단발  ■성격 -' + values.join(' -') + '  ■특징 꼼꼼히 기록한다.';
  chrome.storage.local.data['profile:테스트'] = [{plot:'x', cards:[{name:'별하',text}]}];
  await update();
  button('등장인물 목록').click();
  assert.equal(button('별하 소개 보기').querySelector('.excerpt').textContent,'매우 신중함 · 낯을 많이 가림');
  button('별하 소개 보기').click();
  assert.deepEqual(root().querySelectorAll('.term').map(t=>t.textContent), ['나이','외모','성격','특징']);
  assert.deepEqual(root().querySelectorAll('.bullet').map(t=>t.textContent), values);
  assert.equal(button('원문 보기'), undefined);
  assert.ok(root().querySelector('.formatted'));
  assert.equal(root().querySelectorAll('.description').at(-1).textContent, '꼼꼼히 기록한다.');
});

test('모호한 소개를 누르면 항목표로 바꾸지 않고 원래 표시와 줄 순서로 바로 읽는다', async () => {
  const { chrome, update, button, root } = await mounted();
  const text = '성격: 낙천적임\n\n일기\n유성우를 기다린다.\n<별을 보러 가자>';
  const card = { name:'별하', text, layout:{bold:[2],list:[3,4]}, headings:[2] };
  chrome.storage.local.data['profile:테스트'] = [{plot:'x',cards:[card]}];
  await update();
  button('등장인물 목록').click();
  assert.equal(button('별하 소개 보기').querySelector('.excerpt').textContent, '낙천적임');
  button('별하 소개 보기').click();
  assert.equal(root().querySelector('.formatted'), undefined);
  assert.equal(button('원문 보기'), undefined);
  const original = root().querySelector('.original');
  assert.equal(original.children.map(c=>c.textContent).join('\n'), text);
  assert.equal(original.children[2].tag, 'strong');
  assert.equal(original.querySelectorAll('.source-bullet').length,2);
  assert.equal(original.children[4].tag,'span');
});
test('원문 상세는 빈 줄을 표시용으로만 접고 제목과 목록의 원래 위치를 유지한다', async () => {
  const { chrome, update, button, root } = await mounted();
  const text = '정보\n\n실명: 한별하\n  \n\n활동명: 샛별\n\n성격과 말투\n\n꼼꼼함, 존댓말';
  const card = { name:'별하', text, layout:{bold:[0,7],list:[2,5,9]}, headings:[0,7] };
  chrome.storage.local.data['profile:테스트'] = [{plot:'x',cards:[card]}];
  await update();
  button('등장인물 목록').click();
  const entry = button('별하 소개 보기');
  assert.equal(entry.querySelector('.excerpt').textContent, '꼼꼼함, 존댓말');
  entry.click();
  const lines = root().querySelector('.source-lines');
  assert.equal(lines.children.map(row => row.textContent).join('\n'), text);
  assert.equal(lines.querySelectorAll('.source-empty').length, 5);
  assert.deepEqual(lines.querySelectorAll('.source-bullet').map(e=>e.textContent),
    ['실명: 한별하','활동명: 샛별','꼼꼼함, 존댓말']);
  assert.equal(lines.children[7].tag, 'strong');
});
test('같은 성격의 두 인물은 명시된 짧은 역할로 구분한다', async () => {
  const { chrome, update, button } = await mounted();
  const cards = [{name:'별하',text:'성격: 차분함\n직업: 선생님'},{name:'수원',text:'성격: 차분함\n역할: 천문부 부장'}];
  chrome.storage.local.data['profile:테스트'] = [{plot:'x',cards}];
  await update();
  button('등장인물 목록').click();
  assert.equal(button('별하 소개 보기').querySelector('.basics').textContent,'선생님');
  assert.equal(button('수원 소개 보기').querySelector('.basics').textContent,'천문부 부장');
});

test('등록 이름을 활동명보다 우선하고 보이지 않는 문자는 검색에서 제외한다', async () => {
  const { chrome, update, key, search, root } = await mounted();
  chrome.storage.local.data['profile:테스트'] = [{plot:'x', cards:[
    {name:'가람',text:'활동명: 철\u200b수\n실명: 이\uFEFF가람'},
    {name:'김철수',text:'성격: 밝음'},
    {name:'바다',text:'활동명: 김철수'},
  ]}];
  await update();
  lookup(key);
  for (const q of ['철수', '김철수', '김\u200b철수']) {
    search(q);
    assert.equal(root().querySelector('.roster-title').textContent, '김철수');
  }
  search('이가람');
  assert.equal(root().querySelector('.roster-title').textContent, '가람');
  search('활동명: 철수');
  assert.equal(root().querySelectorAll('.row').length, 1);
  assert.equal(root().querySelector('.cue').textContent, '소개 일치');
});

test('슬래시 검색에서 이름 일부가 한 명에게만 맞으면 다른 소개에 언급돼도 바로 상세를 연다', async () => {
  const { key, search, type, input, root, doc, update, chrome } = await mounted();
  chrome.storage.local.data['profile:테스트'] = [{plot: 'x', cards: [
    { name: '히키가야 하치만', text: '성격: 냉소적임' },
    { name: '히키가야 코마치', text: '기타: 하치만의 여동생' },
  ]}];
  await update();
  type('기다려 ');
  lookup(key);
  const field = search('히키가야');
  assert.equal(root().querySelectorAll('.row').length, 2);
  field.dispatchEvent({type:'compositionstart'});
  assert.equal(search('하치만'), field);
  field.dispatchEvent({type:'compositionend'});
  assert.equal(doc.activeElement, field);
  assert.equal(root().querySelector('.roster-title').textContent, '히키가야 하치만');
  assert.ok(root().querySelector('.bio'));
  assert.equal(root().querySelectorAll('.row').length, 0);
  search('여동생');
  assert.equal(root().querySelectorAll('.row').length, 1);
  search('코마치');
  assert.ok(root().querySelector('.bio'));
  assert.equal(input.value, '기다려 ');
});

test('정확한 이름은 바로 펼치고 검색을 고치면 다시 목록을 표시한다', async () => {
  const { key, search, type, input, root, doc, host, update, chrome } = await mounted();
  const text = '정보\n실명: 한별하\n활동명: 샛별\n성격과 말투\n- 꼼꼼함, 존댓말\n- 친구 앞에서는 다르다.';
  chrome.storage.local.data['profile:테스트'] = [{plot: 'x', cards: [
    {name: '별하', text}, {name: '별하늘', text: '역할: 별하의 단짝'},
  ]}];
  await update();
  type('쓰는 중 뒤쪽');
  input.setSelectionRange(5, 5);
  assert.ok(lookup(key).prevented);
  const field = search('별');
  assert.equal(root().querySelectorAll('.row').length, 2);
  for (const name of ['별하', '별하늘', '한별하', '샛별']) {
    assert.equal(search(name), field);
    assert.equal(doc.activeElement, field);
    assert.equal(root().querySelectorAll('.row').length, 0);
    assert.equal(root().querySelector('.roster-title').textContent, name === '별하늘' ? name : '별하');
    assert.ok(root().querySelector('.bio'));
  }
  assert.equal(root().querySelector('.original').textContent, text);
  assert.ok(field.dispatchEvent({type: 'keydown', key: 'ArrowDown'}).prevented);
  assert.equal(search('단짝'), field);
  assert.equal(root().querySelector('.bio'), undefined);
  assert.equal(root().querySelectorAll('.row').length, 1);
  search('별하');
  const event = key('Escape', {target: host(), isComposing: true, keyCode: 229});
  assert.ok(event.stopped && event.prevented);
  await nextTask();
  assert.equal(root().querySelector('.panel').hidden, true);
  assert.equal(doc.activeElement, input);
  assert.equal(input.value, '쓰는 중 뒤쪽');
  assert.deepEqual([input.selectionStart,input.selectionEnd], [5,5]);
  field.dispatchEvent({type:'input'});
  assert.equal(root().querySelector('.panel').hidden, true);
});

test('바로 보기에서 목록으로 이동하고 수동 상세를 한 번에 닫는다', async () => {
  const { key, search, input, root, host, button, doc } = await mounted();
  lookup(key);
  const field = search('별하');
  assert.ok(root().querySelector('.bio'));
  button('목록으로 돌아가기').click();
  assert.equal(field.value, '');
  assert.equal(doc.activeElement, field);
  assert.equal(root().querySelectorAll('.row').length, 2);
  button('수원 소개 보기').click();
  assert.ok(key('Escape', {target: host()}).prevented);
  assert.equal(doc.activeElement, input);
  assert.equal(root().querySelector('.panel').hidden, true);
  assert.equal(input.value, '');
});

test('바로 보기에서는 Enter가 초안에 영향을 주지 않는다', async () => {
  const { key, type, search, input, root, chrome, button, update, doc } = await mounted();
  const text = '직업: 사진가\n성격: 털털함';
  chrome.storage.local.data['profile:테스트'] = [{plot:'x',cards:[{name:'별하',text}]}];
  await update();
  type('초안 ');
  lookup(key);
  const field = search('별하');
  assert.equal(button('원문 보기'), undefined);
  assert.ok(root().querySelector('.formatted'));
  assert.equal(field.dispatchEvent({type:'keydown',key:'Enter',isComposing:true}).prevented, undefined);
  assert.equal(doc.activeElement,field);
  assert.ok(field.dispatchEvent({type:'keydown',key:'Enter'}).prevented);
  assert.equal(doc.activeElement,root().querySelector('.bio'));
  assert.equal(input.value,'초안 ');
});

const nextTask = () => new Promise(resolve => setTimeout(resolve, 5));
const releaseEsc = ({frame, doc}) =>
  frame.dispatchEvent({type:'keyup',key:'Escape',code:'Escape',target:doc.activeElement});

async function composingSearch() {
  const app = await mounted();
  const {chrome, update, type, input, key, search} = app;
  chrome.storage.local.data['profile:테스트'] = [{plot:'x',cards:[
    {name:'한지민',text:'성격: 차분함'},
  ]}];
  await update();
  type('잠깐만 기다려');
  input.setSelectionRange(4,4);
  lookup(key);
  const field = search('한지');
  field.dispatchEvent({type:'compositionstart'});
  search('한지민');
  return {...app, field};
}

test('조합 중 Esc는 검색칸을 떼기 전에 마무리하고 채팅 초안에 마지막 글자를 넣지 않는다', async () => {
  const app = await composingSearch();
  const {doc, input, key, host, root, field} = app;
  let committedInSearch = false;
  field.addEventListener('blur', () => {
    committedInSearch = root().querySelector('.search') === field;
    field.dispatchEvent({type:'compositionend',data:'민'});
    field.dispatchEvent({type:'input',data:'민'});
  });
  const e = key('Escape', {target:host(),isComposing:true,keyCode:229});
  // Model a pending IME commit going to a new editable target in the same turn.
  if (!committedInSearch && doc.activeElement === input) input.value += '민';
  assert.equal(input.value,'잠깐만 기다려');
  assert.ok(committedInSearch && e.prevented);
  assert.equal(root().querySelector('.panel').hidden,true);
  assert.notEqual(doc.activeElement,input);
  await nextTask();
  assert.equal(doc.activeElement,input);
  assert.ok(releaseEsc(app).stopped);
  assert.deepEqual([input.selectionStart, input.selectionEnd],[4,4]);
  assert.ok(key('Tab').prevented);
  assert.equal(input.value,'잠깐만 **기다려');
});

test('Process로 전달된 Escape도 닫고 키를 놓을 때 사라진 채팅 포커스를 복구한다', async () => {
  const app = await composingSearch();
  const {doc, input, key, host, root} = app;
  assert.ok(key('Process',{code:'Escape',target:host(),keyCode:229}).stopped);
  await nextTask();
  input.blur();
  assert.ok(releaseEsc(app).prevented);
  assert.equal(root().querySelector('.panel').hidden,true);
  assert.equal(doc.activeElement,input);
  assert.equal(input.value,'잠깐만 기다려');
  assert.equal(releaseEsc(app).prevented,undefined);
});

test('입력기가 키 누름을 소비하면 Escape 키를 놓을 때도 도감을 닫는다', async () => {
  const app = await composingSearch();
  const {doc,input,frame,host,root} = app;
  frame.dispatchEvent({type:'keyup',key:'Escape',target:host()});
  await nextTask();
  assert.equal(root().querySelector('.panel').hidden,true);
  assert.equal(doc.activeElement,input);
});

test('조합 중 닫기 버튼을 눌러도 한 번에 채팅으로 돌아오고 새로 쓴 글자를 지우지 않는다', async () => {
  const {button, input, doc, field} = await composingSearch();
  button('닫기').click();
  assert.notEqual(doc.activeElement,input);
  await nextTask();
  assert.equal(doc.activeElement,input);
  input.value = '잠깐만 민아 기다려';
  input.setSelectionRange(7,7);
  input.dispatchEvent({type:'input'});
  field.dispatchEvent({type:'compositionend',data:'민'});
  await nextTask();
  assert.equal(input.value,'잠깐만 민아 기다려');
  assert.equal(input.selectionStart,7);
});

test('Esc 뒤에 사용자가 클릭한 입력칸에서 포커스를 빼앗지 않는다', async () => {
  const app = await composingSearch();
  const {doc, key, host} = app;
  const other = doc.createElement('input');
  key('Escape',{target:host(), isComposing:true});
  doc.dispatchEvent({type:'pointerdown',target:other});
  other.focus();
  releaseEsc(app);
  await nextTask();
  assert.equal(doc.activeElement,other);
});

test('빠르게 Esc를 떼고 검색어 끝 글자로 새 대사를 시작할 수 있다', async () => {
  const app = await composingSearch();
  const {key, host, input, doc, root} = app;
  key('Escape',{target:host(),isComposing:true});
  assert.ok(releaseEsc(app).prevented);
  assert.equal(doc.activeElement,input);
  assert.equal(input.value,'잠깐만 기다려');
  assert.equal(input.selectionStart,4);
  input.dispatchEvent({type:'compositionstart'});
  assert.equal(key('Process',{isComposing:true,keyCode:229}).prevented,undefined);
  input.value = '잠깐만 민기다려';
  input.setSelectionRange(5,5);
  input.dispatchEvent({type:'input',isComposing:true,data:'민'});
  input.dispatchEvent({type:'compositionend',data:'민'});
  await nextTask();
  assert.equal(root().querySelector('.panel').hidden,true);
  assert.equal(input.value,'잠깐만 민기다려');
  assert.equal(input.selectionStart,5);
  assert.equal(doc.activeElement,input);
});

test('탭을 바꾸거나 대화방 입력창이 사라지면 예약한 초점 복귀를 취소한다', async () => {
  for (const mode of ['blur','remove']) {
    const app = await composingSearch();
    const {doc,key,host,frame,input} = app;
    key('Escape',{target:host(),isComposing:true});
    if (mode === 'blur') frame.dispatchEvent({type:'blur'});
    else input.remove();
    await nextTask();
    releaseEsc(app);
    assert.notEqual(doc.activeElement,input);
  }
});

test('채팅 첫 글자와 공백 뒤에서 @, @:, #, ? 입력을 가로채지 않는다', async () => {
  const {input, key, type, root} = await mounted();
  for (const prefix of ['', '안녕 ', '연락처', '*']) {
    type(prefix);
    for (const ch of ['@', '#', ':', '?']) {
      const e = key(ch, {shiftKey:true, code:ch === '?' ? 'Slash' : 'Digit2'});
      assert.equal(e.prevented, undefined);
      assert.equal(e.stopped, undefined);
      assert.equal(root().querySelector('.panel').hidden, true);
      assert.equal(input.value, prefix);
    }
    type(prefix + '@별하: 안녕');
    assert.equal(root().querySelector('.panel').hidden, true);
  }
});

test('공백 없는 문장 중간과 선택 영역에서 인물 확인 후 Esc로 같은 자리 복귀', async () => {
  const app = await mounted();
  const {input, key, type, root, search, doc, host} = app;
  const text = '잘 지냈어? *미소를 짓는다*';
  for (const [a,b] of [[3,3],[8,11]]) {
    type(text);
    input.setSelectionRange(a,b);
    assert.ok(lookup(key,{ctrlKey:true}).prevented);
    search('별하');
    assert.ok(root().querySelector('.bio'));
    assert.ok(key('Escape', {target:host()}).prevented);
    releaseEsc(app);
    assert.equal(doc.activeElement, input);
    assert.equal(input.value, text);
    assert.deepEqual([input.selectionStart,input.selectionEnd], [a,b]);
  }
});

test('다른 입력칸이나 조합 중인 채팅에는 슬래시가 관여하지 않는다', async () => {
  const {doc, root, input, key, type} = await mounted();
  type('안녕 ');
  assert.equal(lookup(key,{target:doc.createElement('textarea')}).prevented,undefined);
  input.dispatchEvent({type:'compositionstart'});
  assert.equal(lookup(key).prevented,undefined);
  input.dispatchEvent({type:'compositionend'});
  assert.equal(lookup(key,{isComposing:true}).prevented,undefined);
  assert.equal(lookup(key,{keyCode:229}).prevented,undefined);
  assert.equal(root().querySelector('.panel').hidden,true);
  assert.equal(input.value,'안녕 ');
});

test('슬래시 두 번으로 문자 하나를 삽입한 뒤 쓰던 자리로 돌아간다', async () => {
  const {type,key,input,doc,root} = await mounted();
  for (const prefix of ['', '안녕 ']) {
    type(prefix + '잘 지냈어?');
    input.setSelectionRange(prefix.length, prefix.length);
    assert.ok(lookup(key).prevented);
    const search = root().querySelector('.search');
    assert.ok(search.dispatchEvent({type:'keydown',key:'/',repeat:true}).prevented);
    assert.equal(doc.activeElement,search);
    assert.ok(search.dispatchEvent({type:'keydown',key:'/'}).prevented);
    assert.equal(doc.activeElement,input);
    assert.equal(input.value,prefix + '/잘 지냈어?');
    assert.equal(input.selectionStart,prefix.length+1);
    assert.equal(root().querySelector('.panel').hidden,true);
  }
});

test('주소와 날짜 중간에 슬래시를 넣거나 문장을 선택하면 검색을 열지 않는다', async () => {
  const {type,key,input,root} = await mounted();
  for (const prefix of ['12','http:','https:/','그녀']) {
    type(prefix);
    assert.equal(lookup(key).prevented,undefined);
  }
  input.setSelectionRange(0,2);
  assert.equal(lookup(key).prevented,undefined);
  assert.ok(lookup(key,{ctrlKey:true}).prevented);
  const field = root().querySelector('.search');
  assert.equal(field.dispatchEvent({type:'keydown',key:'/'}).prevented,undefined);
  assert.equal(input.value,'그녀');
});

test('입력창의 Enter와 Ctrl+Enter는 제타에 맡기고 별도 진행 안내를 표시하지 않는다', async () => {
  const app = await mounted();
  app.chrome.storage.local.data.advance = true;
  await app.update();
  assert.ok(!app.root().querySelector('.advance-hint'));
  for (const text of ['', '대사']) {
    app.type(text);
    for (const ctrlKey of [false,true]) {
      const e = app.key('Enter',{isTrusted:true,ctrlKey});
      assert.ok(!e.prevented && !e.stopped);
      assert.equal(app.input.value,text);
    }
  }
});

function focusFixture(app) {
  const {doc,input} = app;
  doc.hasFocus = () => true;
  const visible = node => {
    node.getBoundingClientRect = () => ({left:50,top:20,width:300,height:70});
    doc.elementFromPoint = x => x === 200 ? node : null;
  };
  visible(input);
  function loseFocus() {
    input.blur();
    doc.dispatchEvent({type:'focusout',target:input});
  }
  function send() {
    app.type('안녕');
    const e = app.key('Enter',{isTrusted:true});
    assert.equal(e.prevented,undefined);
    assert.equal(input.value,'안녕');
    app.type('');
    loseFocus();
  }
  return {visible,loseFocus,send};
}

test('대사 전송 뒤 입력창이 비활성화됐다 다시 열리면 같은 방에서 복귀한다', async () => {
  const app = await mounted();
  const {input,doc,mutateComposer} = app;
  focusFixture(app).send();
  input.disabled = true;
  mutateComposer();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(doc.activeElement,doc.body);
  assert.equal(app.host(),undefined);
  input.disabled = false;
  mutateComposer();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(doc.activeElement,input);
  assert.equal(input.value,'');
});

test('같은 방에서 교체된 입력창의 값과 선택 범위를 유지한다', async () => {
  const app = await mounted();
  const {input,doc,update} = app;
  const {send,visible} = focusFixture(app);
  send();
  const next = doc.createElement('textarea');
  next.placeholder = input.placeholder;
  next.value = '새 초안';
  next.setSelectionRange(1,3);
  input.parentElement.append(next);
  input.remove();
  visible(next);
  await update();
  assert.equal(doc.activeElement,next);
  assert.equal(next.value,'새 초안');
  assert.deepEqual([next.selectionStart,next.selectionEnd],[1,3]);
});

test('도감에서 Esc를 놓고 뒤늦게 포커스가 풀려도 초안에 글자를 추가하지 않는다', async () => {
  const app = await mounted();
  const {loseFocus} = focusFixture(app);
  app.type('잠깐 기다려');
  app.input.setSelectionRange(3,3);
  lookup(app.key);
  app.search('별하');
  app.key('Escape',{target:app.host()});
  releaseEsc(app);
  loseFocus();
  await nextTask();
  assert.equal(app.doc.activeElement,app.input);
  assert.equal(app.input.value,'잠깐 기다려');
  assert.equal(app.input.selectionStart,3);
});

test('사용자가 옮긴 포커스, 다른 방, 탭 전환, 가려진 입력창에는 복귀하지 않는다', async () => {
  for (const mode of ['click','tab','window','hidden','other','room','overlay','modal','off','edit']) {
    const app = await mounted();
    const {input,doc,frame,room,update,chrome} = app;
    focusFixture(app).send();
    if (mode==='click') doc.dispatchEvent({type:'pointerdown',target:doc.body});
    if (mode==='tab') app.key('Tab',{target:doc.body,isTrusted:true});
    if (mode==='window') frame.dispatchEvent({type:'blur'});
    if (mode==='hidden') doc.hidden = true;
    if (mode==='other') doc.hasFocus = () => false;
    if (mode==='room') room.room = '다른 방';
    if (mode==='overlay') doc.elementFromPoint = () => doc.body;
    if (mode==='modal') doc.querySelector = () => doc.createElement('dialog');
    if (mode==='off') chrome.storage.local.data.enabled = false;
    if (mode==='edit') {
      const edit = doc.createElement('textarea');
      edit.focus();
      doc.dispatchEvent({type:'focusin',target:edit});
      edit.blur();
    }
    await update();
    await nextTask();
    assert.equal(doc.activeElement===input,false,mode);
  }
});

test('줄바꿈, 한글 조합, 빈 Enter 또는 일반적인 포커스 해제에는 반응하지 않는다', async () => {
  for (const extra of [{shiftKey:true},{isComposing:true},{keyCode:229},{repeat:true},
                        {isTrusted:false},{defaultPrevented:true},null]) {
    const app = await mounted();
    const {loseFocus} = focusFixture(app);
    if (extra) app.type('한글');
    app.key('Enter',{isTrusted:true,...extra});
    loseFocus();
    await app.update();
    assert.equal(app.doc.activeElement,app.doc.body);
  }
});

test('지문 버튼은 장식용 별표 두 개 사이에 지문을 표시하고 Tab과 클릭에 따라 상태가 바뀐다', async () => {
  const {button,key,input} = await mounted();
  const mark = button('지문 넣기 또는 나가기');
  const label = mark.querySelector('.mark-label');
  assert.equal(label.textContent,'지문');
  assert.equal(label.children.length,2);
  for (const star of label.children) {
    assert.equal(star.tag,'svg');
    assert.equal(star.getAttribute('aria-hidden'),'true');
  }
  assert.equal(mark.lastChild.textContent,'Tab');
  assert.equal(mark.getAttribute('aria-pressed'),'false');
  mark.click();
  assert.equal(mark.getAttribute('aria-pressed'),'true');
  assert.equal(input.value,'**');
  key('Tab');
  assert.equal(mark.getAttribute('aria-pressed'),'false');
  assert.equal(input.value,'');
});

test('거부된 선택 편집 뒤에도 자동 공백을 함께 취소한다', async () => {
  const {type,key,input}=await mounted();
  type('안녕');
  key('Tab');
  input.setSelectionRange(3,4);
  key('Tab');
  assert.equal(input.value,'안녕 **');
  input.setSelectionRange(4,4);
  key('Backspace');
  assert.equal(input.value,'안녕');
});
const popup = {id:'writer',url:'chrome-extension://writer/popup/popup.html'};
test('삭제와 등록을 직렬화하고 삭제 직전 뷰의 재시도를 차단한다',async()=>{
  const {call,chrome}=browser();
  const save={type:'remember',names:['이전'],room:'abc',epoch:0};
  const clear={type:'clearRecords'};
  assert.equal(await call(clear,frame),false);
  assert.deepEqual(await Promise.all([call(save),call(clear,popup),call(save)]),[true,true,false]);
  const ctx=await call({type:'context'});
  assert.equal(ctx.seen.length,0);
  assert.ok(await call({...save,epoch:ctx.epoch,names:['새 인물']}));
  assert.deepEqual([...chrome.storage.session.data['seen:abc']],['새 인물']);
});
test('설정 변경 전후의 저장 요청이 프로필 해제와 재활성화 사이에 남지 않는다',async()=>{
  for (const [name,message] of [
    ['profiles',{type:'profile',plot:'x',title:'테스트',cards:[{name:'유리'}]}],
  ]) {
    const {call,chrome}=browser();
    const change={type:'setSync',name,value:false};
    assert.equal(await call(change,outer),false);
    await Promise.all([call(message,outer),call(change,popup),call(message,outer),
      call({...change,value:true},popup)]);
    assert.deepEqual(chrome.storage.session.data,{});
  }
});
test('이름표와 아바타가 섞인 목록의 상세는 클릭 시점에서 가장 최근 대사를 읽는다',async()=>{
  const {doc,button}=await mounted();
  const avatar={alt:'별하',compareDocumentPosition:()=>2,closest:()=>({nextElementSibling:{innerText:'별하\n지금'}})};
  doc.labels=[{getAttribute:()=>null,textContent:'별하',parentElement:{innerText:'별하\n이전'},compareDocumentPosition:()=>4}];
  doc.images=[avatar];
  button('등장인물 목록').click();
  avatar.closest=()=>({nextElementSibling:{innerText:'별하\n최신'}});
  button('별하 소개 보기').click();
  assert.equal(doc.activeElement.querySelector('.description').textContent,'“최신”');
});
test('동명 작품의 유일한 캐시도 작품 ID가 없거나 다르면 연결하지 않는다',async()=>{
  const {call,room}=browser();
  const profile={type:'profile',plot:'다른작품',title:room.title,cards:[{name:'봄'}]};
  assert.equal(await call(profile,outer),true);
  assert.equal((await call({type:'context'})).cards.length,0);
  delete room.plot;
  assert.equal((await call({type:'context'})).cards.length,0);
  await call({...profile,fromRoom:room.room},outer);
  assert.equal((await call({type:'context'})).cards[0].name,'봄');
  room.room='다른방';
  assert.equal((await call({type:'context'})).cards.length,0);
});
test('공개 소개 변경 신호로 열린 목록을 갱신하고 잘못된 작품은 제거한다',async()=>{
  const app=await mounted();
  app.button('등장인물 목록').click();
  for (const plot of ['x','other']) {
    app.chrome.storage.local.data['profile:테스트']=[{plot,cards:[{name:'수정'}]}];
    app.storageChange({profileRevision:{newValue:1}},'local');
    await tick();
    assert.equal(!!app.button('수정 소개 보기'),plot==='x');
  }
});
test('설정 읽기가 한 번 실패하면 추가 입력 없이 복구한다', async () => {
  const {host} = await mounted(true);
  assert.equal(host(), undefined);
  await new Promise(resolve => setTimeout(resolve,330));
  assert.ok(host());
});
test('등록 확인 전 실패는 재시도하고 도감 종료 후에는 멈춘다', async () => {
  let name='호수', calls=[];
  const ZW={speakerRows:()=>[{name,node:{}}]};
  const {watchRoster}=load(vm.createContext({document:{body:{}},MutationObserver:class{observe(){}},setTimeout,clearTimeout}),'content/roster',{'content/editor':ZW});
  const roster=watchRoster({cards:[],remember:async names=>{
    calls.push(names.join());
    return calls.length===2;
  }},()=>{});
  roster.scan();
  roster.scan();
  await new Promise(resolve=>setTimeout(resolve,330));
  assert.deepEqual(calls,['호수','호수']);
  name='하늘';
  roster.scan();
  await tick();
  roster.stop();
  await new Promise(resolve=>setTimeout(resolve,330));
  assert.deepEqual(calls,['호수','호수','하늘']);
});
function guideDemo() {
  const action={dataset:{try:'action'},lastChild:{},classList:{add(){},remove(){}}};
  const input={value:'',focus(){},addEventListener(k,fn){this[k]=fn;},setSelectionRange(){}};
  const nodes={'.area textarea':input,'.log':{append(){},querySelectorAll:()=>[]},
    '#send':{},'#reset':{},'#step':{},'[data-try="action"]':action};
  const document={querySelector:s=>nodes[s],querySelectorAll:s=>s==='[data-try]'?[action]:[],createElement:()=>({})};
  const writer={close(){},destroy(){},redraw(){},notify(error){this.error=error;}};
  const ZW={mount:(_,options)=>Object.assign(writer,{options}),applyEdit:()=> '글자 수 초과'};
  load(vm.createContext({document,innerWidth:960}),'guide/guide',{'ui/view':ZW,'content/editor':ZW});
  return {action,writer,nodes,ZW};
}
test('체험판은 빈 Enter만으로 한 장면씩 진행하며 초기화할 수 있다',()=>{
  const {nodes}=guideDemo();
  const press = extra => nodes['.area textarea'].keydown({key:'Enter',preventDefault(){},...extra});
  press({ctrlKey:true});
  press({repeat:true});
  press({isComposing:true});
  press();
  press();
  assert.ok(!nodes['#send'].disabled);
  press();
  assert.ok(nodes['#send'].disabled);
  nodes['#reset'].onclick();
  assert.ok(!nodes['#send'].disabled);
});
test('체험 예시 삽입 실패를 알리고 성공한 경우에만 완료한다',()=>{
  const {action,writer,ZW}=guideDemo();
  action.onclick();
  assert.equal(writer.error,'글자 수 초과');
  assert.equal(action.lastChild.textContent,'↗');
  ZW.applyEdit=()=>null;
  action.onclick();
  assert.equal(action.lastChild.textContent,'✓');
});

test('세션 종료 후 작품 버튼이 늦게 나타나도 확인했던 방의 소개만 복구한다', async () => {
  const { call, room, chrome } = browser();
  const profile = { type:'profile', plot:'x', title:room.title, cards:[{name:'봄', text:'사진부'}] };
  await call(profile, outer);
  await call({type:'context'});
  await call({...profile, cards:[{name:'봄', text:''}]}, outer);
  await call({type:'player', room:room.room, player:{name:'나',text:'개인 설정'}}, outer);
  assert.equal(chrome.storage.local.data["player:abc"].text,"개인 설정");
  await chrome.storage.session.clear();
  delete room.plot;
  room.title = '';
  const restored = await call({type:'context'});
  assert.equal(restored.cards[0].text, '사진부');
  assert.equal(restored.player.text, "개인 설정");
  room.plot = 'other';
  assert.equal((await call({type:'context'})).cards.length, 0);
  delete room.plot;
  room.room = 'xyz';
  room.title = profile.title;
  assert.equal((await call({type:'context'})).cards.length, 0);
});

test('공개 소개를 다시 열면 갱신되고 전체 삭제 후에는 방 연결까지 지운다', async () => {
  const {call, room, chrome} = browser();
  for (const text of ['예전 소개', '새 소개']) {
    await call({type:'profile', plot:'x', title:room.title, fromRoom:room.room, cards:[{name:'봄',text}]},outer);
  }
  delete room.plot;
  assert.equal((await call({type:'context'})).cards[0].text, '새 소개');
  assert.equal(await call({type:'clearRecords'}, {id:'writer',url:chrome.runtime.getURL('popup/popup.html')}),true);
  assert.equal(chrome.storage.local.data['profile:테스트'], undefined);
  assert.equal(chrome.storage.local.data['roomPlot:abc'], undefined);
  assert.equal((await call({type:'context'})).cards.length, 0);
});

test('이전 버전에서 띄어쓰기를 꺼 두었어도 Tab으로 한 칸만 띄운다', async () => {
  const { input, key, type, chrome, update } = await mounted();
  chrome.storage.local.data.spacing = false;
  await update();
  for (const draft of ['안녕', '안녕 ']) {
    type(draft);
    key('Tab');
    assert.equal(input.value, '안녕 **');
    key('Tab');
    assert.equal(input.value, draft);
  }
});

test('프로필을 열지 않아도 내 발화의 뒤쪽 아바타에서 이름을 연결한다',async()=>{
  const {change,button,chrome}=await mounted();
  const avatar = {alt:'하늘',closest:()=>({previousElementSibling:{innerText:'하늘\n안녕'}})};
  await change([avatar]);
  button('등장인물 목록').click();
  assert.ok(button('내 설정 보기'));
  assert.equal(button('하늘 소개 보기'),undefined);
  assert.doesNotMatch(JSON.stringify(chrome.storage.local.data),/하늘|안녕/);
});
test('저장을 끄면 기기에서 프로필을 지우고 세션 안에서만 자동 연결한다',async()=>{
  const {call,chrome}=browser();
  const msg={type:'player',room:'abc',player:{name:'나래',text:'연극부'}};
  await call(msg,outer);
  await call({type:'setSync',name:'profiles',value:false},popup);
  assert.equal(chrome.storage.local.data['player:abc'],undefined);
  await call(msg,outer);
  assert.equal((await call({type:'context'})).player.text,'연극부');
  await chrome.storage.session.clear();
  assert.equal((await call({type:'context'})).player,null);
});

test('도감 안쪽과 인물 버튼은 유지하고 바깥 클릭은 초안과 클릭 동작을 보존하며 닫는다', async () => {
  const { doc, button, type, input, host, root } = await mounted();
  type('작성 중');
  const trigger = button('등장인물 목록');
  const panel = root().querySelector('.panel');
  trigger.click();
  for (const target of [panel, trigger]) {
    doc.dispatchEvent({type:'pointerdown', target:host(), composedPath:()=>[target,host()]});
    assert.equal(panel.hidden,false);
  }
  const click = doc.dispatchEvent({type:'pointerdown',target:input});
  assert.equal(panel.hidden,true);
  assert.equal(click.prevented,undefined);
  assert.equal(input.value,'작성 중');
});

test('제타 상위 화면의 바깥 클릭만 상세 화면과 검색창을 닫는다', async () => {
  const { frame, parentWindow, button, root, key, input, type } = await mounted();
  type('초안 ');
  const panel = root().querySelector('.panel');
  const signal = {type:'message',source:parentWindow,origin:'https://zeta-ai.io',data:'zeta-writer:outside-pointer'};
  button('등장인물 목록').click();
  button('별하 소개 보기').click();
  for (const invalid of [{source:{}},{origin:'https://example.org'},{data:'other'}]) {
    frame.dispatchEvent({...signal,...invalid});
    assert.equal(panel.hidden,false);
  }
  frame.dispatchEvent(signal);
  assert.equal(panel.hidden,true);
  lookup(key);
  assert.equal(panel.hidden,false);
  frame.dispatchEvent(signal);
  assert.equal(panel.hidden,true);
  assert.equal(input.value,'초안 ');
});

test('저장을 다시 켜면 세션의 내 소개만 옮기고 이름만 확인해도 보존한다', async()=>{
  const {call,chrome}=browser();
  const sync = value => call({type:'setSync',name:'profiles',value},popup);
  await sync(false);
  await call({type:'player',room:'abc',player:{name:'솔',text:'친구'}},outer);
  await chrome.storage.session.set({'seen:abc':['가람']});
  await sync(true);
  assert.equal(chrome.storage.session.data['player:abc'],undefined);
  assert.deepEqual(chrome.storage.session.data['seen:abc'],['가람']);
  assert.equal(chrome.storage.local.data['seen:abc'],undefined);
  await call({type:'player',room:'abc',player:{name:'솔',text:'',partial:true}},outer);
  assert.equal((await call({type:'context'})).player.text,'친구');
});

test('공개 소개 로딩 중에는 기존 설명을 유지하고 완료 후 삭제를 반영한다', async()=>{
  const {call,room}=browser();
  const save = (text,complete) => call({type:'profile',plot:'x',title:room.title,
    cards:[{name:'봄',text}],complete},outer);
  await save('사진부',true);
  await save('',false);
  assert.equal((await call({type:'context'})).cards[0].text,'사진부');
  await save('',true);
  assert.equal((await call({type:'context'})).cards[0].text,'');
});

test('명시적 프로필과 다른 과거 화자는 다시 스캔해도 한 번만 등록한다',()=>{
  let rows=[];
  const {watchRoster}=load(vm.createContext({document:{body:{}},MutationObserver:class{observe(){} disconnect(){}},setTimeout,clearTimeout}),
    'content/roster',{'content/editor':{speakerRows:()=>rows}});
  const roster=watchRoster({cards:[],player:{name:'봄',text:''}},()=>{});
  roster.scan();
  rows=[{name:'여름',node:{closest:()=>({previousElementSibling:{innerText:'여름'}})}}];
  roster.scan();
  roster.scan();
  assert.deepEqual([...roster.cards()].map(c=>c.name), ['여름']);
  roster.stop();
});

test('목록에서 방향키로 방만 선택하고 Enter를 떼면 한 번 입장한다', async () => {
  const doc = new Element('doc'), win = new Element('window');
  const location = {origin:outer.origin, pathname:'/ko/rooms', search:''};
  doc.body = doc.activeElement = new Element('body');
  doc.head = new Element('head');
  doc.createElement = tag => new Element(tag);
  const clicks = [];
  const links = ['a','b','c'].map(id => Object.assign(new Element('a'), {
    doc, origin:location.origin, pathname:'/ko/rooms/'+id,
    getClientRects:()=> id === 'b' ? [] : [{}],
    removeAttribute(k){ delete this.attrs[k]; }, click(){clicks.push(id);},
  }));
  let receive, change;
  const chrome = {runtime:{id:'writer',onMessage:{addListener(fn){receive=fn;}}},
    storage:{onChanged:{addListener(fn){change=fn;}}}};
  const back = {getClientRects:()=>[{}],click(){clicks.push('back');}};
  doc.querySelectorAll = q => q === 'main a[href]' ? links : q.startsWith('nav ') ? [back] : [];
  let onChange;
  const ctx = vm.createContext({chrome,location,document:doc,window:win,URLSearchParams,
    MutationObserver:class {
      constructor(fn){this.fn=fn;}
      observe(){onChange=this.fn;}
      disconnect(){onChange=null;}
    },
    getComputedStyle:()=>({visibility:'visible'})});
  load(ctx,'content/navigation',{storage:{settings:async s=>s}}).installNavigation();
  await tick();
  const press = (key,type='keydown',extra={})=>doc.dispatchEvent({type,key,isTrusted:true,...extra});
  doc.activeElement = new Element('input');
  assert.ok(!press('ArrowDown').prevented);
  doc.activeElement = doc.body;
  assert.ok(!press('ArrowDown','keydown',{isComposing:true}).prevented);
  press('ArrowDown');
  assert.equal(doc.activeElement,links[0]);
  press('ArrowDown');
  assert.equal(doc.activeElement,links[2]);
  press('ArrowUp');
  press('Enter');
  press('Enter','keydown',{repeat:true});
  assert.deepEqual(clicks,[]);
  press('Enter','keyup');
  assert.deepEqual(clicks,['a']);
  location.pathname = '/ko/rooms/a';
  let signals = 0, retries = 0;
  const scene = Object.assign(new Element('iframe'), {
    doc, contentWindow:{postMessage(data,origin){
      if(data==='zw:retry-entry'){retries++;return;}
      assert.equal(data,signals === 0 ? 'zw:focus-composer' : 'zw:restore-composer');
      assert.equal(origin,frame.origin);
      signals++;
    }},
    getBoundingClientRect:()=>({width:400,height:600,left:0,top:0}),
  });
  const query = doc.querySelectorAll;
  doc.querySelectorAll = q => q.startsWith('iframe') ? [scene] : query(q);
  doc.hasFocus = () => true;
  const ready = () => win.dispatchEvent({type:'message',origin:frame.origin,
    source:scene.contentWindow,data:'zw:composer-ready'});
  doc.elementFromPoint = () => doc.body;
  ready();
  assert.equal(signals,0);
  doc.elementFromPoint = () => scene;
  onChange();
  assert.equal(retries,1);
  assert.equal(onChange,null);
  assert.equal(signals,0);
  ready();
  assert.equal(signals,1);
  doc.activeElement = doc.body;
  assert.ok(press('Enter').prevented);
  assert.equal(signals,1);
  assert.ok(press('Enter','keyup').prevented);
  assert.equal(signals,2);
  assert.ok(doc.activeElement === scene);
  // After a rewarded ad Chrome may dispatch Enter to the parent even
  // though activeElement still points at the chat frame.
  doc.hasFocus = () => false;
  assert.ok(press('Enter').prevented);
  assert.ok(press('Enter','keydown',{repeat:true}).prevented);
  assert.equal(signals,2);
  assert.ok(press('Enter','keyup').prevented);
  assert.equal(signals,3);
  assert.ok(doc.activeElement === scene);
  doc.elementFromPoint = () => doc.body;
  assert.ok(!press('Enter').prevented);
  doc.elementFromPoint = () => scene;
  doc.activeElement = new Element('iframe');
  assert.ok(!press('Enter').prevented);
  doc.activeElement = scene;
  doc.hasFocus = () => true;
  assert.ok(!press('Enter').prevented);
  assert.equal(signals,3);
  const request = room => receive({type:'roomBack',room},{},()=>{});
  request('c');
  request('a');
  change({enabled:{newValue:false}},'local');
  request('a');
  assert.deepEqual(clicks,['a','back']);
});

test('Esc는 도감을 먼저 닫고 초안 재확인 후에만 같은 탭으로 뒤로가기를 전달한다', async () => {
  const app = await mounted();
  const {chrome,key,button,host,type,frame,input} = app;
  const calls = [];
  const send = chrome.tabs.sendMessage;
  chrome.tabs.sendMessage = async (tab,msg,opt) => {
    if (msg.type !== 'roomBack') return send(tab,msg,opt);
    calls.push([tab,opt.frameId,msg.room]);
    return true;
  };
  const esc = extra => key('Escape',{isTrusted:true,...extra});
  button('등장인물 목록').click();
  esc({target:host()});
  frame.dispatchEvent({type:'keyup',key:'Escape',target:input});
  esc({isComposing:true});
  type('안녕');
  esc();
  esc({repeat:true});
  type('안녕하세요');
  esc();
  await tick();
  assert.deepEqual(calls,[]);
  esc();
  await tick();
  assert.deepEqual(calls,[[88,0,'abc']]);
  type('');
  esc();
  await tick();
  assert.equal(calls.length,2);
});

test('입장 자동 초점은 상위 제타 페이지 확인 후 한 번만 적용한다', async () => {
  const app = await mounted();
  const {input,frame,doc,parentWindow} = app;
  focusFixture(app);
  input.blur();
  const signal = origin => frame.dispatchEvent({type:'message',source:parentWindow,origin,data:'zw:focus-composer'});
  signal('https://example.com');
  assert.ok(doc.activeElement === doc.body);
  signal(outer.origin);
  assert.ok(doc.activeElement === input);
  input.blur();
  signal(outer.origin);
  assert.ok(doc.activeElement === doc.body);
});

test('빈 곳에서 Enter를 떼면 초안과 커서 위치를 유지하고 다음 Enter는 제타에 맡긴다', async () => {
  const app = await mounted();
  const {doc,input,key,type} = app;
  focusFixture(app);
  type('작성 중');
  input.setSelectionRange(1,1);
  input.blur();
  const press = extra => key('Enter',{target:doc.body,isTrusted:true,...extra});
  assert.ok(!press({ctrlKey:true}).prevented);
  assert.ok(!press({isComposing:true}).prevented);
  assert.ok(press().prevented);
  assert.ok(press({repeat:true}).prevented);
  assert.ok(doc.activeElement === doc.body);
  assert.ok(press({type:'keyup'}).prevented);
  assert.ok(doc.activeElement === input);
  assert.equal(input.value,'작성 중');
  assert.equal(input.selectionStart,1);
  assert.ok(!key('Enter',{isTrusted:true}).prevented);
});

test('외부 여백에서 보낸 복귀 요청은 제타에서만 허용하며 다른 입력란을 보호한다', async () => {
  const app = await mounted();
  const {doc,input,frame,parentWindow} = app;
  focusFixture(app);
  input.blur();
  const restore = origin => frame.dispatchEvent({type:'message',source:parentWindow,origin,data:'zw:restore-composer'});
  restore('https://example.com');
  assert.ok(doc.activeElement === doc.body);
  const search = doc.activeElement = new Element('input');
  restore(outer.origin);
  assert.ok(doc.activeElement === search);
  doc.activeElement = doc.body;
  restore(outer.origin);
  assert.ok(doc.activeElement === input);
});

function confirmEntry({frame,parentWindow}) {
  frame.dispatchEvent({type:'message',source:parentWindow,origin:outer.origin,data:'zw:focus-composer'});
}
async function replaceInput(app) {
  const previous = app.input;
  const next = app.doc.createElement('textarea');
  next.placeholder = previous.placeholder;
  previous.parentElement.append(next);
  previous.blur();
  previous.remove();
  app.input = next;
  focusFixture(app);
  await app.update();
  return next;
}
test('입장 응답 전 입력창 교체는 재요청하고 성공 후 교체는 초점을 가져오지 않는다',async()=>{
  const app = await mounted(false,true);
  const next = await replaceInput(app);
  assert.equal(app.parentWindow.requests,2);
  confirmEntry(app);
  assert.ok(app.doc.activeElement === next);
  await replaceInput(app);
  confirmEntry(app);
  assert.ok(app.doc.activeElement === app.doc.body);
  assert.equal(app.parentWindow.requests,2);
});
test('입장 중 사용자가 클릭하거나 키를 누르면 입력창 교체 후에도 자동 초점을 취소한다',async()=>{
  for (const type of ['keydown','pointerdown']) {
    const app = await mounted(false,true);
    app.doc.dispatchEvent({type,key:'Tab'});
    await replaceInput(app);
    confirmEntry(app);
    assert.equal(app.parentWindow.requests,1);
    assert.ok(app.doc.activeElement === app.doc.body);
  }
});
test('초기 재시도가 끝난 뒤 채팅 프레임이 표시되면 다시 요청하고 성공 시 관찰을 멈춘다',async()=>{
  const app = await mounted(false,true);
  focusFixture(app);
  await new Promise(resolve=>setTimeout(resolve,980));
  const before = app.parentWindow.requests;
  app.frame.reveal?.();
  assert.ok(app.parentWindow.requests > before);
  confirmEntry(app);
  assert.ok(app.doc.activeElement === app.input);
  assert.equal(app.frame.reveal,null);
});
