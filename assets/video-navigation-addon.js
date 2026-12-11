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

  function formatTimestamp(seconds) {
    const ms = Math.round(seconds * 1000);
    const minutes = String(Math.floor(ms / 60000)).padStart(2, '0');
    const remainder = ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
    return `${minutes}:${remainder}`;
  }

  function addTrimEditor(card, short, start, end) {
    if (!card || !Number.isFinite(start) || !Number.isFinite(end)) return;
    const editor = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = label('Editează intervalul și formatul', 'Edit range and format');
    editor.append(summary);

    function addTimeField(title, value) {
      const field = document.createElement('label');
      field.className = 'field';
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.step = '0.001';
      input.value = value;
      field.append(title, input);
      editor.append(field);
      return input;
    }

    function addButton(title, handler) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-secondary';
      button.textContent = title;
      button.addEventListener('click', handler);
      editor.append(button);
      return button;
    }

    const startInput = addTimeField(label('Început (secunde)', 'Start (seconds)'), start);
    const endInput = addTimeField(label('Final (secunde)', 'End (seconds)'), end);
    const result = document.createElement('p');
    result.setAttribute('role', 'status');
    function mark(input) {
      if (player.readyState < 1) {
        result.textContent = label('Așteaptă încărcarea videoului.', 'Wait for the video to load.');
        return;
      }
      input.value = player.currentTime.toFixed(3);
      input.focus();
    }
    addButton(label('Setează începutul', 'Set start'), () => mark(startInput));
    addButton(label('Setează finalul', 'Set end'), () => mark(endInput));

    const formatField = document.createElement('label');
    formatField.className = 'field';
    const format = document.createElement('select');
    for (const ratio of ['9:16', '1:1', '16:9']) {
      format.add(new Option(ratio, ratio));
    }
    format.addEventListener('change', (event) => event.stopPropagation());
    format.value = ['9:16', '1:1', '16:9'].includes(short.format) ? short.format : '9:16';
    formatField.append(label('Format video', 'Video format'), format);
    editor.append(formatField);

    addButton(label('Salvează intervalul', 'Save range'), () => {
      const start = startInput.valueAsNumber;
      const end = endInput.valueAsNumber;
      if (!startInput.validity.valid || !endInput.validity.valid || !Number.isFinite(start) ||
          !Number.isFinite(end) || end <= start ||
          (Number.isFinite(player.duration) && end > player.duration + 0.0005)) {
        result.textContent = label('Alege un interval valid în durata videoului.', 'Choose a valid range within the video duration.');
        return;
      }
      short.range = `${formatTimestamp(start)} – ${formatTimestamp(end)}`;
      short.format = format.value;
      renderSelectedClip();
      const updatedCard = document.querySelectorAll('#shorts .short-card')[activeClip.shorts.indexOf(short)];
      updatedCard?.querySelector('summary')?.focus();
      status.textContent = label('Intervalul a fost salvat.', 'Range saved.');
    });
    editor.append(result);
    card.append(editor);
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
      addTrimEditor(shorts[index], short, start, end);
    });
    clip.keyframes?.forEach((frame, index) => {
      const timestamp = frame.timestamp == null ? parseRange(frame.label)[0] : Number(frame.timestamp);
      addAction(frames[index], jump, timestamp);
    });
  };
  renderSelectedClip();
})();
