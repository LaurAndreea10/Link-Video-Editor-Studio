(() => {
  const player = document.getElementById('videoPreview');
  const status = document.getElementById('videoNavigationStatus');
  let activeClip;
  let activeSource;
  let shortEnd = null;

  const label = (ro, en) => state.lang === 'ro' ? ro : en;

  function parseRange(value) {
    return String(value ?? '').split(/\s*[-–—]\s*/).map((part) => {
      const match = part.trim().match(/^(\d+):([0-5]\d(?:\.\d+)?)$/);
      return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
    });
  }

  function addAction(card, title, start, end = null) {
    if (!card || !Number.isFinite(start) || start < 0 ||
        (end !== null && (!Number.isFinite(end) || end <= start))) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary';
    button.textContent = title;
    button.addEventListener('click', async () => {
      if (player.error) {
        status.textContent = label('Videoul nu poate fi redat. Verifică sursa.', 'The video cannot play. Check the source.');
        return;
      }
      if (player.readyState < 1) {
        status.textContent = label('Așteaptă încărcarea videoului și încearcă din nou.', 'Wait for the video to load and try again.');
        return;
      }
      if (start >= player.duration) {
        status.textContent = label('Momentul ales depășește durata videoului.', 'This timestamp is beyond the video duration.');
        return;
      }
      shortEnd = end === null ? null : Math.min(end, player.duration);
      player.pause();
      player.currentTime = start;
      status.textContent = label('Playerul a fost poziționat la momentul ales.', 'The player is at the selected timestamp.');
      if (shortEnd !== null) {
        try {
          await player.play();
        } catch {
          status.textContent = label('Apasă Play în player pentru a reda intervalul.', 'Press Play in the player to preview the range.');
        }
      }
    });
    card.append(button);
  }

  player.addEventListener('timeupdate', () => {
    if (shortEnd === null || player.currentTime < shortEnd) return;
    const end = shortEnd;
    shortEnd = null;
    player.pause();
    player.currentTime = end;
  });

  player.addEventListener('error', () => {
    if (!player.classList.contains('hidden')) {
      status.textContent = label('Videoul nu poate fi redat. Verifică sursa.', 'The video cannot play. Check the source.');
    }
  });

  const previousRender = renderSelectedClip;
  renderSelectedClip = function () {
    previousRender();
    const clip = getSelectedClip();
    const source = player.getAttribute('src');
    document.documentElement.lang = state.lang;
    if (clip !== activeClip || source !== activeSource) shortEnd = null;
    activeClip = clip;
    activeSource = source;
    status.textContent = '';
    if (!source || player.classList.contains('hidden')) return;

    const shots = document.querySelectorAll('#timeline .shot');
    const shorts = document.querySelectorAll('#shorts .short-card');
    const frames = document.querySelectorAll('#keyframes .frame-card');
    const jump = label('Mergi la moment', 'Jump to timestamp');
    clip.shots?.forEach((shot, index) => addAction(shots[index], jump, parseRange(shot.time)[0]));
    clip.shorts?.forEach((short, index) => {
      const [start, end] = parseRange(short.range);
      addAction(shorts[index], label('Redă intervalul', 'Play range'), start, end);
    });
    clip.keyframes?.forEach((frame, index) => {
      const timestamp = frame.timestamp == null ? parseRange(frame.label)[0] : Number(frame.timestamp);
      addAction(frames[index], jump, timestamp);
    });
  };
  renderSelectedClip();
})();
