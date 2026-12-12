const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dir = path.join(__dirname, '../dist');
const read = (name) => readFileSync(path.join(dir, name), 'utf8');
const ctx = vm.createContext({
  setTimeout, clearTimeout,
  location: { hostname: 'fixture', pathname: '/ko/rooms/abc-def' },
  document: { querySelector: () => ({ textContent: ' 여름 ' }) },
});
const {load}=require('./modules.cjs');
const w={...load(ctx,'core/writing'),...load(ctx,'core/characters'),...load(ctx,'content/editor')};
const p=load(ctx,'content/profile');
const plain = (x) => JSON.parse(JSON.stringify(x));
function change(value, edit) {
  assert.ok(edit);
  if (edit.text === undefined) return [value, edit.start];
  return [value.slice(0, edit.from) + edit.text + value.slice(edit.to), edit.start];
}
function toggle(value, a, b) {
  return change(value, w.toggle(value, a, b));
}
test('새 지문과 빈 지문 취소', () => {
  assert.deepEqual(toggle('안녕', 2), ['안녕**', 3]);
  assert.deepEqual(toggle('안녕**', 3), ['안녕', 2]);
});
test('지문 중간에서 닫는 별표 뒤로 이동', () => {
  assert.deepEqual(toggle('말 *안녕* 끝', 4), ['말 *안녕* 끝', 6]);
});
test('선택 구간만 감싸고 양쪽 문장 보존', () => {
  assert.deepEqual(toggle('A가나다B', 1, 4), ['A*가나다*B', 6]);
});
test('지문 전체 또는 안쪽 문구 전체를 선택하면 별표 한 쌍만 제거', () => {
  for (const range of [
    [1, 6],
    [2, 5],
  ])
    assert.deepEqual(toggle('A*가나다*B', ...range), ['A가나다B', 1]);
  const text = '🌙 별을 보며\n웃는다';
  const line = '*먼저* 안녕 *' + text + '* 반가워 *끝*';
  const start = line.indexOf(text);
  const edit = w.actionEdit(line, start, start + text.length);
  const [result] = change(line, edit);
  assert.equal(result, '*먼저* 안녕 ' + text + ' 반가워 *끝*');
  assert.equal(result.slice(edit.start, edit.end), text);
  assert.equal(w.toggle(line, 0, line.length), null);
});
test('별표가 섞인 선택은 손상 없이 거부', () => {
  assert.equal(w.toggle('안녕 *웃음*', 0, 6), null);
  assert.equal(w.toggle('*웃으면서*', 2, 4), null);
});
test('사용자가 직접 입력한 여는 별표 닫기', () => assert.deepEqual(toggle('*안녕', 3), ['*안녕*', 4]));
test('한글, 이모지, 줄바꿈을 포함한 선택', () => {
  const text = '🙋\n안녕';
  assert.deepEqual(toggle(text, 0, text.length), ['*' + text + '*', text.length + 2]);
});
test('연속 지문의 대사와 행동 파싱', () => {
  assert.deepEqual(plain(w.splitDialogue('야*웃음* 왜? *고개*').map((x) => [x.text, !!x.action])), [
    ['야', false],
    ['웃음', true],
    [' 왜? ', false],
    ['고개', true],
  ]);
  assert.equal(w.splitDialogue('열린 *별표')[0].text, '열린 *별표');
});
test('입력창 맨 앞과 공백 뒤에서 슬래시 한 번으로 검색한다', () => {
  for (const prefix of ['', '안녕 ', '한 줄\n', '다음　'])
    assert.equal(w.isLookupKey({key:'/'}, prefix, prefix.length), true);
});
test('날짜와 주소와 선택 영역은 그대로 두고 Ctrl+/로도 검색할 수 있다', () => {
  for (const prefix of ['12', 'https:', 'https:/', '둘', '*'])
    assert.equal(w.isLookupKey({key:'/'}, prefix, prefix.length), false);
  assert.equal(w.isLookupKey({key:'/'}, '본문', 0, 1), false);
  assert.equal(w.isLookupKey({key:'/',ctrlKey:true}, '본문', 0, 1), true);
  assert.equal(w.isLookupKey({ ctrlKey: true, key: '/' }), true);
  assert.equal(w.isLookupKey({ ctrlKey: true, code: 'Slash', key: 'Unidentified' }), true);
  for (const key of ['#', '@', 'a', '?']) assert.equal(w.isLookupKey({ key }), false);
});
test('다른 보조키를 함께 누르거나 Command만 쓰면 인물 검색을 열지 않는다', () => {
  const event = { key:'/', code:'Slash', ctrlKey:true };
  for (const mod of ['metaKey','altKey','shiftKey'])
    assert.equal(w.isLookupKey({...event, [mod]:true}), false);
  assert.equal(w.isLookupKey({key:'/',metaKey:true}), false);
});
test('입력기 조합 중에는 검색 단축키를 넘긴다', () => {
  const event = { ctrlKey:true, code:'Slash' };
  assert.equal(w.isLookupKey({...event, isComposing:true}), false);
  assert.equal(w.isLookupKey({...event, keyCode:229}), false);
});
test('목록의 Tab은 포커스 이동', () =>
  assert.equal(w.keyAction({ key: 'Tab' }, true, true), undefined));
test('한글 조합 중 Enter와 Tab은 건드리지 않음', () => {
  for (const key of ['Enter', 'Tab']) {
    assert.equal(w.keyAction({ key, isComposing: true }, true, true), undefined);
    assert.equal(w.keyAction({ key, keyCode: 229 }, true, true), undefined);
  }
});
test('열린 목록의 Enter와 일반 전송, Shift+Tab 분리', () => {
  assert.equal(w.keyAction({ key: 'Enter' }, true, true), 'Enter');
  assert.equal(w.keyAction({ key: 'Enter' }, null, true), undefined);
  assert.equal(w.keyAction({ key: 'Tab', shiftKey: true }, false, true), undefined);
  assert.equal(w.keyAction({ key: 'Tab' }, false, false), undefined);
  assert.equal(w.keyAction({ key: 'Tab' }, false, true), 'toggle');
});
test('공개 소개와 발화자 이름을 합치고 구버전 메모로 덮지 않음', () => {
  const cards = w.combine(
    [
      { name: 'A', text: '기본' },
      { name: 'C', text: '공개' },
    ],
    ['A', 'B'],
    [{ name: 'A', text: '이전 메모' }],
  );
  assert.equal(cards.length, 3);
  assert.equal(cards[0].text, '기본');
  assert.equal(cards[1].source, '대화 중');
});
test('명시된 성격만 우선 표시하고 자유 서술은 첫 문장을 그대로 사용', () => {
  const peek = (text) => w.overview({text}).excerpt;
  assert.equal(peek('나이: 25세\n관계: 동료\n성격: 말수가 적다. 눈치가 빠르다.'), '말수가 적다. 눈치가 빠르다.');
  assert.equal(peek('이름: 은하 · 역할: 매니저 · 키: 170cm'), '매니저');
  assert.equal(peek('동아리 부장\n성격은 쾌활함\n나의 친구'), '동아리 부장');
  assert.equal(peek('일기장에 매일 기록한다. 다음 문장.'), '일기장에 매일 기록한다.');
});
test('한 줄에 나열한 항목과 여러 줄 설명, 표시 없는 서술 보존', () => {
  const source = '천문부원.\n성격： 신중함 · 말투: 느긋함\n짧은 농담도 한다.\n- 좋아하는 것: 별빛';
  assert.deepEqual(plain(w.sections(source)), [
    { label: '', body: '천문부원.' },
    { label: '성격', body: '신중함' },
    { label: '말투', body: '느긋함\n짧은 농담도 한다.' },
    { label: '좋아하는 것', body: '별빛' },
  ]);
  assert.equal(w.sections('이른 아침\n조용한 교실.')[0].body, '이른 아침\n조용한 교실.');
});
test('260자 이후의 글과 이모지를 보존하고 목록용 발췌만 짧게 표시', () => {
  const long = '성격: ' + '🌌'.repeat(500) + '\n기타: 겨울 하늘을 좋아함';
  assert.equal(w.publicIntro(long), long);
  assert.equal(w.sections(long).at(-1).body, '겨울 하늘을 좋아함');
  assert.equal(w.overview({ text: long }).excerpt, '🌌'.repeat(57) + '…');
});
const txt = textContent => ({nodeType:3,textContent});
const node = (tagName,...childNodes) => ({nodeType:1,tagName,childNodes});
test('제타에서 확인한 프로필 구조와 중복 아바타 처리', () => {
  const avatar = { alt: 'Profile image of 윤슬' };
  const row = {
    querySelector: () => avatar,
    children: [
      { textContent: '', contains: () => true },
      { textContent: '윤슬', contains: () => false, nextElementSibling: node('DIV',txt('친구\n털털함')) },
    ],
  };
  const heading = { textContent: '캐릭터', parentElement: { children: [row, row] } };
  const doc = { querySelector: () => ({ textContent: ' 여름 ' }), querySelectorAll: () => [heading] };
  assert.deepEqual(plain(p.readProfile(doc)), {
    title: '여름',
    cards: [{ name: '윤슬', text: '친구\n털털함' }],
  });
  assert.equal(p.readProfile({ ...doc, querySelectorAll: () => [] }), undefined);
});
test('방과 프로필에서 구별되는 URL', () => {
  assert.deepEqual(plain(p.context()), { title: '여름', room: 'abc-def' });
  ctx.location.pathname = '/ko/plots/ab/profile';
  assert.equal(p.context().room, '');
});
test('숨김, 편집 불가, 다른 용도 텍스트 영역 제외', () => {
  ctx.getComputedStyle = node => ({ visibility: node.visibility || 'visible' });
  const t = {
    placeholder: '내용 입력하기',
    getBoundingClientRect: () => ({ width: 310 }),
    closest: () => null,
  };
  const doc = {
    querySelectorAll: () => [
      t,
      { ...t, visibility: 'hidden' },
      { ...t, disabled: true },
      { ...t, readOnly: true },
      { ...t, placeholder: '검색' },
    ],
    querySelector: () => null,
  };
  assert.equal(w.findInput(doc), t);
  assert.equal(w.findInput({ ...doc, querySelectorAll: () => [t, t] }), undefined);
  assert.equal(
    w.findInput({ ...doc, querySelectorAll: () => [{ ...t, placeholder: '검색' }] }),
    undefined,
  );
});
test('최대 길이 초과 시 초안 유지', () => {
  const t = { value: '1234', maxLength: 5, isConnected: true, focus() {} };
  assert.match(w.applyEdit(t, w.toggle(t.value, 4)), /길이/);
  assert.equal(t.value, '1234');
});
test('네이티브 삽입 실패 시 값 변경과 input 이벤트 한 번', () => {
  class Area {
    constructor() {
      this.v = '안녕';
      this.isConnected = true;
      this.maxLength = 5000;
      this.sent = [];
    }
    get value() {
      return this.v;
    }
    set value(x) {
      this.v = x;
    }
    focus() {}
    setSelectionRange(a, b) {
      this.range = [a, b];
    }
    dispatchEvent(e) {
      this.sent.push(e.type);
    }
  }
  ctx.HTMLTextAreaElement = Area;
  ctx.InputEvent = class {
    constructor(type) {
      this.type = type;
    }
  };
  const t = new Area();
  w.applyEdit(t, w.toggle(t.value, 2));
  assert.equal(t.value, '안녕**');
  assert.deepEqual(t.range, [3, 3]);
  assert.deepEqual(t.sent, ['input']);
});
test('확장 구성 파일과 최소 권한', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.deepEqual(m.permissions, ['storage']);
  assert.equal(m.manifest_version, 3);
  assert.ok(
    m.content_scripts.some(
      (s) => s.all_frames && s.matches.includes('https://frame.pingpong.ai/v2/index.html*'),
    ),
  );
  const assets = [
    ...m.content_scripts.flatMap((s) => s.js),
    m.background.service_worker,
    m.action.default_popup,
    ...Object.values(m.icons),
  ];
  for (const file of assets) assert.ok(existsSync(path.join(dir, file)), file);
  for (const file of assets.filter((a) => a.endsWith('.js'))) {
    new vm.Script(read(file));
    assert.doesNotMatch(read(file), /fetch\(|XMLHttpRequest|new WebSocket|\.innerHTML\s*=/);
  }
});

test('선택한 여러 줄에만 별표를 넣고 제거해도 이모지와 공백을 보존한다', () => {
  const text = '🙋 잠깐\n고개를 든다';
  const prefix = '그래.  ';
  const value = prefix + text + '  안녕';
  const start = prefix.length, end = start + text.length;
  const [formatted] = change(value, w.actionEdit(value, start, end));
  assert.equal(formatted, prefix + '*' + text + '*  안녕');
  assert.deepEqual(change(formatted, w.actionEdit(formatted, start + 1, end + 1)), [value, start]);
});
test('여러 지문 중 한 곳을 선택해 해제하면 다른 지문은 그대로 둔다', () => {
  const before = '*웃으며* 그래. *손을 흔든다* 잘 가.';
  const from = before.indexOf('*손');
  const to = before.indexOf(' 잘 가.');
  assert.deepEqual(change(before, w.actionEdit(before, from, to)),
    ['*웃으며* 그래. 손을 흔든다 잘 가.', from]);
});
test('자동 공백은 문장 끝에만 삽입, 남은 길이가 부족하면 생략', () => {
  assert.deepEqual(change('안녕', w.actionEdit('안녕', 2, 2)), ['안녕 **', 4]);
  assert.deepEqual(change('안녕', w.actionEdit('안녕', 2, 2, -1, 4)), ['안녕**', 3]);
  assert.deepEqual(change('가나', w.actionEdit('가나', 1, 1)), ['가**나', 2]);
  assert.deepEqual(change('*아* 대사', w.actionEdit('*아* 대사', 2, 2)), ['*아* 대사', 4]);
  assert.deepEqual(change('*아*', w.actionEdit('*아*', 2, 2, -1, 3)), ['*아*', 3]);
});
test('대사와 지문을 오갈 때 기본으로 한 칸 띄운다', () => {
  assert.deepEqual(change('대사', w.actionEdit('대사', 2, 2)), ['대사 **', 4]);
  assert.deepEqual(change('*아*', w.actionEdit('*아*', 2, 2)), ['*아* ', 4]);
});
test('연속 지문의 경계와 빈 지문 구별', () => {
  assert.equal(w.isEmptyPair('*아**야*', 3, 3), false);
  assert.equal(w.isEmptyPair('**', 1, 1), true);
  assert.equal(w.isEmptyPair('**', 1, 2), false);
});
const {activeProfile, confirmedProfile}=load(ctx,'content/player');
function card(text, disabled = false) {
  return {
    disabled,
    innerText: text,
    getAttribute: () => null,
    querySelector: (q) => (q === 'img' || (q === 'svg' && disabled) ? {} : null),
  };
}
function dialog(name, buttons) {
  return { getAttribute: () => name, querySelectorAll: () => buttons };
}
test('동명이 있는 대화 프로필에서 현재 선택된 카드의 설명만 가져오기', () => {
  const a = card('은하\n추천 설정'),
    b = card('은하\n차분한 성격\n천문부', true);
  assert.deepEqual(plain(activeProfile(dialog('대화 프로필', [a, b]))), {
    name: '은하',
    text: '차분한 성격\n천문부',
    partial: false,
  });
});
test('선택 표시가 없거나 모호한 목록에서는 프로필을 추측하지 않음', () => {
  const b = card('후보', true);
  assert.equal(activeProfile(dialog('대화 프로필', [card('추천')])), null);
  assert.equal(activeProfile(dialog('대화 프로필', [b, b])), null);
  assert.equal(activeProfile(dialog('계정 프로필', [b])), null);
});
test('대화 메뉴의 이름은 설명 없는 부분 정보로만 처리', () => {
  const item = { children: [{ innerText: '대화 프로필' }, { innerText: '가람' }] };
  assert.deepEqual(plain(activeProfile(dialog('Chat menu', [item]))), {
    name: '가람',
    text: '',
    partial: true,
  });
});
test('편집 화면에서 명시적으로 선택하는 경우에만 이름과 설명 사용', () => {
  const edit = {
    ...dialog('대화 프로필 편집', [{ value: '조용한 편' }]),
    querySelector: () => ({ value: ' 지온 ' }),
  };
  const submit = { innerText: '이 프로필 선택하기', querySelector: () => null };
  assert.equal(confirmedProfile(edit, { ...submit, innerText: '취소' }), null);
  assert.equal(confirmedProfile(edit, { ...submit, disabled: true }), null);
  assert.deepEqual(plain(confirmedProfile(edit, submit)), {
    name: '지온',
    text: '조용한 편',
    partial: false,
  });
});

test('강조, 대괄호, 전각 기호와 글머리표는 요약 문장에서 제외한다', () => {
  for (const heading of [
    '**성격**',
    '**성격:**',
    '[성격]',
    '【성격】',
    '### 성격',
    '성격：',
    '- 성격',
  ]) {
    const text = '관계: 소꿉친구\n' + heading + '\n• 낯을 가린다.\n취미: 산책';
    assert.deepEqual(plain(w.overview({ text })), { label: '성격', excerpt: '낯을 가린다.' });
  }
  assert.equal(w.overview({ text: '[성격] 솔직하다.' }).excerpt, '솔직하다.');
});
const examples = [
  ['성격', '당차다.'], ['성향', '침착하다.'], ['역할', '주인공의 동료'],
  ['직업', '변호사'], ['포지션', '리더'], ['나와의 관계', '오랜 친구'],
  ['유저와의 관계', '동급생'], ['특징', '자주 웃는다.'], ['특이사항', '새벽에 일어난다.'],
  ['말투', '반말'], ['소속', '미술부'], ['학교', '해솔중'], ['문파', '청운문'],
];
for (const [i, [label, excerpt]] of examples.entries()) {
  test('순서를 뒤집어도 우선 항목을 발췌 · ' + label, () => {
    const text = examples.slice(i).reverse().map(([l, e]) => l + ': ' + e).join('\n');
    assert.deepEqual(plain(w.overview({text})), {label, excerpt});
  });
}
test('다른 인물과의 관계는 해당 인물의 역할이나 내 관계로 사용하지 않음', () => {
  const named = '지훈과의 관계: 첫째 제자.';
  for (const sep of ['\n\n', ' ']) {
    const text = ['성격: 가르칠 때는 엄격하다.', named, '해솔과의 관계: 막내 제자.'].join(sep);
    assert.deepEqual(plain(w.overview({text})), {label:'성격',excerpt:'가르칠 때는 엄격하다.'});
    assert.equal(w.sections(text)[1].label, '지훈과의 관계');
  }
  assert.equal(w.overview({text:named}).excerpt, '소개 전체 보기');
  assert.equal(w.sections('강 지훈과의 관계: 첫째 제자.')[0].label, '강 지훈과의 관계');
});
test('부정문을 관계나 역할 태그로 바꾸지 않는다', () => {
  const text = '기타: 열두 살 때부터 만난 친구가 아니다.';
  assert.deepEqual(plain(w.overview({text})),{label:'기타',excerpt:'열두 살 때부터 만난 친구가 아니다.'});
});
test('이름과 신체 정보 뒤에서 소개를 찾는다', () => {
  for (const sep of ['\n', ' ']) {
    const text = ['루아 벨', '여성, 26세, 171cm.', '남쪽 섬의 총독.'].join(sep);
    assert.deepEqual(plain(w.overview({name:'루아',text})),{label:'원문',excerpt:'남쪽 섬의 총독.'});
  }
  assert.equal(w.overview({text:'19살 남자.\n185cm 71kg.\n사람을 잘 믿는다.'}).excerpt,'사람을 잘 믿는다.');
  assert.equal(w.overview({text:'이름: 소라\n성별: 여성\n나이: 20세'}).excerpt,'소개 전체 보기');
});
test('이모지나 서식 문자가 있는 소개, 긴 두 번째 문장', () => {
  const text = '24세, 남자.\n외모: 갈색 머리.\n\u200b포지션: 리더. 팀의 맏이.\n🌠';
  assert.equal(w.overview({text}).excerpt, '리더. 팀의 맏이.');
  assert.equal(w.overview({text:'성격: 단순하다. ' + '길다'.repeat(45)}).excerpt,'단순하다.');
});
test('다른 항목에 적힌 정보를 성격 발췌에 섞지 않는다', () => {
  for (const end of ['\n생존 여부: 미정',' 1인칭: 나',' 생존여부- 미정','\n다른 인물의 성격: 외향적임'])
    assert.equal(w.overview({text:'성격: 솔직함'+end}).excerpt, '솔직함');
});
test('독립 제목과 글머리표, 비어 있는 항목', () => {
  const text = '성격\n- 호기심이 많다.\n말투: 반말';
  assert.equal(w.overview({text}).excerpt,'호기심이 많다.');
  for(const value of ['','-','미상','비공개','없음']) {
    assert.equal(w.overview({text:'성격: '+value+'\n역할: 부장'}).excerpt,'부장');
  }
});
test('설정이 없는 새 인물의 대사를 항목으로 읽지 않음', () => {
  assert.deepEqual(plain(w.overview({text:'“직업: 동료. 다음 대사.”',source:'최근 대사'})),
    {label:'최근 대사',excerpt:'“직업: 동료.”'});
  assert.deepEqual(plain(w.overview({text:'공개 소개 없음',source:'자동 등록'})),
    {label:'자동 등록',excerpt:'공개 소개 없음'});
});
test('이름과 문장이 섞인 자유 서술을 쪼개지 않는다', () => {
  const text='성격은 조용하지만 관계가 깊어지면 달라진다.\n좋아하는 것도 많다.';
  assert.deepEqual(plain(w.sections(text)),[{label:'',body:text}]);
});
test('학년 조건과 기타 정보는 상세에서 보존', () => {
  for (const label of ['학년·반','학년/반','학년.반']) {
    const text=label+': 2학년 A반 (전학 예정)\n성격: 차분하다. 질문이 많다. 또 다른 문장.\n기타: 방송부 매니저.';
    assert.equal(w.overview({text}).excerpt,'차분하다. 질문이 많다.');
    assert.match(w.sections(text)[0].body,/전학 예정/);
    assert.equal(w.sections(text).at(-1).body,'방송부 매니저.');
  }
});
test('장문에서 검색어 주변의 원문만 표시', () => {
  assert.match(w.matchExcerpt('ABC'.repeat(50)+' 관측대의 새 회원.','관측대'), /관측대의 새 회원/);
  assert.equal(w.matchExcerpt('부장','관찰'), '');
});

test('작품마다 새로운 제목을 다른 값이 이어지는 단독 행에서 찾는다', () => {
  const profiles = ['새벽', '노을'].map((n, i) => ({
    name: n, text: '외모\n단발\n\n별의 흔적\n\n1, ' + n + '\n2, 관찰\n\n성격\n꼼꼼하다.\n\n말투\n반말\n\n피하는 계절\n' + ['여름','겨울'][i],
  }));
  const group = w.withHeadings(profiles);
  const [item] = w.combine(group, []);
  const parts = plain(w.sections(item.text, item.headings));
  assert.deepEqual(parts.map(p => p.label), ['외모','별의 흔적','성격','말투','피하는 계절']);
  assert.equal(parts[1].body,'1, 새벽\n2, 관찰');
  assert.equal(parts[3].body,'반말');
  assert.equal(item.text,profiles[0].text);
  assert.equal(w.overview(item).excerpt, '꼼꼼하다.');
  assert.equal(w.withHeadings(profiles.slice(0,1))[0].headings, undefined);
});
test('힘주어 쓴 제목, 숫자 목록, 구분선과 첫 줄 정보를 분리한다', () => {
  const text = '**22 ｜ 여 ｜ 4세대**\n\n---\n\n### 외모\n은발\n\n### 표식\n> **1, 별**\n> **2, 달**\n\n---\n\n**성격**\n차분하다.\n\n**말투**\n낮은 존댓말\n\n**꺼리는 것**\n소음';
  const parts = plain(w.sections(text));
  assert.deepEqual(parts.map(x => x.label), ['', '외모', '표식', '성격', '말투', '꺼리는 것']);
  assert.equal(parts[0].body,'22 ｜ 여 ｜ 4세대');
  assert.equal(parts[2].body,'1, 별\n2, 달');
  assert.equal(parts[4].body,'낮은 존댓말');
  assert.equal(w.overview({text}).excerpt,'차분하다.');
  assert.equal(w.basicInfo(text),'22 ｜ 여 ｜ 4세대');
});
test('서식 없는 한 장의 모호한 뒷문단은 말투에 붙지 않는다', () => {
  const text = '말투\n조용하다.\n\n낯선 제목\n목소리';
  assert.deepEqual(plain(w.sections(text)), [{label:'말투',body:'조용하다.'},{label:'',body:'낯선 제목\n목소리'}]);
  assert.equal(w.overview({text}).excerpt,'조용하다.');
});
test('문장 중간의 강조, 반복된 같은 문구는 자동 제목으로 보지 않는다', () => {
  const cards = ['나리','아린'].map(name=>({name,text:'유난히 **새벽**을 좋아한다.\n\n오늘도\n해가 떴다.'}));
  assert.deepEqual(plain(w.withHeadings(cards)), cards);
  assert.equal(w.sections(cards[0].text)[0].label,'');
});
test('나이와 학년은 보조 정보이고 마침표 뒤 공백이 없어도 문장을 구분한다', () => {
  for (const info of ['19살(고3)','18살 (고2)','17세(고1)','21 ｜ 남 ｜ 2세대']) {
    const text = info+'\n작은 극단을 이끈다.모두가 그를 믿는다.';
    assert.equal(w.basicInfo(text),info);
    assert.equal(w.overview({text}).excerpt,'작은 극단을 이끈다.');
  }
  assert.equal(w.basicInfo('19살에 우승했다.'),'');
  assert.equal(w.overview({text:'2.5년 동안 기다렸다.'}).excerpt,'2.5년 동안 기다렸다.');
});
test('제타에서 굵게 표시한 단독 제목을 보존하고 문장 속 굵은 단어는 제외한다', () => {
  const avatar = { alt:'Profile image of 나래' };
  const bio = {
    innerText:'외모\n긴 머리\n달의 이름\n푸른 달이 뜬다.',
    ...node('DIV',txt('외모\n긴 머리\n'),node('B',txt('달의 이름')),node('BR'),node('STRONG',txt('푸른 달')),txt('이 뜬다.')),
  };
  const row = {querySelector:()=>avatar,children:[{textContent:'나래',contains:()=>false,nextElementSibling:bio}]};
  const doc = {querySelector:()=>({textContent:'초승달'}),querySelectorAll:()=>[{textContent:'캐릭터',parentElement:{children:[row]}}]};
  const [card] = p.readProfile(doc).cards;
  assert.deepEqual(plain(card.headings),[2]);
  assert.equal(card.text,bio.innerText);
  assert.deepEqual(plain(w.sections(card.text,card.headings)),[{label:'외모',body:'긴 머리'},{label:'달의 이름',body:'푸른 달이 뜬다.'}]);
});
test('빈 줄을 잃은 반복 양식은 세 카드의 서로 다른 내용으로 확인', () => {
  const cards = ['주황','파랑','노랑'].map((color, i) => ({
    name:'단원'+i, text:'말투\n짧은 대답\n상징색\n'+color,
  }));
  assert.equal(w.withHeadings(cards.slice(0,2))[0].headings,undefined);
  for(const card of w.withHeadings(cards)) {
    assert.equal(w.sections(card.text,card.headings)[1].label,'상징색');
    assert.equal(w.overview(card).excerpt,'짧은 대답');
  }
});

test('장식 기호는 독립 행을 만들지 않고 복합 제목과 본문을 보존한다', () => {
  const rows = [
    ['성별/나이', '여성, 25세'], ['직업', '기록관'],
    ['성격', '온화함 / 배려심 / 신중함'],
    ['부원들을 대하는 태도', '후배들의 의견을 존중한다.'],
    ['서하를 대하는 태도', '오래 함께한 동료.'],
  ];
  const expected = rows.map(([label, body]) => ({label, body}));
  for (const prefix of ['◈ ', '◈', '◆ ', '✦ ', '• ', '🗂️ ', '💬', '']) {
    const text = rows.map(([k,v]) => prefix + k + ': ' + v).join('\n\n');
    assert.deepEqual(plain(w.sections(text)), expected, prefix);
    assert.deepEqual(plain(w.overview({text})), { label: '성격', excerpt: rows[2][1] });
    assert.equal(w.publicIntro(text),text);
  }
});
test('같은 줄의 장식과 전각 구분자, 문장 안의 기호와 시각 구별', () => {
  const text = '◈ 성별/나이：남성, 향년 32세 ◈ 직업: 작가 ◈ 성격: 여유 / 신중함 ◈ 특징: 🌙 21:30에 기록함. 표식은 ◈ 모양.';
  assert.deepEqual(plain(w.sections(text)), [
    { label:'성별/나이', body:'남성, 향년 32세' },
    { label:'직업', body:'작가' },
    { label:'성격', body:'여유 / 신중함' },
    { label:'특징', body:'🌙 21:30에 기록함. 표식은 ◈ 모양.' },
  ]);
});
test('장식이 있는 강조 제목도 발췌하고 여러 줄 본문을 한 항목에 둔다', () => {
  const text = '◈ **성격**: 차분함\n컨디션에 따라 달라짐\n◈ **처음 만난 날:** 늦은 봄';
  assert.deepEqual(plain(w.sections(text)), [
    {label:'성격',body:'차분함\n컨디션에 따라 달라짐'},
    {label:'처음 만난 날',body:'늦은 봄'},
  ]);
});
test('제목이 없는 일반 문단에서 장식 기호와 슬래시를 지우지 않는다', () => {
  const text = '◈ 소식이 오면 반가워한다.\n웃음 / 장난 / 배려';
  assert.deepEqual(plain(w.sections(text)), [{label:'',body:text}]);
});

test('콜론이나 줄바꿈 없이 이어지는 기호와 성격 목록', () => {
  const traits = ['신중함', '집중력이 좋음', '낯을 가림', '손이 빠름', '수다스러움', '자신감이 넘침', '긍정적임'];
  for (const icon of ['■','◈ ', '🔷','◆', '💬 ']) {
    for (const gap of ['', '  ', '\n', '\n\n']) {
      const text = ['나이 27세','외모 짧은 머리','성격 -'+traits.join(' -'),'특징 오래된 사진을 모은다.']
        .map(line => icon + line).join(gap);
      const parts = w.sections(text);
      assert.deepEqual(plain(parts).map(p=>p.label), ['나이','외모','성격','특징']);
      assert.deepEqual(plain(w.bulletItems(parts[2].body)), traits);
      assert.deepEqual(plain(w.overview({text})), {label:'성격',excerpt:'신중함 · 집중력이 좋음'});
      assert.equal(parts[3].body,'오래된 사진을 모은다.');
    }
  }
});
test('기호와 콜론을 섞은 제목, 항목명 속 공백과 슬래시 보존', () => {
  const text = '■성별/나이 여성, 21세 ◈ 서하를 대하는 태도: 친절함 ◆성격-침착함 -용감함 ■말투：존댓말';
  assert.deepEqual(plain(w.sections(text)), [
    {label:'성별/나이',body:'여성, 21세'},
    {label:'서하를 대하는 태도',body:'친절함'},
    {label:'성격',body:'-침착함 -용감함'},
    {label:'말투',body:'존댓말'},
  ]);
});
test('기호가 들어간 평문과 조사 붙은 낱말은 제목으로 오인하지 않는다', () => {
  for(const text of ['■성격은 차분하다.', '■나이를 알 수 없다.', '별을 ■ 모양으로 그린다.'])
    assert.deepEqual(plain(w.sections(text)), [{label:'',body:text}]);
  assert.equal(w.sections('■성격 차분함 🌙 밤에 활동함 ■특징 손이 빠름')[0].body, '차분함 🌙 밤에 활동함');
});
test('붙여 쓴 글머리와 띄어 쓴 글머리, 음수와 하이픈 구분', () => {
  assert.deepEqual(plain(w.bulletItems('-관측은 -5도까지 가능 - K-POP을 좋아함\n-아침형 인간')),
    ['관측은 -5도까지 가능','K-POP을 좋아함','아침형 인간']);
  for (const value of ['-10도', 'K-POP 팬', '활달함 - 다정함']) assert.deepEqual(plain(w.bulletItems(value)), []);
  assert.equal(w.overview({text:'■성격 -낯을 가림'}).excerpt, '낯을 가림');
});
test('창에 표시할 첫 두 목록이 너무 길면 첫 항목만 남긴다', () => {
  assert.equal(w.overview({text:'■성격 -신중함 -' + '천천히 '.repeat(30)}).excerpt, '신중함');
});

test('목록의 확실한 성격 발췌와 상세 화면의 원문 우선 결정은 독립적이다', () => {
  for (const text of [
    '성격: 차분함',
    '성격: 차분함\n말투:',
    '성격: 차분함\n말투: 존댓말\n말투: 반말',
    '성격: 차분함\n\n어느 날의 기록\n낯선 문단\n취미: 산책',
  ]) {
    const card = { text, source:'공개 소개' };
    assert.deepEqual(plain(w.readerSections(card)), []);
    assert.equal(w.quickView(card).excerpt, '차분함');
  }
});
test('직업과 성격은 함께 표시하되 타인과의 관계나 긴 설명은 이름 옆에 붙이지 않음', () => {
  const make = (extra) => ({ source:'공개 소개', text:'성격: 명랑함\n' + extra });
  assert.equal(w.quickView(make('직업: 기록관')).hint, '기록관');
  assert.equal(w.quickView(make('역할: 동아리를 이끌고 후배들에게 여러 활동을 가르친다.')).hint, '');
  assert.equal(w.quickView(make('지수와의 관계: 친구')).hint, '');
  assert.equal(w.quickView(make('역할: 미상')).hint, '');
  assert.equal(w.quickView(make('직업: 기록관\n직업: 작가')).hint, '');
});
test('낯선 항목명만 있는 경우 원문의 문맥을 붙여서 발췌', () => {
  const card = { text:'어느 날의 약속: 정오에 다시 만나기', source:'공개 소개' };
  assert.equal(w.quickView(card).label, '원문');
  assert.equal(w.quickView(card).excerpt, card.text);
});
test('대사는 항목 모양이어도 원문 유지', () => {
  const card = { text:'성격: 용감함\n직업: 배우', source:'최근 대사' };
  assert.equal(w.readerSections(card).length, 0);
  assert.equal(w.quickView(card).label,'최근 대사');
  assert.equal(w.quickView(card).hint,undefined);
});
test('작가의 전체 줄 강조와 목록을 본문과 분리하여 보관한다', () => {
  const bio={
    innerText:'여름 기록\n별을 본다.\n밤을 걷는다.',
    ...node('DIV',node('B',txt('여름 기록')),node('UL',node('LI',txt('별을 본다.')),node('LI',txt('밤을 걷는다.')))),
  };
  const avatar={alt:'Profile image of 아린'};
  const row={querySelector:()=>avatar,children:[{textContent:'아린',contains:()=>false,nextElementSibling:bio}]};
  const doc={querySelector:()=>({textContent:'작품'}),querySelectorAll:()=>[{textContent:'캐릭터',parentElement:{children:[row]}}]};
  const card=p.readProfile(doc).cards[0];
  assert.deepEqual(plain(card.layout),{bold:[0],list:[1,2]});
  assert.equal(card.text,bio.innerText);
  assert.equal(w.readerSections(card).length,0);
});

test('정보 다음에 나오는 복합 성격 제목은 첫 줄을 그대로 발췌한다', () => {
  for (const title of ['성격과 말투', '성격 및 말투', '성격·말투', '성격/말투', '성격 & 말투']) {
    for (const prefix of ['', '## ']) {
      const text = [prefix+'정보', '', '- 실명: 한새봄', '- 활동명: 단비', '- 직업: 사진가',
        '', prefix+'외모 및 복장', '- 검은 모자', '', prefix+title, '',
        '- 활발함, 리더십, 반말', '- 관측에 실패한 날 침울했다.', '---', '## 다음 장', '부연 설명'].join('\n');
      const card = {name: '새봄', source:'공개 소개', text};
      assert.equal(w.quickView(card).excerpt, '활발함, 리더십, 반말');
      assert.equal(w.quickView(card).label, title);
      assert.equal(w.directMatch([card], '단비'), card);
    }
  }
});

test('같은 활동명, 타인의 언급, 대사 속 이름은 바로 보기를 열지 않는다', () => {
  const card = (name, text) => ({name, source: '공개 소개', text});
  const a = card('해솔','활동명: 여름\n성격: 차분함');
  const b = card('다솔','활동명: 여름\n성격: 해솔과는 정반대.');
  assert.equal(w.directMatch([a,b], '여름'), undefined);
  assert.equal(w.directMatch([a,b], '해솔'), a);
  assert.equal(w.directMatch([b], '해솔'), undefined);
  assert.equal(w.directMatch([{...a, source:'최근 대사'}], '여름'), undefined);
  assert.equal(w.directMatch([a,b], ''), undefined);
});

test('성격이 없을 때도 빈 제목을 첫 문장으로 표시하지 않는다', () => {
  for (const title of ['정보', '## 정보', '**기본 정보**']) {
    const text = title+'\n실명: 한새봄\n## 관측 기록\n비가 내렸다.';
    const preview = w.quickView({name:'새봄', source:'공개 소개', text});
    assert.doesNotMatch(preview.excerpt,/정보|^##/);
  }
});

test('역슬래시로 무효화되는 지문 구분자는 삽입하지 않는다', () => {
  assert.equal(w.toggle('경로\\',0,3),null);
  assert.equal(w.toggle('경로\\뒤',3,4),null);
  assert.equal(w.toggle('경로\\',3),null);
  assert.equal(w.toggle('경로',0,2).text,'*경로*');
});
test('한 줄 복합 항목은 다른 사람의 성격을 앞 문장에 붙이지 않는다', () => {
  const text = '성격: 차분함 · 지수의 성격: 활발함';
  assert.deepEqual(plain(w.sections(text)),plain(w.sections(text.replace(' · ','\n'))));
  assert.equal(w.overview({text}).excerpt,'차분함');
  assert.equal(w.sections('성격: 차분함 · 말투: 반말')[1].label,'말투');
});
test('대소문자 변환으로 길이가 변해도 검색 발췌는 원문 한 줄만 포함한다', () => {
  assert.equal(w.matchExcerpt('İ\nabc\n다음 줄','abc'),'abc');
  assert.equal(w.matchExcerpt('İ'.repeat(19)+'ABC','abc'),'…'+'İ'.repeat(18)+'ABC');
});
test('반복 문구, 숨김 줄, 비공개 안내가 있어도 실제 행에만 서식이 남는다',()=>{
  const bio=node('DIV',node('BR'),txt('비공개\n차분함\n'),node('STRONG',txt('차분함')),
    node('BR'),{...node('DIV',txt('숨김')),hidden:true},node('LI',txt('차분함')),txt('차분함'));
  assert.deepEqual(plain(p.formattedLines(bio)),{
    text:'차분함\n차분함\n차분함\n차분함',headings:[1],list:[2],
  });
});
test('프로필 저장이 실패하면 재시도하고 성공한 서명은 반복 전송하지 않는다',async()=>{
  let count=0;
  const channel=p.delivery(async()=>++count===2);
  channel.submit('abc',{});
  channel.submit('abc',{});
  await new Promise(resolve=>setTimeout(resolve,310));
  channel.submit('abc',{});
  assert.equal(count,2);
});
test('이전 방의 늦은 응답이 새 방의 확인을 덮지 않는다',async()=>{
  let resolve, count=0;
  const channel=p.delivery(k=>{ count++;return k==='old'?new Promise(r=>resolve=r):true; });
  channel.submit('old','old');
  channel.submit('new','new');
  await new Promise(r=>setImmediate(r));
  resolve(true);
  await new Promise(r=>setImmediate(r));
  channel.submit('new','new');
  assert.equal(count,2);
});

test('붙여 쓴 글머리의 이름 대신 성격을 발췌하고 복합 제목을 유지한다', () => {
  const text = [
    '-이름: 가람(佳藍)', '-성별: 여성', '-별호: 별빛',
    '-소속 및 신분: 관측반 반장', '-성격: 낮에는 엄격하지만 사석에서는 장난기가 많다.',
    '-외모: 흑발', '■활동상세\n-별자리 관측(초급)\n매일 기록한다.',
  ].join('\n\n');
  const card = {name:'가람', source:'공개 소개', text};
  assert.equal(w.quickView(card).label, '성격');
  assert.equal(w.quickView(card).excerpt, '낮에는 엄격하지만 사석에서는 장난기가 많다.');
  assert.equal(w.sections(text)[3].label, '소속 및 신분');
  assert.ok(w.sections(text).some(p => p.body.includes('-별자리 관측(초급)')));
  assert.equal(w.readerSections(card).length, 0);
});

test('붙인 글머리 뒤 전각 콜론은 읽고 음수와 일반 목록은 보존한다', () => {
  for (const prefix of ['-', '–', '—', '•', '·', '‣', '- ']) {
    const text = prefix+'이름：가람\n'+prefix+'성격：차분함';
    assert.equal(w.quickView({text,source:'공개 소개'}).excerpt, '차분함');
  }
  const raw = '-10도\n-산책(오후)\n-가벼운 인사\nA-B';
  assert.deepEqual(plain(w.sections(raw)), [{label:'',body:raw}]);
});

test('장식과 괄호를 조합해도 명시된 성격을 우선한다', () => {
  for (const prefix of ['', '- ', '★ ', '🔹', '### ', '> ']) {
    for (const key of ['[성격]', '【성 격】', '**성격**', '성격', '성 격']) {
      const text = ['-이름: 온유', prefix+key+' ： 활발함', '취미: 영화'].join('\n');
      const card = {text, source:'공개 소개'};
      assert.equal(w.quickView(card).label, '성격', text);
      assert.equal(w.quickView(card).excerpt, '활발함', text);
      assert.equal(card.text, text);
    }
  }
});
test('모호한 항목이 섞여도 앞의 이름이나 미상 대신 설명 문장을 쓴다', () => {
  for (const header of ['이름: 유진\n별호: 달빛\n19살(고3)', '성격: 미상\n별명: 별이\n', '이름: 별이\n키: 170cm']) {
    const text = header + '\n토요일마다 동네 도서관을 지킨다.';
    assert.equal(w.quickView({text, source:'공개 소개'}).excerpt, '토요일마다 동네 도서관을 지킨다.');
  }
});
test('충돌하는 동일 항목은 단정하지 않고 다음 항목을 사용한다', () => {
  const card = {source:'공개 소개', text:'성격: 쾌활함\n성격: 냉정함\n직업: 작가'};
  assert.equal(w.quickView(card).excerpt, '작가');
  assert.deepEqual(plain(w.readerSections(card)), []);
  assert.equal(w.quickView({...card, text:'성격: 신중함\n성격: 신중함'}).excerpt, '신중함');
});
test('낯선 제목은 문맥을 유지하고 이름이나 성별만 있는 소개는 생략한다', () => {
  const card = {name:'루아',source:'공개 소개',text:'이름: 루아\n성별: 여성'};
  assert.equal(w.quickView(card).excerpt, '소개 전체 보기');
  const text = card.text+'\n관측 기록: 혼자 별을 본다.';
  assert.equal(w.quickView({...card,text}).excerpt,'관측 기록: 혼자 별을 본다.');
  assert.equal(w.sections(text).at(-1).label,'관측 기록');
});
test('장식이 있는 자유 문장과 다른 사람의 성격은 본인의 성격으로 만들지 않는다', () => {
  for (const text of ['★ 성격은 밝다.', '친구의 성격: 외향적이다.', '성격 좋은 사람을 좋아한다.', '기억 속 성격: 차분함']) {
    const card = {name:'루아',source:'공개 소개',text};
    assert.equal(w.quickView(card).label,'원문',text);
    assert.equal(w.quickView(card).excerpt,text);
  }
});

test('한 줄의 앞쪽 메타데이터를 낯선 항목이나 성격에 포함하지 않는다', () => {
  const preview = text => w.quickView({name:'소라',source:'공개 소개',text});
  assert.equal(preview('이름: 소라 · 성별: 여성 · 별호: 달빛').excerpt, '별호: 달빛');
  assert.equal(preview('19세 남자 성격: 친절함').excerpt, '친절함');
});
test('미상으로 끝난 항목 다음의 문장은 성격으로 단정하지 않는다', () => {
  const text = '성격: 미상\n매일 아침 강가를 걷는다.';
  const card = {source:'공개 소개',text};
  assert.equal(w.quickView(card).label,'원문');
  assert.equal(w.quickView(card).excerpt,'매일 아침 강가를 걷는다.');
  assert.deepEqual(plain(w.readerSections(card)),[]);
});

test('같은 제목의 충돌은 괄호와 기호, 공백 유무에 상관없이 건너뛴다',()=>{
  for (const label of ['[특이사항]', '■특이 사항', '특이 사항', '【특이사항】']) {
    const text = '특이사항: 새벽에 활동함\n'+label+': 밤에 활동함\n말투: 존댓말';
    assert.equal(w.quickView({text,source:'공개 소개'}).excerpt,'존댓말',text);
    assert.equal(w.readerSections({text}).length,0);
  }
});
test('낯선 복합 제목의 한 줄은 구분자와 관계없이 원문으로 유지한다', () => {
  for (const sep of [' ', ' · ', ' • ', ' | ', '·']) {
    for (const head of ['동생 정보: 17살', '관측 기록: 오후 12:30에 별과 달 · 행성을 본다.', '동생의 성격: 조용함']) {
      const text = head + sep + '성격: 친절함';
      const preview = w.quickView({text, source:'공개 소개'});
      assert.equal(preview.label, '원문', text);
      assert.equal(preview.excerpt, text);
      assert.equal(w.sections(text).length, 1);
    }
  }
});
test('일반 항목과 다음 줄에 명시된 성격은 기존대로 발췌한다', () => {
  for (const text of [
    '이름: 한유진 나이: 21살 성격: 활발함 직업: 대학생',
    '동생 정보: 17살 · 성격: 내성적\n성격: 활발함',
    '기본 정보: 21살 · 성격: 활발함',
  ]) {
    assert.equal(w.quickView({text, source:'공개 소개'}).excerpt, '활발함', text);
  }
});
test('낯선 대상의 나이 다음 문장은 제목을 잃지 않고 본인 기본 정보는 발췌한다',()=>{
  const preview = label=>w.quickView({source:'공개 소개',text:label+': 17살\n낯을 많이 가리고 말수가 적다.'});
  assert.equal(preview('동생 정보').excerpt,'동생 정보: 17살 · 낯을 많이 가리고 말수가 적다.');
  assert.equal(preview('기본 정보').excerpt,'낯을 많이 가리고 말수가 적다.');
});
