import { id, round, clamp, languages, makeProject, makeSegment, timeline, timestamp,
  parseCaptions, captionSrt, cappedSegments, validateProject } from './montage-model.js';
import { createPreview } from './montage-preview.js';
import { makeZip } from './montage-zip.js';

const $ = (name) => document.getElementById(name);
const storeKey = 'lves.montage.v1';
const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
let lang = read('lves.montage.language') === 'en' ? 'en' : 'ro';
const t = (ro, en) => lang === 'ro' ? ro : en;
const messages = {
  skip: ['Sari la editor', 'Skip to editor'], back: ['Înapoi la Studio', 'Back to Studio'], title: ['Montaj video', 'Video montage'],
  language: ['Limbă', 'Language'], preview: ['Previzualizare', 'Preview'], play: ['Redă', 'Play'],
  position: ['Poziție în montaj', 'Timeline position'], projects: ['Proiecte', 'Projects'], name: ['Nume proiect', 'Project name'],
  new: ['Proiect nou', 'New project'], archive: ['Arhivează', 'Archive'], backup: ['Backup JSON', 'JSON backup'],
  importProject: ['Importă backup', 'Import backup'], version: ['Salvează versiune', 'Save version'], versions: ['Versiuni', 'Versions'],
  restore: ['Restaurează', 'Restore'], media: ['Surse media', 'Media sources'], addMedia: ['Adaugă sau reatașează fișiere', 'Add or relink files'],
  capture: ['Capturează ecranul', 'Record screen'], stopCapture: ['Oprește captura', 'Stop recording'],
  timeline: ['Cronologie', 'Timeline'], duplicate: ['Duplică varianta', 'Duplicate variant'], split: ['Taie la cursor', 'Split at playhead'],
  zoom: ['Zoom', 'Zoom'], captions: ['Subtitrări', 'Captions'], captionLanguage: ['Limbă subtitrări', 'Caption language'],
  addCaption: ['Adaugă replică la cursor', 'Add cue at playhead'], importCaptions: ['Importă SRT / VTT', 'Import SRT / VTT'],
  downloadCaptions: ['Descarcă SRT', 'Download SRT'], review: ['Note și verificări', 'Notes and review'],
  addNote: ['Adaugă notă la cursor', 'Add note at playhead'], finish: ['Finisare și export', 'Finishing and export'],
  cover: ['Copertă PNG', 'PNG cover'], export: ['Exportă varianta', 'Export variant'], exportAll: ['Exportă toate variantele', 'Export all variants'],
  cancel: ['Anulează exportul', 'Cancel export'],
  transcribe: ['Transcrie audio', 'Transcribe audio'], translateTo: ['Traducere în', 'Translate into'],
  translate: ['Tradu subtitrările', 'Translate captions'],
  findProject: ['Caută proiect', 'Find project'], captureSize: ['Rezoluție țintă', 'Capture target'],
  mediaLink: ['Link media direct', 'Direct media link'], loadMediaLink: ['Importă linkul', 'Import link'],
  join: ['Unește secvențe adiacente', 'Join adjacent segments'],
  reviewExport: ['Descarcă notele de review', 'Download review notes'], saveBrand: ['Salvează stilul de brand', 'Save brand style'],
  applyBrand: ['Aplică stilul de brand', 'Apply brand style']
};

function storedProjects() {
  try {
    const parsed = JSON.parse(read(storeKey) || '[]');
    return Array.isArray(parsed) ? parsed.filter(validateProject) : [];
  } catch { return []; }
}

let projects = storedProjects();
if (!projects.length) projects = [makeProject(t('Montaj nou', 'New montage'))];
let project = projects.find(({ id }) => id === read('lves.montage.active')) || projects[0];
let variant = project.variants[0], position = 0, running = false, exporting = false, cancelled = false;
let capture = null;
let speech = null;
const media = new Map();
if (new URLSearchParams(location.search).has('plan')) {
  try {
    const incoming = JSON.parse(sessionStorage.getItem('lves.montage.plan') || 'null');
    if (incoming && typeof incoming.title === 'string' && Array.isArray(incoming.steps)) {
      project = makeProject(incoming.title.slice(0, 100));
      project.plan = incoming;
      variant = project.variants[0];
      projects.push(project);
      sessionStorage.removeItem('lves.montage.plan');
    }
  } catch { /* Opening an older Studio project must still show the editor. */ }
}
const preview = createPreview($('canvas'), () => variant, media);
const announce = (text) => { $('status').textContent = text; };
const duration = () => timeline(variant.segments).at(-1)?.end || 0;
const slug = (name) => name.normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 75) || 'montage';

function save() {
  try {
    localStorage.setItem(storeKey, JSON.stringify(projects));
    localStorage.setItem('lves.montage.active', project.id);
  } catch {
    announce(t('Spațiu local insuficient. Descarcă un backup JSON.', 'Local storage is full. Download a JSON backup.'));
  }
}

function download(name, data, type) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function button(text, fn) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = text;
  node.addEventListener('click', fn);
  return node;
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function selectOptions(element, options, value) {
  element.replaceChildren(...options.map(([key, text]) => new Option(text, key)));
  element.value = value;
}

function field(title, value, callback, options) {
  const fieldLabel = el('label', title);
  const input = el(Array.isArray(options) ? 'select' : 'input');
  input.setAttribute('aria-label', title);
  if (Array.isArray(options)) selectOptions(input, options, value);
  else {
    Object.assign(input, options);
    if (input.type === 'checkbox') input.checked = value;
    else input.value = value;
  }
  input.addEventListener('change', () => {
    if (!input.reportValidity()) return;
    const next = input.type === 'checkbox' ? input.checked : input.type === 'number' ? input.valueAsNumber : input.value;
    if (Number.isNaN(next) || callback(next) === false) input.value = value;
  });
  fieldLabel.append(input);
  return fieldLabel;
}

function setTime(time, total = duration()) {
  position = clamp(time, 0, total);
  $('seek').max = total;
  $('seek').value = position;
  $('timecode').value = `${timestamp(position, '.')} / ${timestamp(total, '.')}`;
}

function go(time) {
  if (exporting) return;
  preview.stop();
  setTime(time);
  preview.show(position);
}

function errorMessage(error) {
  const labels = {
    empty: t('Adaugă cel puțin o secvență.', 'Add at least one segment.'),
    missing: t('Reatașează toate sursele folosite în montaj.', 'Relink all sources used in the montage.'),
    unsupported: t('Browserul nu oferă export video. Folosește un browser cu MediaRecorder.', 'This browser cannot export video. Use a browser with MediaRecorder.')
  };
  return labels[error.message] || error.message;
}

function change() {
  if (running) preview.stop();
  save();
  setTime(position);
  preview.show(position);
}

function row(...children) {
  const div = el('div', '', 'row');
  div.append(...children);
  return div;
}

function renderLibrary() {
  const query = $('project-search').value.trim().toLocaleLowerCase(lang);
  const matches = projects.filter((item) => item === project || item.name.toLocaleLowerCase(lang).includes(query));
  selectOptions($('projects'), matches.map((p) => [p.id, p.name + (p.archived ? t(' (arhivat)', ' (archived)') : '')]), project.id);
  $('project-name').value = project.name;
  $('archive').textContent = project.archived ? t('Scoate din arhivă', 'Unarchive') : t('Arhivează', 'Archive');
  selectOptions($('versions'), (project.versions || []).map((version) =>
    [version.id, new Date(version.date).toLocaleString(lang)]), project.versions?.[0]?.id || '');
  $('restore').disabled = !$('versions').value;
}

function renderMedia() {
  $('media-list').replaceChildren(...project.assets.map((asset) => {
    const connected = media.has(asset.id);
    const item = el('li', asset.name + (connected ? '' : t(' · reatașează fișierul', ' · relink file')));
    if (asset.kind !== 'audio') {
      const add = button(t('Adaugă pe cronologie', 'Add to timeline'), () => {
        if (variant.segments.length >= 200) { announce(t('Limita este 200 de secvențe.', 'The limit is 200 segments.')); return; }
        variant.segments.push(makeSegment(asset));
        change();
        renderTimeline();
        go(timeline(variant.segments).at(-1).start);
      });
      add.disabled = !connected;
      item.append(row(add));
    }
    const replace = el('label', t('Înlocuiește sursa', 'Replace source'), 'file');
    const input = el('input');
    input.type = 'file';
    input.accept = asset.kind + '/*';
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      const owner = project;
      let source;
      try {
        source = await makeMedia(file, asset.kind);
        const usedEnd = Math.max(0, ...owner.variants.flatMap((item) => item.segments.filter(
          (segment) => segment.asset === asset.id).map((segment) => segment.end)));
        if (source.duration < usedEnd) throw new Error(t('Sursa nouă este prea scurtă pentru montaj.', 'The replacement is shorter than the edited ranges.'));
        const replacement = { ...asset, id: id(), name: file.name, size: file.size, duration: source.duration };
        owner.assets.splice(owner.assets.indexOf(asset), 1, replacement);
        media.set(replacement.id, source);
        for (const item of owner.variants) {
          for (const segment of item.segments) if (segment.asset === asset.id) segment.asset = replacement.id;
          for (const key of ['music', 'voice', 'logo']) if (item[key] === asset.id) item[key] = replacement.id;
        }
        render();
      } catch (error) {
        if (source) URL.revokeObjectURL(source.url);
        announce(errorMessage(error));
      }
    });
    replace.append(input);
    item.append(replace);
    return item;
  }));
  const plan = project.plan;
  const panel = $('capture-plan');
  panel.replaceChildren();
  if (!plan || !Array.isArray(plan.steps)) return;
  panel.append(el('h3', t('Scenariu de captură', 'Capture script')));
  try {
    const url = new URL(plan.url);
    if (['https:', 'http:'].includes(url.protocol)) {
      const launch = el('a', t('Deschide pagina sursă', 'Open source page'));
      launch.href = url.href;
      launch.target = '_blank';
      launch.rel = 'noopener noreferrer';
      panel.append(launch);
      const siteFrame = el('iframe');
      siteFrame.title = t('Previzualizarea paginii sursă', 'Source page preview');
      siteFrame.setAttribute('sandbox', 'allow-scripts');
      siteFrame.referrerPolicy = 'no-referrer';
      siteFrame.className = 'source-frame';
      const openPreview = (width) => {
        siteFrame.style.width = width;
        if (!siteFrame.src) siteFrame.src = url.href;
        if (!siteFrame.isConnected) panel.append(siteFrame);
      };
      panel.append(row(button(t('Vezi desktop', 'Desktop preview'), () => openPreview('100%')),
        button(t('Vezi mobil', 'Mobile preview'), () => openPreview('390px'))));
    }
  } catch { /* No external source page. */ }
  const steps = el('ol');
  for (const step of plan.steps.slice(0, 100)) {
    if (typeof step !== 'object' || !step) continue;
    steps.append(el('li', [step.time, step.action, step.purpose].filter((item) => typeof item === 'string').join(' · ')));
  }
  panel.append(steps);
}

async function makeMedia(file, kind) {
  const url = URL.createObjectURL(file);
  const element = el(kind === 'image' ? 'img' : kind);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(t('Fișierul nu s-a încărcat.', 'The file did not load.'))), 10000);
      element.addEventListener(kind === 'image' ? 'load' : 'loadedmetadata', () => { clearTimeout(timer); resolve(); }, { once: true });
      element.addEventListener('error', () => { clearTimeout(timer); reject(new Error(t('Fișier media incompatibil.', 'Unsupported media file.'))); }, { once: true });
      if (kind !== 'image') {
        element.preload = 'auto';
        element.playsInline = true;
      }
      element.src = url;
    });
    let total = kind === 'image' ? 5 : element.duration;
    if (!Number.isFinite(total) && kind === 'video') {
      total = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(t('Durata videoului este indisponibilă.', 'Video duration is unavailable.'))), 8000);
        element.addEventListener('seeked', () => {
          clearTimeout(timer);
          resolve(Number.isFinite(element.duration) ? element.duration : element.currentTime);
          element.currentTime = 0;
        }, { once: true });
        element.currentTime = 1e10;
      });
    }
    if (!Number.isFinite(total) || total < 0.001) throw new Error(t('Durata sursei este indisponibilă.', 'Source duration is unavailable.'));
    return { element, url, kind, duration: round(total) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function addFiles(files) {
  const target = project;
  for (const file of files) {
    const kind = file.type.split('/')[0] || (/\.(mp4|webm|mov)$/i.test(file.name) ? 'video' : /\.(wav|m4a|mp3|ogg)$/i.test(file.name) ? 'audio' : 'image');
    if (!['video', 'audio', 'image'].includes(kind)) continue;
    try {
      const source = await makeMedia(file, kind);
      const existing = target.assets.find((asset) => asset.name === file.name && asset.kind === kind && asset.size === file.size && asset.duration === source.duration);
      const asset = existing || { id: id(), name: file.name, size: file.size, duration: source.duration, kind };
      if (!existing && target.assets.length >= 200) {
        URL.revokeObjectURL(source.url);
        announce(t('Limita este 200 de surse.', 'The limit is 200 sources.'));
        break;
      }
      if (!existing) target.assets.push(asset);
      if (media.has(asset.id)) URL.revokeObjectURL(media.get(asset.id).url);
      media.set(asset.id, source);
    } catch (error) { announce(errorMessage(error)); }
  }
  save();
  renderMedia();
  renderSettings();
  renderTimeline();
  preview.show(position);
}

function moveItem(list, index, direction) {
  const to = index + direction;
  if (to < 0 || to >= list.length) return;
  [list[index], list[to]] = [list[to], list[index]];
  change();
  renderTimeline(list[to].id);
}

function renderTimeline(open) {
  selectOptions($('variant'), project.variants.map((item) => [item.id, item.name]), variant.id);
  const entries = timeline(variant.segments);
  const track = el('div', '', 'track');
  track.style.width = `${Number($('zoom').value) * 100}%`;
  const panels = [];
  entries.forEach(({ segment, start, end }, index) => {
    const asset = project.assets.find((item) => item.id === segment.asset);
    const name = `${index + 1}. ${asset?.name || '?'}`;
    const point = button('', () => { go(start); $(`seg-${segment.id}`).open = true; });
    point.append(el('span', name));
    point.style.flexGrow = end - start;
    const element = media.get(segment.asset)?.element;
    if (element instanceof HTMLImageElement) point.style.backgroundImage = `url("${element.src}")`;
    if (element instanceof HTMLVideoElement && element.readyState >= 2 && !element.seeking) {
      const thumb = el('canvas');
      thumb.width = 120;
      thumb.height = 68;
      thumb.getContext('2d').drawImage(element, 0, 0, thumb.width, thumb.height);
      point.style.backgroundImage = `url("${thumb.toDataURL('image/jpeg', 0.6)}")`;
    }
    track.append(point);
    const details = el('details');
    details.id = `seg-${segment.id}`;
    details.open = open === segment.id || (open == null && index === 0);
    details.append(el('summary', `${name} · ${round(end - start)} s`));
    const set = (key) => (value) => {
      if ((key === 'start' && value >= segment.end) || (key === 'end' && value <= segment.start)) {
        announce(t('Finalul trebuie să fie după început.', 'End must be after start.'));
        return false;
      }
      segment[key] = value;
      change();
      if (['start', 'end', 'speed', 'freeze'].includes(key)) renderTimeline(segment.id);
      return true;
    };
    const number = (min, max, step = 0.001) => ({ type: 'number', min, max, step, required: true });
    const fields = el('div', '', 'fields');
    fields.append(
      field(t('Început (s)', 'Start (s)'), segment.start, set('start'), number(0, asset.duration)),
      field(t('Final (s)', 'End (s)'), segment.end, set('end'), number(0, asset.duration)),
      field(t('Viteză', 'Speed'), segment.speed, set('speed'), number(0.25, 4, 0.25)),
      field(t('Stop-cadru (s)', 'Freeze (s)'), segment.freeze, set('freeze'), number(0, 10)),
      field(t('Tranziție prin negru (s)', 'Fade through black (s)'), segment.fade, set('fade'), number(0, 3)),
      field(t('Încadrare', 'Framing'), segment.fit, set('fit'), [['contain', t('Cadru complet', 'Fit')], ['cover', t('Decupare', 'Crop')], ['blur', t('Fundal blurat', 'Blurred background')]]),
      field(t('Poziție orizontală (%)', 'Horizontal position (%)'), segment.x, set('x'), number(0, 100, 1)),
      field(t('Poziție verticală (%)', 'Vertical position (%)'), segment.y, set('y'), number(0, 100, 1)),
      field(t('Volum (0–1)', 'Volume (0–1)'), segment.gain, set('gain'), number(0, 1, 0.05)),
      field(t('Etichetă pe cadru', 'On-screen label'), segment.label, set('label'), { type: 'text', maxLength: 140 }),
      field(t('Chenar de evidențiere', 'Highlight frame'), segment.focus, set('focus'), { type: 'checkbox' }),
      field(t('Maschează zona de jos', 'Mask lower area'), segment.mask, set('mask'), { type: 'checkbox' })
    );
    const mark = (key) => {
      if (position < start || position > end) {
        announce(t('Mută cursorul în secvența aleasă.', 'Move the playhead inside this segment.'));
        return;
      }
      const source = round(clamp(segment.start + (position - start) * segment.speed, segment.start, segment.end));
      set(key)(source);
    };
    details.append(fields, row(
      button(t('Început la cursor', 'Set start at playhead'), () => mark('start')),
      button(t('Final la cursor', 'Set end at playhead'), () => mark('end')),
      button(t('Mai devreme', 'Move earlier'), () => moveItem(variant.segments, index, -1)),
      button(t('Mai târziu', 'Move later'), () => moveItem(variant.segments, index, 1)),
      button(t('Duplică secvența', 'Duplicate segment'), () => {
        if (variant.segments.length >= 200) { announce(t('Limita este 200 de secvențe.', 'The limit is 200 segments.')); return; }
        const copy = { ...segment, id: id() };
        variant.segments.splice(index + 1, 0, copy);
        change(); renderTimeline(copy.id);
      }),
      button(t('Elimină secvența', 'Remove segment'), () => {
        variant.segments.splice(index, 1); change(); renderTimeline(); renderCaptions();
      })
    ));
    panels.push(details);
  });
  $('timeline').replaceChildren(track);
  $('segments').replaceChildren(...panels);
  const comparison = $('comparison');
  comparison.replaceChildren(el('summary', t('Compară variantele', 'Compare variants')));
  const table = el('table');
  const headings = el('tr');
  for (const title of [t('Variantă', 'Variant'), t('Durată', 'Duration'), t('Secvențe', 'Segments'), t('Raport', 'Aspect')]) {
    const cell = el('th', title);
    cell.scope = 'col';
    headings.append(cell);
  }
  const header = el('thead');
  header.append(headings);
  const body = el('tbody');
  for (const item of project.variants) {
    const line = el('tr');
    const total = timeline(item.segments).at(-1)?.end || 0;
    line.append(el('td', item.name), el('td', `${round(total)} s`),
      el('td', String(item.segments.length)), el('td', item.ratio));
    body.append(line);
  }
  table.append(header, body);
  comparison.append(table);
}

function renderCaptions() {
  $('caption-language').value = variant.captionLanguage;
  const cues = variant.captions.filter((cue) => cue.language === variant.captionLanguage).sort((a, b) => a.start - b.start);
  $('cues').replaceChildren(...cues.map((cue, index) => {
    const set = (key) => (value) => {
      if ((key === 'start' && value >= cue.end) || (key === 'end' && value <= cue.start)) {
        announce(t('Interval de subtitrare invalid.', 'Invalid caption range.'));
        return false;
      }
      cue[key] = value;
      change();
      if (cues.some((other) => other !== cue && cue.start < other.end && cue.end > other.start)) {
        announce(t('Două subtitrări se suprapun.', 'Two captions overlap.'));
      }
      return true;
    };
    const number = { type: 'number', min: 0, step: 0.001, required: true };
    return row(
      field(t('Început (s)', 'Start (s)'), cue.start, set('start'), number),
      field(t('Final (s)', 'End (s)'), cue.end, set('end'), number),
      field(t('Text', 'Text'), cue.text, set('text'), { type: 'text', maxLength: 2000 }),
      button(t('Vezi', 'View'), () => go(cue.start)),
      button(t('Împarte', 'Split'), () => {
        if (position <= cue.start || position >= cue.end) {
          announce(t('Mută cursorul în interiorul replicii.', 'Move the playhead inside the cue.'));
          return;
        }
        if (variant.captions.length >= 2000) { announce(t('Limita este 2.000 de subtitrări.', 'The limit is 2,000 cues.')); return; }
        const words = cue.text.split(/\s+/);
        const middle = Math.ceil(words.length / 2);
        variant.captions.push({ ...cue, id: id(), start: round(position), text: words.slice(middle).join(' ') || cue.text });
        cue.end = round(position);
        cue.text = words.slice(0, middle).join(' ');
        change(); renderCaptions();
      }),
      button(t('Unește cu următoarea', 'Merge with next'), () => {
        const next = cues[index + 1];
        if (!next) return;
        cue.end = Math.max(cue.end, next.end);
        cue.text = `${cue.text} ${next.text}`.trim().slice(0, 2000);
        variant.captions = variant.captions.filter((item) => item !== next);
        change(); renderCaptions();
      }),
      button(t('Șterge', 'Remove'), () => {
        variant.captions = variant.captions.filter((item) => item !== cue);
        change(); renderCaptions();
      })
    );
  }));
}

const checklist = [
  ['captions', 'Subtitrări verificate', 'Captions reviewed'],
  ['privacy', 'Datele vizibile au fost verificate', 'Visible data reviewed'],
  ['frame', 'Încadrare verificată', 'Framing reviewed'],
  ['audio', 'Sunet verificat', 'Audio reviewed']
];

function renderReview() {
  $('notes').replaceChildren(...[...variant.notes].sort((a, b) => a.time - b.time).map((note) => {
    const item = el('li');
    item.append(row(button(timestamp(note.time, '.'), () => go(note.time)), el('span', note.text),
      button(t('Șterge', 'Remove'), () => {
        variant.notes = variant.notes.filter((entry) => entry !== note);
        save(); renderReview();
      })));
    return item;
  }));
  $('checks').replaceChildren(...checklist.map(([key, ro, en]) =>
    field(t(ro, en), variant.checks.includes(key), (checked) => {
      variant.checks = variant.checks.filter((item) => item !== key);
      if (checked) variant.checks.push(key);
      save();
    }, { type: 'checkbox' })));
}

const platforms = [
  ['reels', 'Instagram Reels', '9:16'], ['tiktok', 'TikTok', '9:16'],
  ['shorts', 'YouTube Shorts', '9:16'], ['linkedin', 'LinkedIn', '1:1'], ['portfolio', 'Portfolio', '16:9']
];

function renderSettings() {
  const block = el('div', '', 'fields');
  const simple = (key) => (value) => { variant[key] = value; change(); };
  const assets = (kind) => [['', t('Fără', 'None')], ...project.assets.filter((asset) => asset.kind === kind).map((asset) => [asset.id, asset.name])];
  const text = { type: 'text', maxLength: 140 };
  const check = { type: 'checkbox' };
  const gain = { type: 'number', min: 0, max: 1, step: 0.05, required: true };
  block.append(
    field(t('Nume variantă', 'Variant name'), variant.name, (value) => {
      if (!value.trim()) return false;
      variant.name = value.trim(); save(); renderTimeline();
    }, { type: 'text', maxLength: 100 }),
    field(t('Platformă', 'Platform'), variant.platform, (value) => {
      variant.platform = value;
      variant.ratio = platforms.find(([key]) => key === value)[2];
      variant.resolution = value === 'linkedin' ? 720 : 1080;
      change(); renderSettings();
    }, platforms.map(([key, name]) => [key, name])),
    field(t('Raport', 'Aspect ratio'), variant.ratio, simple('ratio'), ['9:16', '1:1', '16:9'].map((value) => [value, value])),
    field(t('Rezoluție, latura scurtă', 'Resolution, short side'), variant.resolution, (value) => simple('resolution')(Number(value)), [540, 720, 1080].map((value) => [value, `${value} px`])),
    field(t('Titlu de început', 'Opening title'), variant.title, simple('title'), text),
    field(t('Îndemn final', 'Closing CTA'), variant.cta, simple('cta'), text),
    field(t('Culoare de brand', 'Brand color'), variant.color, simple('color'), { type: 'color' }),
    field('Logo', variant.logo, simple('logo'), assets('image')),
    field(t('Muzică', 'Music'), variant.music, (value) => {
      variant.music = value;
      if (value && value === variant.voice) variant.voice = '';
      change(); renderSettings();
    }, assets('audio')),
    field(t('Voce', 'Voice-over'), variant.voice, (value) => {
      variant.voice = value;
      if (value && value === variant.music) variant.music = '';
      change(); renderSettings();
    }, assets('audio')),
    field(t('Volum muzică', 'Music gain'), variant.musicGain, simple('musicGain'), gain),
    field(t('Volum voce', 'Voice gain'), variant.voiceGain, simple('voiceGain'), gain),
    field(t('Atenuează muzica pe pista vocală', 'Lower music with voice track'), variant.duck, simple('duck'), check),
    field(t('Comprimă diferențele de volum', 'Compress volume differences'), variant.normalize, simple('normalize'), check),
    field(t('Ghid de încadrare', 'Framing guide'), variant.safe, simple('safe'), check),
    field(t('Inserează subtitrările în video', 'Burn captions into video'), variant.burn, simple('burn'), check)
  );
  $('settings').replaceChildren(block);
}

function render() {
  document.documentElement.lang = lang;
  for (const element of document.querySelectorAll('[data-text]')) element.textContent = t(...messages[element.dataset.text]);
  for (const element of document.querySelectorAll('[data-placeholder]')) {
    element.placeholder = t(...messages[element.dataset.placeholder]);
    element.setAttribute('aria-label', element.placeholder);
  }
  $('canvas').setAttribute('aria-label', t('Cadru din montaj', 'Montage frame'));
  $('note').setAttribute('aria-label', t('Textul notei', 'Note text'));
  $('variant').setAttribute('aria-label', t('Variantă', 'Variant'));
  $('timeline').setAttribute('aria-label', t('Secvențe', 'Segments'));
  $('previous-frame').setAttribute('aria-label', t('Înapoi 1/30 secundă', 'Back 1/30 second'));
  $('next-frame').setAttribute('aria-label', t('Înainte 1/30 secundă', 'Forward 1/30 second'));
  $('language').value = lang;
  renderLibrary(); renderMedia(); renderTimeline(); renderCaptions(); renderReview(); renderSettings();
  change();
}

function duplicate(limit) {
  if (project.variants.length >= 50) { announce(t('Limita este 50 de variante.', 'The limit is 50 variants.')); return; }
  const copy = structuredClone(variant);
  copy.id = id();
  copy.name = `${variant.name.slice(0, 90)} · ${limit ? limit + ' s' : t('copie', 'copy')}`;
  if (limit) {
    copy.segments = cappedSegments(copy.segments, limit);
    const total = timeline(copy.segments).at(-1)?.end || 0;
    copy.captions = copy.captions.filter((cue) => cue.start < total).map((cue) => ({ ...cue, end: Math.min(cue.end, round(total)) }));
    copy.notes = copy.notes.filter((note) => note.time <= total);
  }
  project.variants.push(copy);
  variant = copy;
  position = 0;
  render();
}

function coverBlob() {
  return new Promise((resolve, reject) => $('canvas').toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error('PNG export failed')), 'image/png'));
}

async function exportVariants(all) {
  if (exporting) return;
  preview.stop();
  exporting = true;
  cancelled = false;
  const controls = [...document.querySelectorAll('#workspace input, #workspace button, #workspace select, #language')]
    .filter((element) => !element.disabled && element.id !== 'cancel');
  for (const element of controls) element.disabled = true;
  $('cancel').disabled = false;
  $('progress').hidden = false;
  const queue = all ? project.variants : [variant];
  const files = [];
  const webm = [];
  try {
    for (const [index, item] of queue.entries()) {
      if (cancelled) throw new DOMException('Stopped', 'AbortError');
      announce(t(`Export ${index + 1}/${queue.length} · Păstrează fila activă.`, `Export ${index + 1}/${queue.length} · Keep this tab active.`));
      const { blob, cover, extension } = await preview.record(item, (time, length) => {
        $('progress').value = (index + time / length) / queue.length;
      }, () => cancelled);
      if (cancelled) throw new DOMException('Stopped', 'AbortError');
      const name = `${index + 1}-${slug(item.name)}`;
      files.push([`${name}.${extension}`, blob]);
      if (extension === 'webm') webm.push(name);
      if (cover) files.push([`${name}.png`, cover]);
      const total = timeline(item.segments).at(-1).end;
      for (const language of languages) {
        const srt = captionSrt(item.captions, language, total);
        if (srt) files.push([`${name}.${language}.srt`, srt]);
      }
      files.push([`${name}.txt`, [item.title, item.cta, item.platform, item.ratio].filter(Boolean).join('\n')]);
    }
    if (webm.length) {
      const commands = webm.map((name) =>
        `ffmpeg -i "${name}.webm" -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart "${name}.mp4"`);
      files.push(['convert-to-mp4.txt', ['MP4 conversion with FFmpeg', '', ...commands, ''].join('\n')]);
    }
    const pack = await makeZip(files);
    if (cancelled) throw new DOMException('Stopped', 'AbortError');
    download(`${slug(project.name)}-export.zip`, pack);
    announce(t('Pachetul este gata.', 'Export package is ready.'));
  } catch (error) {
    announce(error.name === 'AbortError' ? t('Export anulat.', 'Export cancelled.') : errorMessage(error));
  } finally {
    exporting = false;
    for (const element of controls) element.disabled = false;
    $('cancel').disabled = true;
    $('progress').hidden = true;
    preview.show(position);
  }
}

$('language').addEventListener('change', () => {
  lang = $('language').value;
  try { localStorage.setItem('lves.montage.language', lang); } catch { /* Optional preference. */ }
  render();
});
$('project-search').addEventListener('input', renderLibrary);
$('projects').addEventListener('change', () => {
  preview.stop();
  project = projects.find(({ id }) => id === $('projects').value);
  variant = project.variants[0]; position = 0; render();
});
$('project-name').addEventListener('change', () => {
  project.name = $('project-name').value.trim() || project.name; save(); renderLibrary();
});
$('new').addEventListener('click', () => {
  preview.stop();
  project = makeProject(t('Montaj nou', 'New montage'));
  projects.push(project); variant = project.variants[0]; position = 0; render();
  $('project-name').focus();
});
$('archive').addEventListener('click', () => { project.archived = !project.archived; save(); renderLibrary(); });
$('backup').addEventListener('click', () =>
  download(`${slug(project.name)}.json`, JSON.stringify(project, null, 2), 'application/json'));
$('import-project').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error();
    const imported = JSON.parse(await file.text());
    if (!validateProject(imported)) throw new Error();
    preview.stop();
    project = { ...imported, id: id(), versions: [] };
    projects.push(project); variant = project.variants[0]; position = 0; render();
    announce(t('Proiect importat. Reatașează fișierele media.', 'Project imported. Relink the media files.'));
  } catch { announce(t('Backup invalid.', 'Invalid project backup.')); }
});
$('version').addEventListener('click', () => {
  project.versions ||= [];
  const { versions, ...snapshot } = project;
  versions.unshift({ id: id(), date: Date.now(), snapshot: structuredClone(snapshot) });
  versions.splice(12);
  save(); renderLibrary();
});
$('restore').addEventListener('click', () => {
  const version = project.versions.find(({ id }) => id === $('versions').value);
  if (!version) return;
  preview.stop();
  const recovered = { ...structuredClone(version.snapshot), id: id(), versions: [], name: version.snapshot.name.slice(0, 85) + t(' · restaurat', ' · restored') };
  projects.push(recovered);
  project = recovered; variant = project.variants[0]; position = 0; render();
});
$('media').addEventListener('change', async (event) => {
  const files = [...event.target.files];
  event.target.value = '';
  await addFiles(files);
});
$('load-media-url').addEventListener('click', async () => {
  const input = $('media-url');
  if (!input.reportValidity() || !input.value.trim()) return;
  const control = $('load-media-url');
  control.disabled = true;
  try {
    const url = new URL(input.value);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error();
    const response = await fetch(url.href, { credentials: 'omit', signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error();
    const blob = await response.blob();
    const filename = decodeURIComponent(url.pathname.split('/').at(-1) || 'source');
    await addFiles([new File([blob], filename, { type: blob.type })]);
  } catch {
    announce(t('Linkul trebuie să indice un fișier media accesibil din browser.', 'Use a media file URL that permits browser access.'));
  } finally { control.disabled = false; }
});
$('capture').addEventListener('click', async () => {
  let stream;
  try {
    if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) throw new Error('unsupported');
    const [width, height] = $('capture-size').value.split('x').map(Number);
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { width: { ideal: width }, height: { ideal: height } }, audio: true });
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.addEventListener('dataavailable', (event) => { if (event.data.size) chunks.push(event.data); });
    recorder.addEventListener('stop', () => {
      for (const track of stream.getTracks()) track.stop();
      capture = null; $('capture').disabled = false; $('stop-capture').disabled = true;
      if (!chunks.length) return;
      const extension = recorder.mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
      const file = new File(chunks, `screen-${Date.now()}.${extension}`, { type: recorder.mimeType });
      download(file.name, file);
      addFiles([file]);
    }, { once: true });
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (recorder.state === 'recording') recorder.stop(); });
    recorder.start();
    capture = recorder;
    $('capture').disabled = true; $('stop-capture').disabled = false;
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    if (error.name !== 'NotAllowedError') announce(errorMessage(error));
  }
});
$('stop-capture').addEventListener('click', () => { if (capture?.state === 'recording') capture.stop(); });
$('variant').addEventListener('change', () => {
  preview.stop();
  variant = project.variants.find(({ id }) => id === $('variant').value); position = 0; render();
});
$('duplicate').addEventListener('click', () => duplicate());
$('short15').addEventListener('click', () => duplicate(15));
$('short30').addEventListener('click', () => duplicate(30));
$('zoom').addEventListener('input', () => { $('timeline').firstChild.style.width = `${Number($('zoom').value) * 100}%`; });
$('split').addEventListener('click', () => {
  if (variant.segments.length >= 200) { announce(t('Limita este 200 de secvențe.', 'The limit is 200 segments.')); return; }
  const entries = timeline(variant.segments);
  const index = entries.findIndex(({ start, motion }) => position > start + 0.002 && position < start + motion - 0.002);
  if (index < 0) { announce(t('Mută cursorul în interiorul secvenței.', 'Move the playhead inside a segment.')); return; }
  const { segment, start } = entries[index];
  const cut = round(segment.start + (position - start) * segment.speed);
  const second = { ...segment, id: id(), start: cut };
  segment.end = cut;
  segment.freeze = 0;
  variant.segments.splice(index + 1, 0, second);
  change(); renderTimeline(second.id);
});
$('join').addEventListener('click', () => {
  const entries = timeline(variant.segments);
  const index = entries.findIndex(({ end }) => position < end);
  const first = entries[index]?.segment, second = entries[index + 1]?.segment;
  const same = first && second && ['asset', 'speed', 'fit', 'x', 'y', 'gain', 'label', 'mask', 'focus']
    .every((key) => first[key] === second[key]);
  if (!same || first.freeze || first.fade || second.fade || Math.abs(first.end - second.start) > 0.001) {
    announce(t('Alege prima dintre două secvențe continue, cu aceleași setări.', 'Select the first of two contiguous segments with matching settings.'));
    return;
  }
  first.end = second.end;
  first.freeze = second.freeze;
  variant.segments.splice(index + 1, 1);
  change(); renderTimeline(first.id);
});
$('caption-language').addEventListener('change', () => {
  variant.captionLanguage = $('caption-language').value; change(); renderCaptions();
});
$('add-caption').addEventListener('click', () => {
  if (variant.captions.length >= 2000) { announce(t('Limita este 2.000 de subtitrări.', 'The limit is 2,000 cues.')); return; }
  const start = round(position), end = round(Math.min(position + 2, duration()));
  if (end <= start) { announce(t('Mută cursorul în interiorul montajului.', 'Move the playhead inside the montage.')); return; }
  variant.captions.push({ id: id(), start, end, text: '', language: variant.captionLanguage });
  change(); renderCaptions();
  $('cues').querySelector('input[type="text"]:placeholder-shown')?.focus();
});
$('import-captions').addEventListener('change', async (event) => {
  const file = event.target.files[0], target = variant;
  event.target.value = '';
  if (!file) return;
  if (file.size > 1024 * 1024) { announce(t('Fișierul este prea mare.', 'File is too large.')); return; }
  const cues = parseCaptions(await file.text(), target.captionLanguage);
  if (!cues.length || target.captions.length + cues.length > 2000) {
    announce(t('Subtitrările nu au putut fi importate.', 'Captions could not be imported.')); return;
  }
  target.captions.push(...cues); change(); renderCaptions();
});
$('download-captions').addEventListener('click', () => {
  const srt = captionSrt(variant.captions, variant.captionLanguage, duration());
  if (!srt) { announce(t('Adaugă text la subtitrări.', 'Add caption text first.')); return; }
  download(`${slug(variant.name)}.${variant.captionLanguage}.srt`, srt, 'application/x-subrip');
});
$('transcribe').addEventListener('click', async () => {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition?.available || !Recognition?.install) {
    announce(t('Transcrierea locală este indisponibilă aici. Poți importa SRT sau VTT.', 'Local transcription is unavailable here. Import SRT or VTT instead.'));
    return;
  }
  if (running || !duration()) {
    announce(t('Oprește redarea și adaugă o sursă audio sau video.', 'Stop playback and add an audio or video source.'));
    return;
  }
  const target = variant;
  const captionLanguage = target.captionLanguage;
  const language = { ro: 'ro-RO', en: 'en-US', es: 'es-ES', fr: 'fr-FR' }[captionLanguage];
  const options = { langs: [language], processLocally: true };
  const cues = [];
  let track;
  let problem = '';
  let last = 0;
  $('transcribe').disabled = true;
  try {
    const availability = await Recognition.available(options);
    if (availability === 'unavailable' || (availability !== 'available' && !await Recognition.install(options))) {
      throw new Error(t('Model local indisponibil pentru limba aleasă.', 'No local model is available for this language.'));
    }
    if (variant !== target || running) return;
    track = await preview.audioTrack();
    speech = new Recognition();
    speech.processLocally = true;
    speech.lang = language;
    speech.continuous = true;
    speech.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index];
        const text = result[0]?.transcript.trim();
        const end = round(position);
        if (!result.isFinal || !text || end <= last) continue;
        cues.push({ id: id(), language: captionLanguage, start: last, end, text: text.slice(0, 2000) });
        last = end;
      }
    };
    speech.onerror = (event) => { problem = event.error; preview.stop(); };
    const finished = new Promise((resolve) => speech.addEventListener('end', resolve, { once: true }));
    setTime(0);
    speech.start(track);
    running = true;
    $('play').textContent = t('Oprește transcrierea', 'Stop transcription');
    announce(t('Transcriu audio local. Verifică textul și timpii rezultați.', 'Transcribing audio locally. Review the resulting text and timings.'));
    try { await preview.playback(0, setTime); }
    catch (error) { if (error.name !== 'AbortError') throw error; }
    speech.stop();
    await Promise.race([finished, new Promise((resolve) => setTimeout(resolve, 2000))]);
    target.captions.push(...cues.slice(0, Math.max(0, 2000 - target.captions.length)));
    save(); renderCaptions();
    announce(cues.length ? t('Transcriere adăugată.', 'Transcript added.') :
      t('Nu s-au detectat replici.', 'No speech cues detected.') + (problem ? ` (${problem})` : ''));
  } catch (error) { announce(errorMessage(error)); }
  finally {
    speech?.abort(); speech = null; track?.stop(); running = false;
    $('play').textContent = t('Redă', 'Play');
    $('transcribe').disabled = false;
  }
});

$('translate').addEventListener('click', async () => {
  if (!window.Translator?.create) {
    announce(t('Traducerea locală este indisponibilă aici. Poți importa subtitrări traduse.', 'Local translation is unavailable here. You can import translated captions.'));
    return;
  }
  const target = variant;
  const sourceLanguage = target.captionLanguage;
  const targetLanguage = $('translate-to').value;
  const cues = target.captions.filter((cue) => cue.language === sourceLanguage && cue.text.trim());
  if (!cues.length || sourceLanguage === targetLanguage || cues.length + target.captions.length > 2000) {
    announce(t('Alege o altă limbă și verifică subtitrările sursă.', 'Choose a different language and check the source captions.'));
    return;
  }
  const options = { sourceLanguage, targetLanguage };
  let translator;
  $('translate').disabled = true;
  try {
    announce(t('Pregătesc traducerea locală.', 'Preparing local translation.'));
    if (await Translator.availability(options) === 'unavailable') throw new Error(t('Pereche de limbi indisponibilă.', 'Language pair unavailable.'));
    translator = await Translator.create(options);
    const translated = [];
    for (const cue of cues) {
      translated.push({ ...cue, id: id(), language: targetLanguage, text: (await translator.translate(cue.text)).slice(0, 2000) });
    }
    target.captions.push(...translated);
    target.captionLanguage = targetLanguage;
    change(); renderCaptions();
    announce(t('Traducerea este gata de verificare.', 'Translation is ready for review.'));
  } catch (error) { announce(errorMessage(error)); }
  finally { translator?.destroy(); $('translate').disabled = false; }
});

$('add-note').addEventListener('click', () => {
  const text = $('note').value.trim();
  if (!text) return;
  variant.notes.push({ id: id(), text, time: round(position) });
  $('note').value = ''; save(); renderReview();
});
$('review-export').addEventListener('click', () => {
  const title = `${project.name} · ${variant.name}`;
  const checks = checklist.map(([key, ro, en]) => `[${variant.checks.includes(key) ? 'x' : ' '}] ${t(ro, en)}`);
  const notes = [...variant.notes].sort((a, b) => a.time - b.time).map((note) => `${timestamp(note.time, '.')} · ${note.text}`);
  download(`${slug(variant.name)}-review.txt`, [title, '', ...checks, '', ...notes].join('\n'), 'text/plain');
});
$('save-brand').addEventListener('click', () => {
  try {
    localStorage.setItem('lves.montage.brand', JSON.stringify({
      title: variant.title, cta: variant.cta, color: variant.color, logo: variant.logo
    }));
    announce(t('Stil de brand salvat.', 'Brand style saved.'));
  } catch { announce(t('Stilul nu a putut fi salvat.', 'Brand style could not be saved.')); }
});
$('apply-brand').addEventListener('click', () => {
  try {
    const brand = JSON.parse(read('lves.montage.brand') || 'null');
    if (!brand || typeof brand.title !== 'string' || typeof brand.cta !== 'string' || !/^#[\da-f]{6}$/i.test(brand.color)) throw new Error();
    variant.title = brand.title;
    variant.cta = brand.cta;
    variant.color = brand.color;
    if (project.assets.some((asset) => asset.id === brand.logo)) variant.logo = brand.logo;
    change(); renderSettings();
    announce(t('Stil de brand aplicat.', 'Brand style applied.'));
  } catch { announce(t('Salvează mai întâi un stil de brand.', 'Save a brand style first.')); }
});
$('play').addEventListener('click', async () => {
  if (running) { preview.stop(); return; }
  running = true;
  $('play').textContent = t('Pauză', 'Pause');
  try { await preview.playback(position >= duration() ? 0 : position, setTime); }
  catch (error) { if (error.name !== 'AbortError') announce(errorMessage(error)); }
  finally { running = false; $('play').textContent = t('Redă', 'Play'); preview.show(position); }
});
$('seek').addEventListener('input', () => go($('seek').valueAsNumber));
$('previous-frame').addEventListener('click', () => go(position - 1 / 30));
$('next-frame').addEventListener('click', () => go(position + 1 / 30));
$('timeline').addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  go(position + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : 1 / 30));
});
$('cover').addEventListener('click', async () => {
  try {
    if (!duration()) throw new Error('empty');
    if (running) preview.stop();
    await preview.show(position, false);
    download(`${slug(variant.name)}.png`, await coverBlob());
  } catch (error) { announce(errorMessage(error)); }
});
$('export').addEventListener('click', () => exportVariants(false));
$('export-all').addEventListener('click', () => exportVariants(true));
$('cancel').addEventListener('click', () => { cancelled = true; preview.stop(); });
render();
