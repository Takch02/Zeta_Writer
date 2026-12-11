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
      if (name === 'playerSync' && !input.checked) {
        await chrome.storage.local.set({ playerSync: false });
        const keys = Object.keys(await chrome.storage.session.get(null));
        await chrome.storage.session.remove(keys.filter((k) => k.startsWith('player:')));
        return;
      }
      if (name === 'profiles' && !input.checked) {
        const keys = Object.keys(await chrome.storage.session.get(null));
        await chrome.storage.session.remove(keys.filter((k) => k.startsWith('profile:')));
      }
      await chrome.storage.local.set({ [name]: input.checked });
    };
  }
  const clear = document.querySelector('#clear');
  clear.onclick = async () => {
    if (clear.dataset.confirm !== 'yes') {
      clear.textContent = '모든 방의 기록을 지울까요? 한 번 더 누르세요';
      clear.dataset.confirm = 'yes';
      return;
    }
    await chrome.storage.session.clear();
    await chrome.storage.local.set({ rosterReset: Date.now() });
    const data = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(
      Object.keys(data).filter((k) => k.startsWith('notes:') || k === 'phrases'),
    );
    clear.disabled = true;
    clear.textContent = '삭제 완료';
    document.querySelector('[role=status]').textContent = '대화 중인 인물은 화면에서 다시 인식해요.';
  };
})();
