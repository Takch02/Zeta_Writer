(async () => {
  const values = await chrome.storage.local.get({
    enabled: true,
    tab: true,
    spacing: true,
    shortcuts: true,
    advance: true,
    hover: true,
    profiles: true,
    playerSync: true,
  });
  for (const [name, value] of Object.entries(values)) {
    const input = document.getElementById(name);
    input.checked = value;
    input.onchange = async () => {
      const checked = input.checked;
      input.disabled = true;
      try {
        if (name === 'profiles' || name === 'playerSync') {
          const ok = await chrome.runtime.sendMessage({ type: 'setSync', name, value: checked });
          if (ok !== true) throw new Error();
        } else await chrome.storage.local.set({ [name]: checked });
      } catch {
        input.checked = (await chrome.storage.local.get({[name]: !checked}))[name];
        document.querySelector('[role=status]').textContent = '설정 변경을 완료하지 못했어요. 다시 시도해 주세요.';
      } finally {
        input.disabled = false;
      }
    };
  }
  const clear = document.querySelector('#clear');
  clear.onclick = async () => {
    if (clear.dataset.confirm !== 'yes') {
      clear.textContent = '모든 방의 기록을 지울까요? 한 번 더 누르세요';
      clear.dataset.confirm = 'yes';
      return;
    }
    clear.disabled = true;
    const ok = await chrome.runtime.sendMessage({ type: 'clearRecords' }).catch(() => false);
    if (ok !== true) {
      clear.disabled = false;
      clear.textContent = '삭제 실패 · 다시 시도';
      return;
    }
    clear.textContent = '삭제 완료';
    document.querySelector('[role=status]').textContent = '대화 중인 인물은 화면에서 다시 인식해요.';
  };
})();
