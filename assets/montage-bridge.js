document.getElementById('sendMontagePlan').addEventListener('click', () => {
  const clip = getSelectedClip();
  if (!clip) {
    toast(t('noClip'), 'err');
    return;
  }
  const plan = {
    title: clip.shortTitle || clip.title || 'Montage',
    url: clip.sourceMode === 'page' ? clip.url : null,
    steps: (clip.shots || []).map(({ time, action, purpose }) => ({ time, action, purpose }))
  };
  try {
    sessionStorage.setItem('lves.montage.plan', JSON.stringify(plan));
    window.location.href = './montage.html?plan=1';
  } catch {
    toast(state.lang === 'ro' ? 'Planul nu a putut fi transferat.' : 'The plan could not be transferred.', 'err');
  }
});
