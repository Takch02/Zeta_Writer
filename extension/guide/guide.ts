import { splitDialogue } from '../core/writing';
import { applyEdit } from '../content/editor';
import { mount } from '../ui/view';

const input = document.querySelector<HTMLTextAreaElement>('.area textarea')!;
const log = document.querySelector('.log')!;
const initial = input.value;
const cards = [
  {
    name: '윤슬',
    text: [
      '역할: 천문부의 관측 장소를 고르는 부원.',
      '성격: 장난이 많지만 친구가 한 말은 오래 기억한다. 특히 약속을 대수롭지 않게 넘기는 걸 싫어한다.',
      '관계: 서하의 소꿉친구. 어릴 때부터 한 동네에서 자랐다. 여름마다 둘이 옥상에서 별똥별을 기다렸지만 아직 한 번도 같이 보지 못했다.',
      '말투: 쑥스러우면 장난부터 친다. 진지한 이야기를 할 때만 상대의 이름을 또박또박 부른다.',
      '특징: 주머니에 접은 종이별을 넣고 다닌다. 별 안쪽에는 그날 꼭 하고 싶었지만 끝내 못 한 말이 적혀 있다.',
      '취미: 달이 뜨는 시각과 그날의 하늘 색을 작은 수첩에 그려 넣는다.',
      '기타: 올해는 별똥별을 못 봐도 먼저 소원을 말하기로 마음먹었다.',
    ].join('\n'),
  },
  {
    name: '이로운',
    text: [
      '19살(고3)',
      '천문부 부장. 주말에는 천문대에서 봉사한다.',
      '',
      '### 관측 장비',
      '> **1, 쌍안경**',
      '> **2, 별자리판**',
      '',
      '**성격**',
      '준비성이 철저하고 후배들을 잘 챙긴다.',
      '',
      '**말투**',
      '목소리는 차분하고 설명은 간결하다.',
      '',
      '**싫어함**',
      '예고 없이 바뀌는 관측 일정',
    ].join('\n'),
  },
  {
    name: '강여름',
    text: [
      '◈ 성별/나이: 여성, 19세',
      '◈ 직업: 사진작가',
      '◈ 나와의 관계: 옆 반 친구.',
      '◈ 취미: 필름 카메라로 밤하늘을 찍는 걸 좋아한다.',
      '◈ 부원들을 대하는 태도: 단체 사진을 찍을 때 모두의 표정을 살핀다.',
      '◈ 서하를 대하는 태도: 현상한 사진을 제일 먼저 보여 준다.',
    ].join('\n'),
  },
  {
    name: '한결',
    text: '■나이 17세  ■역할 천문부 신입 부원  ■성격 -낯을 가림 -별자리 얘기를 시작하면 멈추지 않음 -친구의 고민을 잘 들어 줌  ■특징 천체 사진을 모은다.',
  },
  {
    name: '문해솔',
    text: '20살(대1)\n첫 관측회를 열었던 졸업생이다. 이로운에게 천문부를 물려줬다.\n\n후배들에게 남긴 말\n별을 못 봐도 괜찮아. 그날 누가 옆에 있었는지는 기억날 거야.',
    headings: [3],
    layout: { bold: [3], list: [] },
  },
];
const sendButton = document.querySelector<HTMLButtonElement>('#send')!;
const nextScene = [
  '밤하늘에 가느다란 빛이 한 줄 그어진다. 윤슬이 황급히 눈을 감는다.',
  '옥상 문이 열리고, 뒤늦게 도착한 이로운이 망원경을 내려놓는다.',
  '세 사람의 발밑으로 긴 그림자가 겹친다. 멀리서 마지막 종이 울린다.',
];
let sceneIndex = 0;
function syncButton() {
  sendButton.textContent = input.value ? '↑' : '▶';
  sendButton.disabled = !input.value && sceneIndex >= nextScene.length;
  sendButton.title = sendButton.disabled
    ? '예시가 끝났어요. 처음부터 다시 체험해 보세요.'
    : input.value
      ? '체험방에만 표시'
      : '체험방에서 진행';
}
let writer: ReturnType<typeof mount>;
function reset() {
  writer?.destroy();
  input.value = initial;
  sceneIndex = 0;
  syncButton();
  log.querySelectorAll('.out, .arrival, .continuation').forEach((n) => n.remove());
  writer = mount(input, {
    tab: true,
    shortcuts: true,
    hover: true,
    player: {
      name: '서하',
      text: '천문부에서 관측 일지를 쓰고 있다. 무뚝뚝한 편이지만 윤슬과 장난치는 걸 좋아한다.',
    },
    cards,
  });
  document.querySelectorAll<HTMLButtonElement>('[data-try]').forEach((b) => {
    b.classList.remove('done');
    b.lastChild!.textContent = '↗';
  });
  document.querySelector('#step')!.textContent = '0 / 3';
  input.setSelectionRange(initial.length, initial.length);
  log.scrollTop = 0;
}
reset();
document.querySelector<HTMLButtonElement>('#reset')!.onclick = reset;
const done = (type: string) => {
  const button = document.querySelector('[data-try="' + type + '"]')!;
  button.classList.add('done');
  button.lastChild!.textContent = '✓';
  document.querySelector('#step')!.textContent = document.querySelectorAll('.done').length + ' / 3';
};
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-try]'))
  b.onclick = () => {
    const task = b.dataset.try!;
    input.focus({ preventScroll: true });
    if (innerWidth <= 830) document.querySelector('.stage')!.scrollIntoView({ block: 'center' });
    if (task === 'action') {
      const at = input.value.length;
      writer.close();
      const example =
        (at && !/\s$/.test(input.value) ? ' ' : '') +
        '*소원을 말하려다 피식 웃으며 윤슬에게 망원경을 건넨다.*';
      const error = applyEdit(input, {
        from: at,
        to: at,
        text: example,
        start: at + example.length - 1,
      });
      if (error) return writer.notify(error);
      writer.redraw();
    } else if (task === 'arrival') {
      writer.close();
      if (!log.querySelector('.arrival')) {
        const row = log.querySelector('.message')!.cloneNode(true) as HTMLElement;
        row.classList.add('arrival');
        const avatar = row.querySelector('img')!;
        avatar.alt = '';
        avatar.style.filter = 'hue-rotate(220deg)';
        const speaker = row.querySelector('b')!;
        speaker.setAttribute('data-role', 'speaker-name');
        speaker.textContent = '차은호';
        row.querySelector('p')!.textContent = '나 사진부 은호야. 여기서 별 사진 찍어도 돼?';
        log.append(row);
      }
      log.scrollTop = log.scrollHeight;
    } else {
      writer.close();
      writer.lookup('한결');
    }
    done(task);
  };
input.addEventListener('input', () => {
  syncButton();
  if (input.value.includes('*')) done('action');
});
function send() {
  if (!input.value.trim()) return;
  const message = document.createElement('div');
  message.className = 'out';
  for (const p of splitDialogue(input.value)) {
    const node = document.createElement(p.action ? 'i' : 'span');
    node.textContent = p.text;
    message.append(node);
  }
  log.append(message);
  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
  log.scrollTop = log.scrollHeight;
}
function playScene() {
  if (input.value) return send();
  if (sceneIndex < nextScene.length) {
    const row = document.createElement('p');
    row.className = 'narration continuation';
    row.textContent = nextScene[sceneIndex++];
    log.append(row);
    log.scrollTop = log.scrollHeight;
    syncButton();
  }
  input.focus({ preventScroll: true });
}
sendButton.onclick = playScene;
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.defaultPrevented && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    if (!e.repeat) playScene();
  }
});
