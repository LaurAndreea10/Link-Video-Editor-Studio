/* ==========================================================================
   Creative Director addon — Link Video Editor Studio
   1) Sugestii de îmbunătățire video (analiză reală de cadre + audio în browser)
   2) Generare cadre (cadre inteligente din video + cadre grafice + prompturi)
   3) Accente pe personaje și situații (focus, zoom, spotlight, slow-mo…)
   4) Muzică free (generator local fără drepturi + biblioteci gratuite + sync)
   Autor: Laura Andreea · rulează 100% static (GitHub Pages)
   ========================================================================== */
(() => {
  'use strict';
  if (typeof state === 'undefined') return;

  /* ---------------------------------------------------------------- utils */
  const L = (ro, en) => (state.lang === 'ro' ? ro : en);
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v) : String(v ?? ''));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const uid = () => 'cd-' + Math.random().toString(36).slice(2, 9);
  const fmt = (s) => {
    s = Math.max(0, Number(s) || 0);
    const m = Math.floor(s / 60), r = s - m * 60;
    return String(m).padStart(2, '0') + ':' + (r < 10 ? '0' : '') + r.toFixed(r % 1 ? 1 : 0);
  };
  const parseClock = (v) => {
    const p = String(v || '').trim().split(':').map(Number);
    if (p.some((n) => !Number.isFinite(n))) return NaN;
    return p.length === 2 ? p[0] * 60 + p[1] : p[0];
  };
  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const notify = (msg, kind) => { if (typeof toast === 'function') toast(msg, kind); };
  const getClip = () => (typeof getSelectedClip === 'function' ? getSelectedClip() : null);

  /** memorie de sesiune (nu se salvează în localStorage — imagini/audio mari) */
  const mem = { analysis: {}, frames: {}, music: {}, track: {}, sub: 'suggest', preview: null, stageImg: {} };

  function creative(clip) {
    if (!clip.creative) clip.creative = {};
    const c = clip.creative;
    c.cast ??= defaultCast(clip);
    c.accents ??= [];
    c.music ??= { mood: guessMood(clip), bpm: 0, key: 'C', energy: 0.7 };
    c.applied ??= [];
    c.aiSuggestions ??= [];
    c.framePrompts ??= [];
    return c;
  }

  function defaultCast(clip) {
    return clip.sourceMode === 'page'
      ? [
          { id: uid(), name: L('Produsul', 'The product'), role: 'hero', color: '#89f0d5', note: clip.shortTitle || '' },
          { id: uid(), name: L('Utilizatorul', 'The user'), role: 'support', color: '#7c9cff', note: L('cursorul / mâna care ghidează', 'cursor / guiding hand') }
        ]
      : [{ id: uid(), name: L('Personaj principal', 'Main character'), role: 'hero', color: '#ffd36c', note: '' }];
  }

  /* ------------------------------------------------------ shot timing */
  function shotDurations(clip) {
    return (clip?.shots || []).map((shot) => {
      if (Number.isFinite(shot?.timingOverride) && shot.timingOverride > 0) return Number(shot.timingOverride);
      const [a, b] = String(shot?.time || '').split(/\s*[–—-]\s*/).map(parseClock);
      return Number.isFinite(a) && Number.isFinite(b) && b > a ? b - a : 4;
    });
  }
  function shotStarts(clip) {
    const d = shotDurations(clip); let acc = 0;
    return d.map((x) => { const s = acc; acc += x; return s; });
  }
  /** durata reală a materialului: video analizat/atașat, altfel suma shot-urilor */
  function timelineLen(clip) {
    const a = mem.analysis[clip?.id];
    if (a?.duration && a.source === 'video') return a.duration;
    if (clip?.sourceMode === 'upload' && state.videoMeta?.duration) return state.videoMeta.duration;
    return shotDurations(clip).reduce((x, y) => x + y, 0) || clip?.duration || 30;
  }
  /** potrivește shot-urile și shorts pe durata reală a videoului */
  function fitToRealDuration(clip, D) {
    if (!clip?.shots?.length || !(D > 2)) return false;
    const d = shotDurations(clip), tot = d.reduce((x, y) => x + y, 0) || 1;
    retime(clip, d.map((x) => Math.max(1, (x * D) / tot)));
    const f = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.round(s % 60)).padStart(2, '0');
    const n = (clip.shorts || []).length;
    (clip.shorts || []).forEach((sh, i) => { sh.range = f((i * D) / n) + ' – ' + f(((i + 1) * D) / n); });
    clip.duration = Math.round(D);
    return true;
  }
  function retime(clip, durations) {
    let cursor = 0;
    const f = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.round(s % 60)).padStart(2, '0');
    clip.shots.forEach((shot, i) => {
      const d = Math.max(1, Math.round(durations[i] * 10) / 10);
      shot.time = f(cursor) + ' – ' + f(cursor + d);
      if ('timingOverride' in shot) shot.timingOverride = d;
      cursor += d;
    });
  }

  /* ------------------------------------------------------ video access */
  function videoSrc(clip) {
    if (!clip || clip.sourceMode === 'page') return null;
    if (clip.sourceMode === 'upload') return state.videoMeta?.objectUrl || clip.sourceUrl || null;
    return clip.sourceUrl || null;
  }
  function loadVideo(src) {
    return new Promise((resolve, reject) => {
      const v = document.createElement('video');
      if (!src.startsWith('blob:') && !src.startsWith('data:')) v.crossOrigin = 'anonymous';
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = src;
      const timer = setTimeout(() => reject(new Error('timeout')), 20000);
      v.onloadeddata = () => { clearTimeout(timer); resolve(v); };
      v.onerror = () => { clearTimeout(timer); reject(new Error('load')); };
    });
  }
  function seek(v, t) {
    return new Promise((resolve) => {
      const done = () => { v.removeEventListener('seeked', done); clearTimeout(timer); resolve(); };
      const timer = setTimeout(done, 4000);
      v.addEventListener('seeked', done);
      v.currentTime = clamp(t, 0, Math.max(0, (v.duration || t) - 0.05));
    });
  }
  function grab(v, w) {
    const ratio = (v.videoHeight || 9) / (v.videoWidth || 16);
    const c = document.createElement('canvas');
    c.width = w; c.height = Math.round(w * ratio);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(v, 0, 0, c.width, c.height);
    return { c, ctx };
  }

  /* ================================================================
     1) ANALIZĂ VIDEO + SUGESTII
     ================================================================ */
  async function analyzeClip(clip, onProgress) {
    const src = videoSrc(clip);
    const result = { samples: [], cuts: [], duration: clip.duration || 0, width: 0, height: 0, audio: null, tainted: false, source: src ? 'video' : 'plan' };
    if (!src) return result;
    let v;
    try { v = await loadVideo(src); } catch { result.source = 'unreachable'; return result; }
    result.duration = v.duration || result.duration;
    result.width = v.videoWidth; result.height = v.videoHeight;
    const n = clamp(Math.round(result.duration * 2), 12, 90);
    const W = 96, H = 54;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    let prev = null;
    for (let i = 0; i < n; i++) {
      const t = (result.duration * (i + 0.5)) / n;
      await seek(v, t);
      let data;
      try { ctx.drawImage(v, 0, 0, W, H); data = ctx.getImageData(0, 0, W, H).data; }
      catch { result.tainted = true; result.source = 'cors'; break; }
      const luma = new Float32Array(W * H);
      let sum = 0, sat = 0;
      for (let p = 0, k = 0; p < data.length; p += 4, k++) {
        const r = data[p], g = data[p + 1], b = data[p + 2];
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        luma[k] = y; sum += y;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        sat += mx ? (mx - mn) / mx : 0;
      }
      const mean = sum / luma.length;
      let varSum = 0, lap = 0, lapN = 0, diff = 0;
      for (let k = 0; k < luma.length; k++) varSum += (luma[k] - mean) ** 2;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const k = y * W + x;
        const l = 4 * luma[k] - luma[k - 1] - luma[k + 1] - luma[k - W] - luma[k + W];
        lap += l * l; lapN++;
      }
      if (prev) { for (let k = 0; k < luma.length; k++) diff += Math.abs(luma[k] - prev[k]); diff /= luma.length; }
      prev = luma;
      result.samples.push({ t, luma: mean, contrast: Math.sqrt(varSum / luma.length), sat: sat / luma.length, sharp: Math.sqrt(lap / lapN), motion: i ? diff : 0 });
      onProgress?.((i + 1) / n);
    }
    // tăieturi de scenă
    const m = result.samples.slice(1).map((s) => s.motion);
    if (m.length) {
      const avg = m.reduce((a, b) => a + b, 0) / m.length;
      const sd = Math.sqrt(m.reduce((a, b) => a + (b - avg) ** 2, 0) / m.length);
      const thr = Math.max(22, avg + 2.2 * sd);
      result.motionAvg = avg;
      result.cuts = result.samples.filter((s, i) => i && s.motion > thr).map((s) => s.t);
    }
    // audio (doar fișier local)
    if (clip.sourceMode === 'upload' && state.videoFile && state.videoFile.size < 220e6) {
      try { result.audio = await analyzeAudio(await state.videoFile.arrayBuffer()); } catch { result.audio = null; }
    }
    v.removeAttribute('src'); v.load();
    return result;
  }

  async function decode(buf) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    try { return await ac.decodeAudioData(buf.slice(0)); } finally { ac.close?.(); }
  }
  async function analyzeAudio(buf) {
    const audio = await decode(buf);
    const ch = audio.getChannelData(0), sr = audio.sampleRate;
    const win = Math.round(sr * 0.25), rms = [];
    let peak = 0;
    for (let i = 0; i < ch.length; i += win) {
      let s = 0; const end = Math.min(ch.length, i + win);
      for (let k = i; k < end; k++) { const x = ch[k]; s += x * x; if (Math.abs(x) > peak) peak = Math.abs(x); }
      rms.push(20 * Math.log10(Math.sqrt(s / Math.max(1, end - i)) + 1e-9));
    }
    const voiced = rms.filter((d) => d > -50);
    const mean = voiced.length ? voiced.reduce((a, b) => a + b, 0) / voiced.length : -90;
    const silences = ranges(rms.map((d) => d < -45), 0.25).filter((r) => r[1] - r[0] >= 2);
    return { rms, step: 0.25, peakDb: 20 * Math.log10(peak + 1e-9), meanDb: mean, silences, duration: audio.duration };
  }
  function ranges(flags, step, times) {
    const out = []; let start = null;
    flags.forEach((f, i) => {
      const t = times ? times[i] : i * step;
      if (f && start === null) start = t;
      if (!f && start !== null) { out.push([start, t]); start = null; }
    });
    if (start !== null) out.push([start, times ? times[times.length - 1] + step : flags.length * step]);
    return out;
  }

  function buildSuggestions(clip, a) {
    const c = creative(clip), out = [];
    const add = (o) => out.push({ id: o.id || uid(), ...o });
    const d = shotDurations(clip), total = d.reduce((x, y) => x + y, 0);
    const shots = clip.shots || [];

    // — ritm & structură (plan)
    if (d[0] > 3.5) add({ id: 'hook', sev: 'high', cat: 'ritm', time: 0, title: L('Hook prea lung', 'Hook is too long'), detail: L(`Primul shot are ${d[0].toFixed(1)}s. Primele 3 secunde decid dacă omul rămâne — scurtează la 3s și pune rezultatul vizual primul.`, `The first shot lasts ${d[0].toFixed(1)}s. The first 3 seconds decide retention — trim to 3s and lead with the visual result.`), apply: 'hook' });
    d.forEach((x, i) => {
      if (x > 8) add({ id: 'long-' + i, sev: 'med', cat: 'ritm', time: shotStarts(clip)[i], title: L(`Shot ${i + 1} stă prea mult (${x.toFixed(1)}s)`, `Shot ${i + 1} lingers (${x.toFixed(1)}s)`), detail: L('Împarte-l în două beat-uri: acțiune + reacție/rezultat, sau adaugă un punch-in la mijloc.', 'Split into two beats: action + reaction/result, or add a punch-in midway.'), apply: 'split:' + i });
      if (x < 1.6) add({ id: 'short-' + i, sev: 'low', cat: 'ritm', time: shotStarts(clip)[i], title: L(`Shot ${i + 1} e prea rapid`, `Shot ${i + 1} is too fast`), detail: L('Sub 1.6s ochiul nu apucă să citească UI-ul. Dă-i minim 2s.', 'Under 1.6s the eye cannot read the UI. Give it at least 2s.'), apply: 'min:' + i });
    });
    const last = shots[shots.length - 1];
    if (shots.length && !/payoff|cta|final|result|rezultat|confirm|contact/i.test((last.purpose || '') + ' ' + (last.action || '')))
      add({ id: 'payoff', sev: 'high', cat: 'poveste', time: total, title: L('Lipsește payoff-ul final', 'Missing final payoff'), detail: L('Ultimul cadru nu arată un rezultat sau un CTA. Adaugă un end card de 3s cu beneficiul + îndemn.', 'The last beat shows no result or CTA. Add a 3s end card with the benefit + call to action.'), apply: 'endcard' });
    if (clip.duration && Math.abs(total - clip.duration) / clip.duration > 0.1)
      add({ id: 'total', sev: 'med', cat: 'ritm', title: L(`Durata shot-urilor (${Math.round(total)}s) ≠ ținta (${clip.duration}s)`, `Shot total (${Math.round(total)}s) ≠ target (${clip.duration}s)`), detail: L('Redistribuie proporțional ca să respecți ținta platformei.', 'Rescale proportionally to hit the platform target.'), apply: 'fit' });
    if (a?.source === 'video' && a.duration && Math.abs(total - a.duration) > Math.max(1.5, a.duration * 0.1))
      add({ id: 'fitreal', sev: 'high', cat: 'ritm', title: L(`Planul (${Math.round(total)}s) nu se potrivește cu videoul (${Math.round(a.duration)}s)`, `Plan (${Math.round(total)}s) does not match the video (${Math.round(a.duration)}s)`), detail: L('Redistribuie shot-urile și shorts pe durata reală a materialului, ca accentele, cadrele și muzica să cadă corect.', 'Rescale shots and shorts to the real footage length so accents, frames and music land correctly.'), apply: 'fitreal' });
    if (!(clip.shorts || []).some((s) => s.format === '9:16'))
      add({ sev: 'med', cat: 'format', title: L('Niciun short vertical 9:16', 'No vertical 9:16 short'), detail: L('Reels/TikTok/Shorts au nevoie de 9:16. Fixează punctul de focus al personajului în „Accente” ca crop-ul să-l urmărească.', 'Reels/TikTok/Shorts need 9:16. Set the character focus point in “Accents” so the crop follows it.'), go: 'accents' });
    if ((clip.translations || []).length < 2)
      add({ sev: 'low', cat: 'accesibilitate', title: L('Subtitrări într-o singură limbă', 'Captions in a single language'), detail: L('~80% din clipurile sociale se văd fără sunet. Adaugă subtitrări RO + EN.', 'Most social video is watched muted. Add RO + EN captions.') });
    if (!(clip.keyframes || []).some((k) => k.image))
      add({ sev: 'low', cat: 'cadre', title: L('Cadrele-cheie nu au imagini', 'Keyframes have no images'), detail: L('Generează cadre inteligente sau cadre grafice (hook, CTA, thumbnail).', 'Generate smart frames or designed frames (hook, CTA, thumbnail).'), go: 'frames' });
    if (!c.accents.length)
      add({ sev: 'med', cat: 'poveste', title: L('Niciun accent pe personaje/situații', 'No character/situation accents'), detail: L('Marchează 2–4 momente cheie (hook, dezvăluire, payoff) — privirea urmează accentul.', 'Mark 2–4 key moments (hook, reveal, payoff) — the eye follows the emphasis.'), apply: 'autoaccents' });
    if (!mem.music[clip.id] && !mem.track[clip.id])
      add({ sev: 'med', cat: 'audio', title: L('Fără muzică', 'No music'), detail: L(`Un pat muzical ${moodLabel(c.music.mood)} pe ~${MOODS[c.music.mood].bpm} BPM ridică retenția. Generează-l gratuit în tabul Muzică.`, `A ${moodLabel(c.music.mood)} bed at ~${MOODS[c.music.mood].bpm} BPM lifts retention. Generate it free in the Music tab.`), go: 'music' });
    const bpm = musicBpm(clip);
    if (bpm && shots.length > 1) {
      const beat = 60 / bpm, off = shotStarts(clip).slice(1).map((s) => Math.abs(s / beat - Math.round(s / beat)) * beat);
      if (off.some((o) => o > 0.08)) add({ id: 'snap', sev: 'low', cat: 'audio', title: L('Tăieturile nu cad pe beat', 'Cuts are off-beat'), detail: L(`La ${bpm} BPM un beat = ${(beat).toFixed(2)}s. Aliniază tăieturile pe beat pentru un montaj „lipit” de muzică.`, `At ${bpm} BPM one beat = ${beat.toFixed(2)}s. Snap cuts to beats so the edit locks to the music.`), apply: 'snap' });
    }

    // — analiză reală de cadre
    if (a && a.samples.length) {
      const seg = (fn) => ranges(a.samples.map(fn), 0, a.samples.map((s) => s.t)).filter((r) => r[1] - r[0] >= 1);
      const dark = seg((s) => s.luma < 50), bright = seg((s) => s.luma > 205), flat = seg((s) => s.contrast < 26);
      const dull = a.samples.reduce((x, s) => x + s.sat, 0) / a.samples.length < 0.16;
      dark.forEach((r) => add({ sev: 'med', cat: 'imagine', time: r[0], title: L(`Prea întunecat ${fmt(r[0])}–${fmt(r[1])}`, `Too dark ${fmt(r[0])}–${fmt(r[1])}`), detail: L('Crește expunerea ~+0.3 EV sau ridică umbrele. Detaliile personajului se pierd.', 'Lift exposure ~+0.3 EV or raise shadows. Character detail gets lost.'), ff: `eq=brightness=0.07:gamma=1.15:enable='between(t,${r[0].toFixed(1)},${r[1].toFixed(1)})'` }));
      bright.forEach((r) => add({ sev: 'med', cat: 'imagine', time: r[0], title: L(`Supraexpus ${fmt(r[0])}–${fmt(r[1])}`, `Overexposed ${fmt(r[0])}–${fmt(r[1])}`), detail: L('Coboară highlight-urile; UI-ul alb „arde”.', 'Pull highlights down; white UI is clipping.'), ff: `eq=brightness=-0.06:contrast=1.05:enable='between(t,${r[0].toFixed(1)},${r[1].toFixed(1)})'` }));
      flat.forEach((r) => add({ sev: 'low', cat: 'imagine', time: r[0], title: L(`Contrast slab ${fmt(r[0])}–${fmt(r[1])}`, `Flat contrast ${fmt(r[0])}–${fmt(r[1])}`), detail: L('Adaugă contrast +15% pentru separarea subiectului de fundal.', 'Add +15% contrast to separate subject from background.'), ff: `eq=contrast=1.15:enable='between(t,${r[0].toFixed(1)},${r[1].toFixed(1)})'` }));
      if (dull) add({ sev: 'low', cat: 'imagine', title: L('Culori spălăcite', 'Washed-out colors'), detail: L('Saturația medie e mică. Un +20% dă viață fără să pară artificial.', 'Average saturation is low. +20% adds life without looking fake.'), ff: 'eq=saturation=1.2' });
      const avgM = a.motionAvg || 0;
      const statics = seg((s) => s.motion < Math.max(1.2, avgM * 0.25)).filter((r) => r[1] - r[0] >= 3);
      statics.forEach((r) => add({ sev: 'med', cat: 'ritm', time: r[0], title: L(`Segment static ${fmt(r[0])}–${fmt(r[1])}`, `Static segment ${fmt(r[0])}–${fmt(r[1])}`), detail: L('Nimic nu se mișcă ≥3s. Accelerează 1.5×, taie, sau adaugă un punch-in lent pe personaj.', 'Nothing moves for ≥3s. Speed up 1.5×, cut, or add a slow punch-in on the character.'), apply: `zoomat:${r[0].toFixed(2)}:${r[1].toFixed(2)}`, ff: `setpts='if(between(T,${r[0].toFixed(1)},${r[1].toFixed(1)}),PTS/1.5,PTS)'` }));
      const blurry = a.samples.filter((s) => s.sharp < 6 && s.luma > 40);
      if (blurry.length > a.samples.length * 0.15) add({ sev: 'med', cat: 'imagine', time: blurry[0].t, title: L('Cadre neclare', 'Blurry frames'), detail: L(`${blurry.length} mostre au claritate scăzută (de la ${fmt(blurry[0].t)}). Înlocuiește-le sau aplică un unsharp ușor.`, `${blurry.length} samples look soft (from ${fmt(blurry[0].t)}). Replace them or apply a light unsharp.`), ff: 'unsharp=5:5:0.6' });
      if (a.samples[0]?.luma < 14) add({ sev: 'high', cat: 'ritm', time: 0, title: L('Începe pe negru', 'Starts on black'), detail: L('Primul cadru e negru — pierzi hook-ul. Taie începutul până la primul cadru util.', 'First frame is black — you lose the hook. Trim to the first useful frame.') });
      const cutsPer10 = (a.cuts.length / Math.max(1, a.duration)) * 10;
      if (cutsPer10 > 6) add({ sev: 'low', cat: 'ritm', title: L('Tăieturi foarte dese', 'Very frequent cuts'), detail: L(`~${cutsPer10.toFixed(1)} tăieturi/10s. Bun pentru energie, dar lasă 1–2 momente de respiro pentru payoff.`, `~${cutsPer10.toFixed(1)} cuts/10s. Great for energy, but leave 1–2 breathing beats for the payoff.`) });
      if (a.width && a.height && a.height < 720) add({ sev: 'low', cat: 'format', title: L(`Rezoluție mică (${a.width}×${a.height})`, `Low resolution (${a.width}×${a.height})`), detail: L('Sub 720p textul din UI devine greu de citit pe telefon.', 'Below 720p UI text becomes hard to read on phones.') });
    }
    if (a?.audio) {
      const au = a.audio;
      au.silences.forEach((r) => add({ sev: 'low', cat: 'audio', time: r[0], title: L(`Liniște ${fmt(r[0])}–${fmt(r[1])}`, `Silence ${fmt(r[0])}–${fmt(r[1])}`), detail: L('Umple cu muzică sau voice-over, ori taie pauza.', 'Fill with music or voice-over, or cut the gap.'), go: 'music' }));
      if (au.peakDb > -0.5) add({ sev: 'med', cat: 'audio', title: L('Audio care clipește', 'Clipping audio'), detail: L(`Vârf la ${au.peakDb.toFixed(1)} dBFS. Normalizează la -14 LUFS / -1 dBTP.`, `Peak at ${au.peakDb.toFixed(1)} dBFS. Normalize to -14 LUFS / -1 dBTP.`), aff: 'loudnorm=I=-14:TP=-1:LRA=11' });
      else if (au.meanDb < -30) add({ sev: 'med', cat: 'audio', title: L('Volum prea mic', 'Audio too quiet'), detail: L(`Media ~${au.meanDb.toFixed(0)} dBFS. Platformele normalizează la ~-14 LUFS.`, `Average ~${au.meanDb.toFixed(0)} dBFS. Platforms normalize to about -14 LUFS.`), aff: 'loudnorm=I=-14:TP=-1:LRA=11' });
    }
    (c.aiSuggestions || []).forEach((s) => add({ ...s, ai: true }));
    const order = { high: 0, med: 1, low: 2 };
    return out.filter((s) => !c.applied.includes(s.id)).sort((x, y) => order[x.sev] - order[y.sev]);
  }

  function qualityScore(list) {
    const pen = list.reduce((s, x) => s + (x.sev === 'high' ? 12 : x.sev === 'med' ? 6 : 2), 0);
    return clamp(100 - pen, 15, 100);
  }

  function applySuggestion(clip, key) {
    const c = creative(clip);
    const d = shotDurations(clip);
    const [kind, a1, a2] = String(key).split(':');
    if (kind === 'hook') { d[0] = 3; retime(clip, d); }
    else if (kind === 'split') {
      const i = Number(a1), shot = clip.shots[i];
      clip.shots.splice(i + 1, 0, { ...shot, action: L('Reacție / rezultat: ', 'Reaction / result: ') + (shot.purpose || ''), purpose: L('Beat de rezultat', 'Result beat') });
      d.splice(i, 1, d[i] / 2, d[i] / 2); retime(clip, d);
    } else if (kind === 'min') { d[Number(a1)] = 2; retime(clip, d); }
    else if (kind === 'endcard') {
      clip.shots.push({ action: L('End card: beneficiu + CTA + link.', 'End card: benefit + CTA + link.'), purpose: 'Payoff + CTA', selectorHint: 'end-card' });
      d.push(3); retime(clip, d);
    } else if (kind === 'fit') {
      const tot = d.reduce((x, y) => x + y, 0); retime(clip, d.map((x) => (x * clip.duration) / tot));
    } else if (kind === 'fitreal') fitToRealDuration(clip, mem.analysis[clip.id]?.duration);
    else if (kind === 'snap') snapToBeats(clip);
    else if (kind === 'autoaccents') autoAccents(clip);
    else if (kind === 'zoomat') {
      c.accents.push({ id: uid(), cast: c.cast[0]?.id || '', situation: 'action', effect: 'zoom', start: Number(a1), end: Number(a2), x: 0.5, y: 0.45, intensity: 0.5, label: '' });
    }
    return true;
  }

  /* ================================================================
     2) GENERARE CADRE
     ================================================================ */
  const ASPECTS = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [1080, 1080] };
  const CARD_TYPES = ['hook', 'character', 'situation', 'cta', 'thumbnail', 'storyboard'];
  const cardLabel = (t) => ({
    hook: L('Hook (0–3s)', 'Hook (0–3s)'), character: L('Prezentare personaj', 'Character intro'), situation: L('Callout situație', 'Situation callout'),
    cta: L('End card CTA', 'CTA end card'), thumbnail: 'Thumbnail', storyboard: L('Storyboard din shot-uri', 'Storyboard from shots')
  }[t]);

  function wrap(ctx, text, maxW) {
    const words = String(text || '').split(/\s+/), lines = []; let line = '';
    words.forEach((w) => { const test = line ? line + ' ' + w : w; if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test; });
    if (line) lines.push(line);
    return lines;
  }
  function loadImg(src) { return new Promise((res) => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
  function cover(ctx, img, W, H, fx = 0.5, fy = 0.5) {
    const s = Math.max(W / img.width, H / img.height), w = img.width * s, h = img.height * s;
    ctx.drawImage(img, clamp(W / 2 - w * fx, W - w, 0), clamp(H / 2 - h * fy, H - h, 0), w, h);
  }
  function bgGradient(ctx, W, H) {
    const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#08101f'); g.addColorStop(1, '#16213d'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    [[0.18, 0.2, '#7c9cff'], [0.85, 0.8, '#89f0d5']].forEach(([x, y, col]) => {
      const r = ctx.createRadialGradient(W * x, H * y, 0, W * x, H * y, Math.max(W, H) * 0.55);
      r.addColorStop(0, col + '33'); r.addColorStop(1, col + '00'); ctx.fillStyle = r; ctx.fillRect(0, 0, W, H);
    });
  }
  function uiSketch(ctx, x, y, w, h, seed) {
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = 2;
    ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = 'rgba(124,156,255,.25)'; ctx.fillRect(x, y, w * 0.2, h);
    for (let i = 0; i < 3; i++) { ctx.fillStyle = `rgba(137,240,213,${0.12 + 0.08 * ((seed + i) % 3)})`; ctx.fillRect(x + w * (0.25 + i * 0.25), y + h * 0.1, w * 0.2, h * 0.22); }
    ctx.fillStyle = 'rgba(255,255,255,.08)'; for (let i = 0; i < 4; i++) ctx.fillRect(x + w * 0.25, y + h * (0.42 + i * 0.13), w * 0.7, h * 0.07);
    ctx.restore();
  }

  async function drawCard(type, opts) {
    const [W, H] = ASPECTS[opts.aspect] || ASPECTS['16:9'];
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const img = await loadImg(opts.bg);
    const fx = opts.focus?.x ?? 0.5, fy = opts.focus?.y ?? 0.5;
    if (img && type !== 'storyboard') { cover(ctx, img, W, H, fx, fy); const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(8,16,31,.25)'); g.addColorStop(1, 'rgba(8,16,31,.88)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    else bgGradient(ctx, W, H);
    const S = Math.min(W, H), pad = S * 0.07, serif = 'Fraunces, Georgia, serif', sans = 'Inter, system-ui, sans-serif', mono = '"JetBrains Mono", ui-monospace, monospace';
    const accent = opts.color || '#ffd36c';
    const text = (str, size, font, color, x, y, maxW, lh = 1.12, weight = 700) => {
      ctx.font = `${weight} ${size}px ${font}`; ctx.fillStyle = color; ctx.textBaseline = 'top';
      const lines = wrap(ctx, str, maxW); lines.forEach((l, i) => ctx.fillText(l, x, y + i * size * lh)); return y + lines.length * size * lh;
    };
    const kicker = (str, y) => { ctx.font = `600 ${S * 0.028}px ${mono}`; ctx.fillStyle = accent; ctx.fillText(str.toUpperCase(), pad, y); };
    ctx.textBaseline = 'top';
    if (type === 'hook') {
      ctx.fillStyle = accent; ctx.fillRect(pad, H * 0.58 - S * 0.05, S * 0.12, S * 0.012);
      kicker('HOOK · 0–3s', H * 0.58 - S * 0.03);
      text(opts.title, S * 0.085, serif, '#fff', pad, H * 0.58 + S * 0.03, W - pad * 2);
      if (opts.subtitle) text(opts.subtitle, S * 0.034, sans, '#c9d6f5', pad, H - pad - S * 0.05, W - pad * 2, 1.3, 500);
    } else if (type === 'character') {
      const fxp = W * fx, fyp = H * fy, r = S * 0.16;
      ctx.lineWidth = S * 0.008; ctx.strokeStyle = accent; ctx.beginPath(); ctx.arc(fxp, fyp, r, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(fxp, fyp, r * 1.25, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
      const bh = S * 0.17, by = H - pad - bh;
      ctx.fillStyle = 'rgba(8,16,31,.82)'; ctx.fillRect(pad, by, W * 0.62, bh); ctx.fillStyle = accent; ctx.fillRect(pad, by, S * 0.014, bh);
      text(opts.title, S * 0.06, serif, '#fff', pad + S * 0.04, by + S * 0.025, W * 0.56);
      ctx.font = `600 ${S * 0.03}px ${mono}`; ctx.fillStyle = accent; ctx.fillText((opts.subtitle || '').toUpperCase(), pad + S * 0.04, by + bh - S * 0.055);
    } else if (type === 'situation') {
      const fxp = W * fx, fyp = H * fy;
      ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(fxp, fyp, S * 0.018, 0, Math.PI * 2); ctx.fill();
      const bw = Math.min(W * 0.6, S * 0.75), bx = clamp(fxp + (fxp > W / 2 ? -bw - S * 0.08 : S * 0.08), pad, W - pad - bw), byy = clamp(fyp - S * 0.2, pad, H - pad - S * 0.3);
      ctx.strokeStyle = accent; ctx.lineWidth = S * 0.005; ctx.beginPath(); ctx.moveTo(fxp, fyp); ctx.lineTo(bx + (fxp > W / 2 ? bw : 0), byy + S * 0.08); ctx.stroke();
      ctx.fillStyle = 'rgba(8,16,31,.9)'; ctx.fillRect(bx, byy, bw, S * 0.26); ctx.strokeRect(bx, byy, bw, S * 0.26);
      ctx.font = `600 ${S * 0.026}px ${mono}`; ctx.fillStyle = accent; ctx.fillText((opts.kicker || 'MOMENT').toUpperCase(), bx + S * 0.03, byy + S * 0.03);
      text(opts.title, S * 0.048, serif, '#fff', bx + S * 0.03, byy + S * 0.075, bw - S * 0.06);
    } else if (type === 'cta') {
      kicker(opts.kicker || 'NEXT STEP', H * 0.3);
      const y2 = text(opts.title, S * 0.09, serif, '#fff', pad, H * 0.3 + S * 0.06, W - pad * 2);
      const btnW = Math.min(W - pad * 2, S * 0.62), btnH = S * 0.1;
      ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(pad, y2 + S * 0.05, btnW, btnH, btnH / 2) : ctx.rect(pad, y2 + S * 0.05, btnW, btnH); ctx.fill();
      ctx.font = `700 ${S * 0.036}px ${sans}`; ctx.fillStyle = '#08101f'; ctx.textBaseline = 'middle'; ctx.fillText(opts.subtitle || 'Try it now', pad + S * 0.045, y2 + S * 0.05 + btnH / 2); ctx.textBaseline = 'top';
      if (opts.url) { ctx.font = `500 ${S * 0.03}px ${mono}`; ctx.fillStyle = '#9eb0d8'; ctx.fillText(opts.url.replace(/^https?:\/\//, '').slice(0, 48), pad, H - pad - S * 0.04); }
    } else if (type === 'thumbnail') {
      ctx.font = `900 ${S * 0.15}px ${sans}`; ctx.lineJoin = 'round';
      const lines = wrap(ctx, String(opts.title || '').replace(/[.,;:!?„”"«»]/g, '').toUpperCase().split(/\s+/).slice(0, 4).join(' '), W - pad * 2);
      lines.forEach((l, i) => { const y = H - pad - (lines.length - i) * S * 0.16; ctx.lineWidth = S * 0.025; ctx.strokeStyle = '#08101f'; ctx.strokeText(l, pad, y); ctx.fillStyle = i === lines.length - 1 ? accent : '#fff'; ctx.fillText(l, pad, y); });
    } else if (type === 'storyboard') {
      const n = opts.index ?? 0, shot = opts.shot || {};
      bgGradient(ctx, W, H);
      uiSketch(ctx, pad, pad + S * 0.09, W - pad * 2, H * 0.5, n);
      ctx.font = `600 ${S * 0.03}px ${mono}`; ctx.fillStyle = accent; ctx.fillText(`SHOT ${n + 1} · ${shot.time || ''}`, pad, pad);
      const y = text(shot.action || '', S * 0.05, serif, '#fff', pad, pad + S * 0.13 + H * 0.5, W - pad * 2);
      text(shot.purpose || '', S * 0.032, sans, '#9eb0d8', pad, y + S * 0.02, W - pad * 2, 1.3, 500);
      if (opts.accent) { const ax = pad + (W - pad * 2) * opts.accent.x, ay = pad + S * 0.09 + H * 0.5 * opts.accent.y; ctx.strokeStyle = accent; ctx.lineWidth = S * 0.006; ctx.beginPath(); ctx.arc(ax, ay, S * 0.06, 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.font = `500 ${S * 0.02}px ${mono}`; ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.textBaseline = 'bottom'; ctx.fillText(opts.brand || '', W - pad - ctx.measureText(opts.brand || '').width, H - S * 0.025);
    return cv.toDataURL('image/jpeg', 0.9);
  }

  async function smartFrames(clip, count, onProgress) {
    const a = mem.analysis[clip.id];
    const src = videoSrc(clip);
    if (!src || !a?.samples?.length) return [];
    const v = await loadVideo(src);
    const mx = (k) => Math.max(...a.samples.map((s) => s[k])) || 1;
    const sM = mx('sharp'), cM = mx('contrast');
    const bounds = [0, ...a.cuts, a.duration];
    let cands = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const seg = a.samples.filter((s) => s.t >= bounds[i] && s.t < bounds[i + 1] && s.luma > 30 && s.luma < 225);
      if (!seg.length) continue;
      const best = seg.reduce((b, s) => { const sc = 0.6 * s.sharp / sM + 0.4 * s.contrast / cM; return sc > b.sc ? { s, sc } : b; }, { s: null, sc: -1 });
      cands.push({ t: best.s.t, sc: best.sc, reason: i ? L('cel mai clar cadru după tăietură', 'sharpest frame after a cut') : L('cel mai clar cadru din deschidere', 'sharpest opening frame') });
    }
    if (cands.length < count) {
      a.samples.forEach((s) => cands.push({ t: s.t, sc: (0.6 * s.sharp / sM + 0.4 * s.contrast / cM) * 0.9, reason: L('claritate + contrast ridicate', 'high sharpness + contrast') }));
    }
    cands.sort((x, y) => y.sc - x.sc);
    const minGap = a.duration / (count * 2.2), chosen = [];
    for (const cnd of cands) { if (chosen.length >= count) break; if (chosen.every((c) => Math.abs(c.t - cnd.t) > minGap)) chosen.push(cnd); }
    chosen.sort((x, y) => x.t - y.t);
    const out = [];
    for (let i = 0; i < chosen.length; i++) {
      await seek(v, chosen[i].t);
      const { c } = grab(v, 640);
      out.push({ id: uid(), kind: 'smart', label: fmt(chosen[i].t), t: chosen[i].t, note: chosen[i].reason, image: c.toDataURL('image/jpeg', 0.86) });
      onProgress?.((i + 1) / chosen.length);
    }
    v.removeAttribute('src'); v.load();
    return out;
  }

  function framePrompts(clip) {
    const c = creative(clip), hero = c.cast[0], mood = MOODS[c.music.mood];
    const style = clip.demoStyleLabel || clip.demoStyle || 'clean SaaS';
    return (clip.shots || []).map((s, i) => {
      const acc = c.accents.find((a) => a.start <= shotStarts(clip)[i] + 0.5 && a.end >= shotStarts(clip)[i]);
      return `${i === 0 ? 'Opening hook frame' : i === clip.shots.length - 1 ? 'Final payoff frame' : 'Story beat ' + (i + 1)} for "${clip.shortTitle}": ${s.action} Focus on ${hero ? hero.name : 'the main subject'}${acc ? ', ' + SITUATIONS[acc.situation]?.en.toLowerCase() + ' moment' : ''}. ${style} aesthetic, deep navy background with cyan and amber accents, ${mood.light}, cinematic composition, rule of thirds, shallow depth of field, 16:9, no text, no logos.`;
    });
  }

  /* ================================================================
     3) ACCENTE PERSONAJE + SITUAȚII
     ================================================================ */
  const SITUATIONS = {
    hook: { ro: 'Hook / deschidere', en: 'Hook / opener', effect: 'zoom', icon: '⚡' },
    reveal: { ro: 'Dezvăluire', en: 'Reveal', effect: 'spotlight', icon: '✨' },
    problem: { ro: 'Problemă / conflict', en: 'Problem / conflict', effect: 'colorpop', icon: '⚠️' },
    action: { ro: 'Acțiune', en: 'Action', effect: 'slowmo', icon: '🏃' },
    emotion: { ro: 'Emoție / reacție', en: 'Emotion / reaction', effect: 'zoom', icon: '💛' },
    detail: { ro: 'Detaliu important', en: 'Key detail', effect: 'ring', icon: '🔍' },
    payoff: { ro: 'Payoff / wow', en: 'Payoff / wow', effect: 'freeze', icon: '🏆' },
    cta: { ro: 'CTA', en: 'CTA', effect: 'label', icon: '👉' }
  };
  const EFFECTS = {
    zoom: { ro: 'Punch-in zoom', en: 'Punch-in zoom' }, spotlight: { ro: 'Spotlight', en: 'Spotlight' },
    slowmo: { ro: 'Slow-motion 0.5×', en: 'Slow-motion 0.5×' }, freeze: { ro: 'Freeze frame + etichetă', en: 'Freeze frame + label' },
    label: { ro: 'Etichetă callout', en: 'Callout label' }, ring: { ro: 'Inel de evidențiere', en: 'Highlight ring' },
    colorpop: { ro: 'Color pop (restul gri)', en: 'Color pop (rest grey)' }
  };
  const ROLES = { hero: ['Protagonist', 'Protagonist'], support: ['Secundar', 'Supporting'], product: ['Produs / obiect', 'Product / object'], ui: ['Element UI', 'UI element'], rival: ['Antagonist / problemă', 'Antagonist / problem'] };

  function autoAccents(clip) {
    const c = creative(clip), a = mem.analysis[clip.id];
    const hero = c.cast[0]?.id || '', total = timelineLen(clip);
    const add = (situation, start, end, extra = {}) => { if (!c.accents.some((x) => Math.abs(x.start - start) < 0.6)) c.accents.push({ id: uid(), cast: hero, situation, effect: SITUATIONS[situation].effect, start: +start.toFixed(2), end: +end.toFixed(2), x: 0.5, y: 0.45, intensity: 0.6, label: '', ...extra }); };
    add('hook', 0, Math.min(2.5, total));
    if (a?.samples?.length) {
      a.cuts.slice(0, 2).forEach((t) => add('reveal', t, Math.min(t + 1.6, a.duration)));
      const peak = a.samples.slice(1).reduce((b, s) => (s.motion > b.motion ? s : b), { motion: -1 });
      if (peak.t) add('action', Math.max(0, peak.t - 0.6), Math.min(a.duration, peak.t + 0.8));
    } else {
      const st = shotStarts(clip);
      (clip.shots || []).forEach((s, i) => {
        const txt = (s.purpose + ' ' + s.action).toLowerCase();
        if (i && /depth|detail|detal|open|deschide/.test(txt)) add('detail', st[i] + 0.4, st[i] + 2.2, { label: s.purpose || '' });
        else if (i && /conflict|warning|alert|problem/.test(txt)) add('problem', st[i] + 0.3, st[i] + 2);
      });
    }
    add('payoff', Math.max(0, total - 2.6), total, { label: L('Rezultatul', 'The result') });
    c.accents.sort((x, y) => x.start - y.start);
  }

  function drawStage(canvas, img, accent, p, cast) {
    const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    ctx.save(); ctx.clearRect(0, 0, W, H);
    const drawBase = (filter) => { ctx.filter = filter || 'none'; if (img) cover(ctx, img, W, H); else { bgGradient(ctx, W, H); uiSketch(ctx, W * 0.08, H * 0.12, W * 0.84, H * 0.76, 1); } ctx.filter = 'none'; };
    if (!accent) { drawBase(); ctx.restore(); return; }
    const fx = W * accent.x, fy = H * accent.y, k = accent.intensity ?? 0.6, col = cast?.color || '#ffd36c';
    const ease = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
    if (accent.effect === 'zoom') { const z = 1 + 0.45 * k * ease(p * 1.6); ctx.translate(fx, fy); ctx.scale(z, z); ctx.translate(-fx, -fy); drawBase(); }
    else if (accent.effect === 'colorpop') { drawBase('grayscale(1)'); ctx.save(); ctx.beginPath(); ctx.arc(fx, fy, Math.min(W, H) * (0.18 + 0.12 * k), 0, Math.PI * 2); ctx.clip(); drawBase('saturate(1.8)'); ctx.restore(); }
    else if (accent.effect === 'freeze') { drawBase(p > 0.15 ? 'saturate(.6) contrast(1.1)' : 'none'); if (p < 0.12) { ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - p / 0.12)})`; ctx.fillRect(0, 0, W, H); } }
    else if (accent.effect === 'slowmo') { ctx.globalAlpha = 0.45; ctx.translate(-8 * Math.sin(p * 6), 0); drawBase(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; drawBase(); }
    else drawBase();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (accent.effect === 'spotlight') { const r = ctx.createRadialGradient(fx, fy, Math.min(W, H) * (0.12 + 0.1 * (1 - k)), fx, fy, Math.max(W, H) * 0.7); r.addColorStop(0, 'rgba(0,0,0,0)'); r.addColorStop(1, `rgba(0,0,0,${0.55 + 0.35 * k * ease(p * 2)})`); ctx.fillStyle = r; ctx.fillRect(0, 0, W, H); }
    if (accent.effect === 'ring' || accent.effect === 'zoom') { ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.globalAlpha = accent.effect === 'ring' ? 1 : 0.5; const rr = Math.min(W, H) * (0.1 + 0.03 * Math.sin(p * Math.PI * 4)); ctx.beginPath(); ctx.arc(fx, fy, rr, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1; }
    if (accent.effect === 'slowmo') { ctx.font = '700 18px "JetBrains Mono", monospace'; ctx.fillStyle = col; ctx.fillText('0.5×', W - 64, 30); }
    const label = accent.label || (accent.effect === 'label' || accent.effect === 'freeze' ? (cast?.name || '') : '');
    if (label && (accent.effect === 'label' || accent.effect === 'freeze' || accent.effect === 'ring')) {
      ctx.font = '700 17px Inter, system-ui, sans-serif'; const tw = ctx.measureText(label).width + 26, bx = clamp(fx - tw / 2, 8, W - tw - 8), by = clamp(fy + Math.min(W, H) * 0.13, 8, H - 40);
      ctx.globalAlpha = ease(p * 3); ctx.fillStyle = 'rgba(8,16,31,.86)'; ctx.fillRect(bx, by, tw, 32); ctx.fillStyle = col; ctx.fillRect(bx, by, 4, 32); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(label, bx + 14, by + 16); ctx.globalAlpha = 1;
    }
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(fx, fy, 5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  async function stageImageFor(clip, t) {
    const key = clip.id + '@' + Math.round(t * 4);
    if (mem.stageImg[key]) return mem.stageImg[key];
    const src = videoSrc(clip);
    if (!src) return null;
    try { const v = await loadVideo(src); await seek(v, t); const { c } = grab(v, 640); c.getContext('2d').getImageData(0, 0, 1, 1); const img = await loadImg(c.toDataURL('image/jpeg', 0.85)); v.removeAttribute('src'); v.load(); mem.stageImg[key] = img; return img; }
    catch { return null; }
  }

  function ffEsc(s) { return String(s || '').replace(/[\\':,%\[\]]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function accentsScript(clip) {
    const c = creative(clip), [W, H] = String((typeof formatConfig === 'function' ? formatConfig().outputResolution : '') || '1280x720').split('x').map(Number);
    const castOf = (id) => c.cast.find((x) => x.id === id);
    const zooms = c.accents.filter((a) => a.effect === 'zoom');
    const f = [];
    if (zooms.length) {
      const nest = (fn, fallback) => zooms.reduceRight((acc, a) => `if(between(it,${a.start},${a.end}),${fn(a)},${acc})`, fallback);
      f.push(`zoompan=z='${nest((a) => `1+${(0.45 * a.intensity).toFixed(2)}*min(1,(it-${a.start})/0.45)`, '1')}':x='${nest((a) => `(iw-iw/zoom)*${a.x.toFixed(3)}`, '0')}':y='${nest((a) => `(ih-ih/zoom)*${a.y.toFixed(3)}`, '0')}':d=1:s=${W}x${H}:fps=30`);
    }
    c.accents.forEach((a) => {
      const en = `enable='between(t,${a.start},${a.end})'`, col = (castOf(a.cast)?.color || '#ffd36c').replace('#', '0x');
      if (a.effect === 'spotlight') f.push(`vignette=angle=${(0.5 + 0.6 * a.intensity).toFixed(2)}:x0=w*${a.x.toFixed(3)}:y0=h*${a.y.toFixed(3)}:${en}`);
      if (a.effect === 'colorpop') f.push(`eq=saturation=${(1.3 + 0.6 * a.intensity).toFixed(2)}:contrast=1.08:${en}`);
      if (a.effect === 'ring') f.push(`drawbox=x=iw*${a.x.toFixed(3)}-ih*0.1:y=ih*${a.y.toFixed(3)}-ih*0.1:w=ih*0.2:h=ih*0.2:color=${col}@0.9:t=6:${en}`);
      const lbl = a.label || ((a.effect === 'label' || a.effect === 'freeze') ? castOf(a.cast)?.name : '');
      if (lbl && a.effect !== 'freeze') f.push(`drawtext=text='${ffEsc(lbl)}':fontcolor=white:fontsize=h/20:box=1:boxcolor=0x08101f@0.8:boxborderw=16:x=w*${a.x.toFixed(3)}-text_w/2:y=h*${a.y.toFixed(3)}+h*0.12:${en}`);
    });
    const lines = ['#!/usr/bin/env bash', '# Accente pe personaje & situații — generat de Link Video Editor Studio', '# Utilizare: bash accents.sh input.mp4', 'set -e', 'IN="${1:-input.mp4}"', ''];
    lines.push('# 1) Zoom, spotlight, inele, etichete, color pop (un singur pas)');
    lines.push(f.length ? `ffmpeg -y -i "$IN" -vf "${f.join(',')}" -c:a copy step1_accents.mp4` : 'cp "$IN" step1_accents.mp4');
    let cur = 'step1_accents.mp4', step = 2;
    c.accents.filter((a) => a.effect === 'slowmo' || a.effect === 'freeze').sort((x, y) => y.start - x.start).forEach((a) => {
      const out = `step${step}_${a.effect}.mp4`;
      if (a.effect === 'slowmo') lines.push('', `# ${step}) Slow-motion 0.5× ${a.start}s–${a.end}s (doar video)`, `ffmpeg -y -i ${cur} -filter_complex "[0:v]trim=0:${a.start},setpts=PTS-STARTPTS[a];[0:v]trim=${a.start}:${a.end},setpts=2*(PTS-STARTPTS)[b];[0:v]trim=start=${a.end},setpts=PTS-STARTPTS[c];[a][b][c]concat=n=3:v=1:a=0[v]" -map "[v]" -an ${out}`);
      else { const lbl = ffEsc(a.label || castOf(a.cast)?.name || ''); lines.push('', `# ${step}) Freeze frame la ${a.start}s timp de 1.5s`, `ffmpeg -y -i ${cur} -filter_complex "[0:v]trim=0:${a.start},setpts=PTS-STARTPTS[a];[0:v]trim=start=${a.start}:duration=0.04,setpts=PTS-STARTPTS,loop=loop=45:size=1:start=0,setpts=N/30/TB${lbl ? `,drawtext=text='${lbl}':fontcolor=white:fontsize=h/16:box=1:boxcolor=0x08101f@0.8:boxborderw=18:x=(w-text_w)/2:y=h*0.78` : ''}[f];[0:v]trim=start=${a.start},setpts=PTS-STARTPTS[c];[a][f][c]concat=n=3:v=1:a=0[v]" -map "[v]" -an ${out}`); }
      cur = out; step++;
    });
    lines.push('', `cp ${cur} final_accents.mp4`, 'echo "Gata: final_accents.mp4 — verifică pe câteva secunde înainte de exportul final."');
    return lines.join('\n');
  }

  /* ================================================================
     4) MUZICĂ FREE — generator local + biblioteci + sync
     ================================================================ */
  const MOODS = {
    corporate: { ro: 'Corporate optimist', en: 'Upbeat corporate', bpm: 112, prog: [[0, 'maj'], [7, 'maj'], [9, 'min'], [5, 'maj']], drums: 'four', pad: 'triangle', arp: 8, bass: 'sine', light: 'bright soft daylight', tags: ['corporate', 'upbeat', 'technology'] },
    lofi: { ro: 'Lo-fi chill', en: 'Lo-fi chill', bpm: 82, prog: [[2, 'min7'], [7, 'dom7'], [0, 'maj7'], [9, 'min7']], drums: 'boom', pad: 'sine', arp: 0, bass: 'sine', lp: 1600, light: 'warm cozy lamp light', tags: ['lofi', 'chill', 'relaxing'] },
    cinematic: { ro: 'Cinematic epic', en: 'Cinematic epic', bpm: 90, prog: [[0, 'min'], [8, 'maj'], [3, 'maj'], [10, 'maj']], drums: 'toms', pad: 'sawtooth', arp: 4, bass: 'sawtooth', lp: 2200, light: 'dramatic rim light', tags: ['cinematic', 'epic', 'trailer'] },
    electronic: { ro: 'Electronic energic', en: 'Energetic electronic', bpm: 124, prog: [[0, 'min'], [8, 'maj'], [10, 'maj'], [7, 'min']], drums: 'four', pad: 'sawtooth', arp: 16, bass: 'sawtooth', lp: 3200, light: 'neon glow', tags: ['electronic', 'energetic', 'edm'] },
    ambient: { ro: 'Ambient minimal', en: 'Minimal ambient', bpm: 70, prog: [[0, 'maj7'], [5, 'maj7'], [9, 'min7'], [7, 'maj']], drums: 'none', pad: 'sine', arp: 2, bass: 'sine', light: 'soft diffused light', tags: ['ambient', 'calm', 'minimal'] },
    playful: { ro: 'Jucăuș', en: 'Playful', bpm: 118, prog: [[0, 'maj'], [5, 'maj'], [7, 'maj'], [0, 'maj']], drums: 'clap', pad: 'triangle', arp: 8, arpWave: 'square', bass: 'triangle', light: 'colorful playful light', tags: ['happy', 'kids', 'playful'] }
  };
  const moodLabel = (m) => L(MOODS[m]?.ro, MOODS[m]?.en) || m;
  const KEYS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9 };
  const CHORD = { maj: [0, 4, 7], min: [0, 3, 7], maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], dom7: [0, 4, 7, 10] };
  const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function guessMood(clip) {
    const s = [clip?.demoStyle, clip?.demoStyleLabel, clip?.objective, clip?.message, clip?.shortTitle].join(' ').toLowerCase();
    if (/cinema|epic|film|trailer|drama/.test(s)) return 'cinematic';
    if (/game|joc|arcade|gaming|energ|tiktok|reel|social|neon/.test(s)) return 'electronic';
    if (/kid|copii|fun|playful|jucă|amuz/.test(s)) return 'playful';
    if (/lofi|lo-fi|chill|cozy|portofoliu|portfolio/.test(s)) return 'lofi';
    if (/calm|ambient|minimal|relax|medit/.test(s)) return 'ambient';
    return 'corporate';
  }
  function musicBpm(clip) {
    return mem.track[clip.id]?.bpm || mem.music[clip.id]?.bpm || 0;
  }

  function renderSong(ctx, o) {
    const mood = MOODS[o.mood], bpm = o.bpm, beat = 60 / bpm, bar = beat * 4, T = o.duration, t0 = o.t0 || 0, root = 48 + (KEYS[o.key] ?? 0);
    const energy = o.energy ?? 0.7;
    const master = ctx.createGain(); master.gain.value = 0;
    master.gain.setValueAtTime(0, t0); master.gain.linearRampToValueAtTime(0.8, t0 + Math.min(1.2, T * 0.1));
    master.gain.setValueAtTime(0.8, t0 + Math.max(0.1, T - 2.2)); master.gain.linearRampToValueAtTime(0, t0 + T);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = mood.lp || 9000;
    master.connect(lp).connect(comp).connect(ctx.destination);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate); const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const tone = (freq, t, dur, type, vol, att = 0.01, filt) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = type; osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + att); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let node = osc.connect(g); if (filt) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filt; node = g.connect(f); }
      node.connect(master); osc.start(t); osc.stop(t + dur + 0.05);
    };
    const kick = (t, v = 0.9) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4); o.connect(g).connect(master); o.start(t); o.stop(t + 0.45); };
    const hiss = (t, dur, hp, v) => { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noise; f.type = 'highpass'; f.frequency.value = hp; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + dur + 0.02); };
    const snare = (t, v = 0.35) => { hiss(t, 0.18, 1400, v); tone(190, t, 0.1, 'triangle', v * 0.6); };
    const hat = (t, v = 0.12) => hiss(t, 0.045, 7500, v);
    const bars = Math.ceil(T / bar);
    for (let b = 0; b < bars; b++) {
      const tb = t0 + b * bar; if (tb >= t0 + T) break;
      const [deg, q] = mood.prog[b % mood.prog.length], chordRoot = root + deg;
      const notes = CHORD[q].map((n) => chordRoot + 12 + n);
      const isIntro = b < 1 && bars > 4, isBuild = b >= Math.floor(bars * 0.7) && b < bars - 1;
      notes.forEach((n) => tone(midiHz(n), tb, bar * 0.98, mood.pad, 0.05 + 0.03 * energy, 0.35, mood.pad === 'sawtooth' ? 1400 : 0));
      if (!isIntro) {
        const pattern = mood.drums === 'four' ? [0, 2] : [0];
        for (let s = 0; s < 4; s++) {
          const t = tb + s * beat;
          tone(midiHz(chordRoot - (mood.bass === 'sawtooth' ? 0 : 0)), t, beat * (mood.drums === 'four' ? 0.45 : 0.9), mood.bass, 0.16 * energy + 0.05, 0.01, mood.bass === 'sawtooth' ? 380 : 0);
          if (mood.drums === 'four') { kick(t, 0.75 + 0.2 * energy); if (s % 2) snare(t, 0.25 + 0.15 * energy); hat(t + beat / 2, 0.1 + (isBuild ? 0.06 : 0)); }
          else if (mood.drums === 'boom') { if (s === 0 || s === 2.5) kick(t, 0.7); if (s === 1 || s === 3) snare(t + beat * 0.03, 0.22); hat(t + beat * 0.55, 0.07); }
          else if (mood.drums === 'toms') { if (s === 0) { kick(t, 0.9); tone(90, t, 0.6, 'sine', 0.3); } if (isBuild) tone(130 - s * 12, t + beat / 2, 0.3, 'sine', 0.25); }
          else if (mood.drums === 'clap') { if (s % 2 === 0) kick(t, 0.6); else { snare(t, 0.3); hiss(t + 0.012, 0.1, 1800, 0.18); } }
          void pattern;
        }
        if (mood.drums === 'boom') kick(tb + beat * 2.5, 0.55);
        const steps = mood.arp * (isBuild ? 1 : 1);
        if (steps) {
          const stepDur = bar / steps;
          for (let s = 0; s < steps; s++) { if (!isBuild && energy < 0.5 && s % 2) continue; tone(midiHz(notes[s % notes.length] + 12), tb + s * stepDur, stepDur * 0.9, mood.arpWave || 'triangle', 0.045 + 0.03 * energy, 0.005); }
        }
      }
    }
    // „ding” de payoff pe ultimul downbeat
    const endBar = t0 + Math.max(0, (bars - 1) * bar); tone(midiHz(root + 24), endBar, 2.2, 'sine', 0.12, 0.005); tone(midiHz(root + 31), endBar, 2.2, 'sine', 0.07, 0.005);
    return master;
  }

  async function renderSongBuffer(o) {
    const sr = 44100, ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, Math.ceil(sr * o.duration), sr);
    renderSong(ctx, { ...o, t0: 0 });
    return ctx.startRendering();
  }
  function wavBlob(buf) {
    const ch = buf.numberOfChannels, len = buf.length, data = new DataView(new ArrayBuffer(44 + len * ch * 2));
    const w = (o, s) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); data.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true);
    data.setUint32(24, buf.sampleRate, true); data.setUint32(28, buf.sampleRate * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true); w(36, 'data'); data.setUint32(40, len * ch * 2, true);
    const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i)); let off = 44;
    for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { const s = clamp(chans[c][i], -1, 1); data.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true); off += 2; }
    return new Blob([data], { type: 'audio/wav' });
  }

  async function analyzeTrack(file) {
    const audio = await decode(await file.arrayBuffer());
    const sr = audio.sampleRate, ch = audio.getChannelData(0), maxN = Math.min(ch.length, sr * 90), hop = 512;
    const env = [];
    for (let i = 0; i + hop < maxN; i += hop) { let s = 0; for (let k = i; k < i + hop; k++) s += ch[k] * ch[k]; env.push(Math.sqrt(s / hop)); }
    const onset = env.map((e, i) => Math.max(0, e - (env[i - 1] || 0)));
    const fps = sr / hop; let best = { bpm: 0, score: -1 };
    for (let bpm = 70; bpm <= 170; bpm++) {
      const lag = Math.round((60 / bpm) * fps); let sc = 0;
      for (let i = lag; i < onset.length; i++) sc += onset[i] * onset[i - lag];
      if (sc > best.score) best = { bpm, score: sc };
    }
    const win = Math.round(fps * 2), energy = [];
    for (let i = 0; i + win < env.length; i += Math.round(fps / 2)) energy.push({ t: i / fps, e: env.slice(i, i + win).reduce((a, b) => a + b, 0) });
    const peak = energy.reduce((b, x) => (x.e > b.e ? x : b), { e: -1, t: 0 });
    return { bpm: best.bpm, duration: audio.duration, drop: peak.t };
  }

  function snapToBeats(clip) {
    const bpm = musicBpm(clip) || MOODS[creative(clip).music.mood].bpm, beat = 60 / bpm;
    const starts = shotStarts(clip), d = shotDurations(clip), total = d.reduce((a, b) => a + b, 0);
    const bounds = [...starts.slice(1), total].map((s, i, arr) => (i === arr.length - 1 ? s : Math.max(beat, Math.round(s / beat) * beat)));
    let prev = 0; retime(clip, bounds.map((b) => { const x = Math.max(beat, b - prev); prev += x; return x; }));
  }

  const LIBRARIES = [
    { name: 'Pixabay Music', url: (q) => `https://pixabay.com/music/search/${encodeURIComponent(q)}/`, lic: L('Licența Pixabay — fără atribuire obligatorie', 'Pixabay License — no attribution required'), tag: 'no-attr' },
    { name: 'YouTube Audio Library', url: () => 'https://studio.youtube.com/channel/UC/music', lic: L('Gratuit pentru YouTube; unele piese cer atribuire', 'Free for YouTube; some tracks need attribution'), tag: 'mixed' },
    { name: 'Free Music Archive', url: (q) => `https://freemusicarchive.org/search?quicksearch=${encodeURIComponent(q)}`, lic: L('Creative Commons — licența diferă pe piesă', 'Creative Commons — license varies per track'), tag: 'mixed' },
    { name: 'Incompetech (Kevin MacLeod)', url: () => 'https://incompetech.com/music/royalty-free/music.html', lic: 'CC BY 4.0 — ' + L('atribuire obligatorie', 'attribution required'), tag: 'attr' },
    { name: 'Mixkit', url: () => 'https://mixkit.co/free-stock-music/', lic: L('Licența Mixkit — gratuit, fără cont', 'Mixkit License — free, no account'), tag: 'no-attr' },
    { name: 'Musopen', url: () => 'https://musopen.org/music/', lic: L('Muzică clasică, multe înregistrări în domeniul public', 'Classical, many recordings in the public domain'), tag: 'mixed' },
    { name: 'ccMixter', url: () => 'https://ccmixter.org/', lic: L('Creative Commons — verifică varianta (BY / BY-NC)', 'Creative Commons — check variant (BY / BY-NC)'), tag: 'attr' },
    { name: 'Chosic', url: () => 'https://www.chosic.com/free-music/all/', lic: L('Agregator CC / royalty-free — licența e pe fiecare pagină', 'CC / royalty-free aggregator — license on each page'), tag: 'mixed' }
  ];

  /* ================================================================
     AI (opțional, modul „AI real” al aplicației)
     ================================================================ */
  async function askClaude(clip) {
    const a = mem.analysis[clip.id], c = creative(clip);
    const payload = {
      title: clip.shortTitle, objective: clip.objective, message: clip.message, duration: clip.duration, sourceMode: clip.sourceMode,
      shots: (clip.shots || []).map(({ time, action, purpose }) => ({ time, action, purpose })),
      cast: c.cast.map(({ name, role, note }) => ({ name, role, note })),
      accents: c.accents.map(({ situation, effect, start, end }) => ({ situation, effect, start, end })),
      metrics: a?.samples?.length ? { duration: a.duration, cuts: a.cuts.map((x) => +x.toFixed(1)), avgLuma: +(a.samples.reduce((x, s) => x + s.luma, 0) / a.samples.length).toFixed(1), staticRatio: +(a.samples.filter((s) => s.motion < 1.5).length / a.samples.length).toFixed(2), audio: a.audio ? { meanDb: +a.audio.meanDb.toFixed(1), silences: a.audio.silences } : null } : null,
      musicMood: c.music.mood
    };
    const prompt = `You are a senior video editor and creative director. Language for all text: ${state.lang === 'ro' ? 'Romanian' : 'English'}. Analyse this short video plan and return ONLY JSON: {"suggestions":[{"sev":"high|med|low","cat":"ritm|poveste|imagine|audio|format|accesibilitate","title":"","detail":"","time":0}],"framePrompts":["one image-generation prompt per shot, English, no text in image"],"accents":[{"situation":"hook|reveal|problem|action|emotion|detail|payoff|cta","effect":"zoom|spotlight|slowmo|freeze|label|ring|colorpop","start":0,"end":0,"label":""}],"music":{"mood":"corporate|lofi|cinematic|electronic|ambient|playful","why":""}}. Max 8 suggestions, concrete and specific to this plan. Payload: ${JSON.stringify(payload)}`;
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': state.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: state.aiModel || 'claude-sonnet-4-6', max_tokens: 2400, messages: [{ role: 'user', content: prompt }] })
    });
    if (!res.ok) throw new Error('API ' + res.status);
    const data = await res.json();
    const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    c.aiSuggestions = (j.suggestions || []).slice(0, 8).map((s) => ({ id: 'ai-' + uid(), sev: ['high', 'med', 'low'].includes(s.sev) ? s.sev : 'med', cat: s.cat || 'poveste', title: String(s.title || ''), detail: String(s.detail || ''), time: Number.isFinite(+s.time) ? +s.time : undefined }));
    c.framePrompts = (j.framePrompts || []).map(String);
    (j.accents || []).forEach((x) => { if (SITUATIONS[x.situation] && EFFECTS[x.effect] && Number.isFinite(+x.start)) c.accents.push({ id: uid(), cast: c.cast[0]?.id || '', situation: x.situation, effect: x.effect, start: +x.start, end: Math.max(+x.start + 0.5, +x.end || +x.start + 1.5), x: 0.5, y: 0.45, intensity: 0.6, label: String(x.label || '') }); });
    if (MOODS[j.music?.mood]) { c.music.mood = j.music.mood; c.music.why = String(j.music.why || ''); }
  }

  /* ================================================================
     UI
     ================================================================ */
  function ensureView() {
    const tabs = document.querySelector('.pane .tabs:last-child');
    if (tabs && !tabs.querySelector('[data-view="creative"]')) {
      const btn = document.createElement('button');
      btn.className = 'tab cd-tab'; btn.dataset.view = 'creative'; btn.type = 'button';
      tabs.insertBefore(btn, tabs.children[1] || null);
    }
    const tb = tabs?.querySelector('[data-view="creative"]'); if (tb) tb.textContent = L('🎬 Regie creativă', '🎬 Creative direction');
    const anchor = document.getElementById('view-timeline');
    if (anchor && !document.getElementById('view-creative')) {
      const block = document.createElement('div');
      block.id = 'view-creative'; block.className = 'view-block hidden';
      block.innerHTML = '<div id="cdRoot" class="cd-root"></div>';
      anchor.insertAdjacentElement('afterend', block);
    }
  }

  const SUBS = () => [
    ['suggest', L('💡 Sugestii', '💡 Suggestions')], ['frames', L('🖼️ Cadre', '🖼️ Frames')],
    ['accents', L('🎯 Accente', '🎯 Accents')], ['music', L('🎵 Muzică free', '🎵 Free music')]
  ];

  function render() {
    ensureView();
    const root = document.getElementById('cdRoot'); if (!root) return;
    const clip = getClip();
    if (!clip) { root.innerHTML = `<div class="preview-note">${L('Generează sau selectează un clip ca să deschizi regia creativă.', 'Generate or select a clip to open creative direction.')}</div>`; return; }
    creative(clip);
    root.innerHTML = `
      <div class="cd-head">
        <div><h4>${L('Regie creativă', 'Creative direction')} · ${esc(clip.shortTitle || '')}</h4>
        <p class="hint">${L('Analiză reală a cadrelor și sunetului, cadre generate, accente pe personaje și muzică fără drepturi — totul local, în browser.', 'Real frame + audio analysis, generated frames, character accents and royalty-free music — all local, in the browser.')}</p></div>
        <div class="cd-head-actions">
          ${state.mode === 'real' ? `<button class="btn btn-primary cd-inline" data-cd="ai" type="button">✨ ${L('Rafinează cu Claude', 'Refine with Claude')}</button>` : ''}
          <button class="btn btn-secondary cd-inline" data-cd="zip" type="button">⬇️ ${L('Pachet regie (ZIP)', 'Direction pack (ZIP)')}</button>
        </div>
      </div>
      <div class="cd-subnav" role="tablist" aria-label="${L('Secțiuni regie', 'Direction sections')}">
        ${SUBS().map(([k, lbl]) => `<button type="button" role="tab" class="cd-subtab${mem.sub === k ? ' active' : ''}" aria-selected="${mem.sub === k}" data-cd-sub="${k}">${lbl}</button>`).join('')}
      </div>
      <p class="cd-status" id="cdStatus" role="status" aria-live="polite"></p>
      <div id="cdPanel"></div>`;
    ({ suggest: renderSuggest, frames: renderFrames, accents: renderAccents, music: renderMusic })[mem.sub](clip, document.getElementById('cdPanel'));
  }
  const status = (msg) => { const el = document.getElementById('cdStatus'); if (el) el.textContent = msg; };
  const progress = (label) => (p) => status(`${label} ${Math.round(p * 100)}%`);

  /* ---- 1 UI */
  function renderSuggest(clip, el) {
    const a = mem.analysis[clip.id], list = buildSuggestions(clip, a), score = qualityScore(list);
    const cats = [...new Set(list.map((s) => s.cat))];
    const srcNote = !a ? L('Doar plan analizat. Rulează analiza pentru cadre + audio.', 'Plan only. Run analysis for frames + audio.')
      : a.source === 'cors' ? L('Serverul video blochează citirea pixelilor (CORS) — am analizat doar planul. Atașează fișierul local pentru analiză completă.', 'The video host blocks pixel access (CORS) — plan only. Upload the file for full analysis.')
      : a.source === 'unreachable' ? L('Videoul nu a putut fi încărcat.', 'The video could not be loaded.')
      : a.source === 'plan' ? L('Sursă pagină web: sugestii pe baza planului de shot-uri.', 'Web page source: suggestions based on the shot plan.')
      : L(`${a.samples.length} cadre analizate · ${a.cuts.length} tăieturi detectate${a.audio ? ' · audio analizat' : ''}`, `${a.samples.length} frames analysed · ${a.cuts.length} cuts found${a.audio ? ' · audio analysed' : ''}`);
    const grade = list.filter((s) => s.ff && !s.ff.startsWith('setpts')).map((s) => s.ff), agrade = list.filter((s) => s.aff).map((s) => s.aff);
    el.innerHTML = `
      <div class="cd-score-row">
        <div class="cd-score" style="--p:${score}"><span>${score}</span><small>${L('scor', 'score')}</small></div>
        <div class="cd-score-meta">
          <strong>${score >= 85 ? L('Gata de publicat', 'Ready to publish') : score >= 65 ? L('Aproape — câteva ajustări', 'Close — a few tweaks') : L('Merită lucrat', 'Worth reworking')}</strong>
          <p class="hint">${esc(srcNote)}</p>
          <div class="cd-row">
            ${videoSrc(clip) ? `<button class="btn btn-primary cd-inline" data-cd="analyze" type="button">🔬 ${a ? L('Reanalizează', 'Re-analyse') : L('Analizează video', 'Analyse video')}</button>` : ''}
            ${list.some((s) => s.apply) ? `<button class="btn btn-secondary cd-inline" data-cd="applyall" type="button">⚡ ${L('Aplică toate corecțiile automate', 'Apply all auto-fixes')}</button>` : ''}
          </div>
        </div>
      </div>
      ${a?.samples?.length ? `<canvas class="cd-meter" id="cdMeter" width="900" height="90" role="img" aria-label="${L('Grafic luminozitate și mișcare pe durata videoului', 'Brightness and motion over the video')}"></canvas><div class="cd-legend"><span class="l1">${L('luminozitate', 'brightness')}</span><span class="l2">${L('mișcare', 'motion')}</span><span class="l3">${L('tăietură', 'cut')}</span>${a.audio ? `<span class="l4">${L('volum', 'loudness')}</span>` : ''}</div>` : ''}
      <div class="cd-chips">${cats.map((c) => `<span class="pill">${esc(c)} · ${list.filter((s) => s.cat === c).length}</span>`).join('')}</div>
      <div class="cd-list">
        ${list.map((s) => `
          <article class="cd-sug sev-${s.sev}">
            <div class="cd-sug-top"><span class="cd-sev">${s.sev === 'high' ? L('Important', 'High') : s.sev === 'med' ? L('Mediu', 'Medium') : L('Fin', 'Polish')}</span><span class="pill">${esc(s.cat)}</span>${s.ai ? '<span class="pill ai">✨ AI</span>' : ''}${Number.isFinite(s.time) ? `<span class="pill">${fmt(s.time)}</span>` : ''}</div>
            <strong>${esc(s.title)}</strong><p>${esc(s.detail)}</p>
            ${s.ff || s.aff ? `<code class="cd-code">${esc(s.ff || s.aff)}</code>` : ''}
            <div class="cd-row">
              ${s.apply ? `<button class="btn btn-primary cd-inline" data-cd="apply" data-key="${esc(s.apply)}" data-id="${esc(s.id)}" type="button">${L('Aplică', 'Apply')}</button>` : ''}
              ${s.go ? `<button class="btn btn-secondary cd-inline" data-cd-sub="${s.go}" type="button">${L('Deschide', 'Open')} →</button>` : ''}
              ${Number.isFinite(s.time) && videoSrc(clip) ? `<button class="btn btn-secondary cd-inline" data-cd="seek" data-t="${s.time}" type="button">▶ ${L('Sari la moment', 'Jump to moment')}</button>` : ''}
              <button class="btn btn-ghost cd-inline" data-cd="dismiss" data-id="${esc(s.id)}" type="button">${L('Ignoră', 'Dismiss')}</button>
            </div>
          </article>`).join('') || `<div class="empty-state"><div class="empty-state-icon">🏆</div><h4>${L('Nicio problemă găsită', 'No issues found')}</h4><p>${L('Planul respectă regulile de ritm, poveste și format.', 'The plan follows pacing, story and format rules.')}</p></div>`}
      </div>
      ${grade.length || agrade.length ? `<div class="cd-card"><strong>${L('Corecție FFmpeg combinată', 'Combined FFmpeg correction')}</strong><pre class="output-box mono cd-pre">ffmpeg -i input.mp4${grade.length ? ` -vf "${esc(grade.join(','))}"` : ''}${agrade.length ? ` -af "${esc(agrade[0])}"` : ' -c:a copy'} graded.mp4</pre><button class="btn btn-secondary cd-inline" data-cd="copygrade" type="button">${L('Copiază comanda', 'Copy command')}</button></div>` : ''}`;
    el._grade = `ffmpeg -i input.mp4${grade.length ? ` -vf "${grade.join(',')}"` : ''}${agrade.length ? ` -af "${agrade[0]}"` : ' -c:a copy'} graded.mp4`;
    if (a?.samples?.length) drawMeter(document.getElementById('cdMeter'), a);
  }
  function drawMeter(cv, a) {
    if (!cv) return; const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, D = a.duration || 1;
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = 'rgba(255,255,255,.04)'; ctx.fillRect(0, 0, W, H);
    const line = (vals, col, max) => { ctx.beginPath(); vals.forEach(([t, v], i) => { const x = (t / D) * W, y = H - 6 - (v / max) * (H - 12); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke(); };
    if (a.audio) line(a.audio.rms.map((d, i) => [i * a.audio.step, clamp(d + 60, 0, 60)]), 'rgba(196,160,255,.55)', 60);
    line(a.samples.map((s) => [s.t, s.luma]), '#ffd36c', 255);
    line(a.samples.map((s) => [s.t, s.motion]), '#89f0d5', Math.max(10, ...a.samples.map((s) => s.motion)));
    ctx.fillStyle = '#ff8f8f'; a.cuts.forEach((t) => ctx.fillRect((t / D) * W - 1, 0, 2, H));
  }

  /* ---- 2 UI */
  function renderFrames(clip, el) {
    const c = creative(clip), frames = mem.frames[clip.id] || [], hasVideo = !!videoSrc(clip), a = mem.analysis[clip.id];
    const prompts = c.framePrompts.length ? c.framePrompts : framePrompts(clip);
    el.innerHTML = `
      <div class="cd-grid2">
        <div class="cd-card">
          <strong>${L('Cadre inteligente din video', 'Smart frames from video')}</strong>
          <p class="hint">${hasVideo ? L('Alege cele mai clare cadre de după fiecare tăietură, evitând cadrele întunecate sau mișcate.', 'Picks the sharpest frame after each cut, skipping dark or blurry frames.') : L('Disponibil pentru video atașat sau link video.', 'Available for uploaded or linked video.')}</p>
          <div class="cd-row"><label class="cd-mini">${L('Număr', 'Count')} <select id="cdSmartN">${[4, 6, 8, 12].map((n) => `<option ${n === 6 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <button class="btn btn-primary cd-inline" data-cd="smart" type="button" ${hasVideo ? '' : 'disabled'}>🎞️ ${a ? L('Extrage cadre', 'Extract frames') : L('Analizează + extrage', 'Analyse + extract')}</button></div>
        </div>
        <div class="cd-card">
          <strong>${L('Cadre grafice generate', 'Designed frames')}</strong>
          <div class="cd-form">
            <label>${L('Tip', 'Type')}<select id="cdCardType">${CARD_TYPES.map((t) => `<option value="${t}">${cardLabel(t)}</option>`).join('')}</select></label>
            <label>${L('Format', 'Aspect')}<select id="cdAspect">${Object.keys(ASPECTS).map((k) => `<option>${k}</option>`).join('')}</select></label>
            <label class="span2">${L('Titlu', 'Title')}<input id="cdTitle" type="text" value="${esc(clip.message || clip.shortTitle || '')}"></label>
            <label class="span2">${L('Subtitlu / buton', 'Subtitle / button')}<input id="cdSub" type="text" value="${esc((clip.translations || [])[0]?.cta || L('Încearcă acum', 'Try it now'))}"></label>
            <label>${L('Fundal', 'Background')}<select id="cdBg"><option value="">${L('Gradient de brand', 'Brand gradient')}</option>${frames.filter((f) => f.kind === 'smart').map((f) => `<option value="${f.id}">${L('Cadru', 'Frame')} ${esc(f.label)}</option>`).join('')}</select></label>
            <label>${L('Personaj', 'Character')}<select id="cdCardCast">${c.cast.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
          </div>
          <div class="cd-row"><button class="btn btn-primary cd-inline" data-cd="card" type="button">🖌️ ${L('Generează cadrul', 'Generate frame')}</button><button class="btn btn-secondary cd-inline" data-cd="cardset" type="button">${L('Set complet (hook + personaj + CTA + thumbnail)', 'Full set (hook + character + CTA + thumbnail)')}</button></div>
        </div>
      </div>
      <div class="cd-frames">${frames.map((f) => `
        <figure class="cd-frame">
          <img src="${f.image}" alt="${esc(f.kind === 'smart' ? L('Cadru video la ', 'Video frame at ') + f.label : f.label)}" loading="lazy">
          <figcaption><strong>${esc(f.label)}</strong><span class="hint">${esc(f.note || '')}</span>
          <span class="cd-row"><button class="tiny-btn" data-cd="addkf" data-id="${f.id}" type="button">+ Keyframes</button><button class="tiny-btn" data-cd="dlframe" data-id="${f.id}" type="button">⬇</button>${f.kind === 'smart' ? `<button class="tiny-btn" data-cd="focusframe" data-id="${f.id}" type="button">🎯</button>` : ''}<button class="tiny-btn" data-cd="rmframe" data-id="${f.id}" type="button" aria-label="${L('Șterge', 'Remove')}">✕</button></span></figcaption>
        </figure>`).join('') || `<div class="empty-state"><div class="empty-state-icon">🖼️</div><h4>${L('Niciun cadru încă', 'No frames yet')}</h4><p>${L('Extrage cadre din video sau generează cadre grafice. Le poți trimite în tabul Keyframes.', 'Extract frames from video or generate designed ones. Send them to the Keyframes tab.')}</p></div>`}</div>
      ${frames.length ? `<div class="cd-row"><button class="btn btn-secondary cd-inline" data-cd="allkf" type="button">${L('Trimite toate în Keyframes', 'Send all to Keyframes')}</button><button class="btn btn-secondary cd-inline" data-cd="zipframes" type="button">⬇️ ZIP ${L('cadre', 'frames')}</button></div>` : ''}
      <details class="cd-card" ${c.framePrompts.length ? 'open' : ''}><summary><strong>${L('Prompturi pentru generator de imagini AI', 'Prompts for an AI image generator')}</strong> <span class="hint">(${prompts.length})</span></summary>
        <ol class="cd-prompts">${prompts.map((p, i) => `<li><p>${esc(p)}</p><button class="tiny-btn" data-cd="copyprompt" data-i="${i}" type="button">${L('Copiază', 'Copy')}</button></li>`).join('')}</ol>
      </details>`;
    el._prompts = prompts;
  }

  /* ---- 3 UI */
  function renderAccents(clip, el) {
    const c = creative(clip);
    const sel = c.accents.find((x) => x.id === mem.selAccent) || c.accents[0];
    mem.selAccent = sel?.id;
    const castOpts = (v) => `<option value="">—</option>` + c.cast.map((p) => `<option value="${p.id}" ${p.id === v ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
    el.innerHTML = `
      <div class="cd-grid2 cd-acc">
        <div class="cd-card">
          <strong>${L('Distribuție (personaje & elemente)', 'Cast (characters & elements)')}</strong>
          <div class="cd-cast">${c.cast.map((p) => `
            <div class="cd-cast-row">
              <input type="color" value="${esc(p.color)}" data-cast="${p.id}" data-f="color" aria-label="${L('Culoare', 'Colour')} ${esc(p.name)}">
              <input type="text" value="${esc(p.name)}" data-cast="${p.id}" data-f="name" aria-label="${L('Nume', 'Name')}">
              <select data-cast="${p.id}" data-f="role" aria-label="${L('Rol', 'Role')}">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${p.role === k ? 'selected' : ''}>${L(v[0], v[1])}</option>`).join('')}</select>
              <button class="tiny-btn" data-cd="rmcast" data-id="${p.id}" type="button" aria-label="${L('Șterge personaj', 'Remove character')}">✕</button>
            </div>`).join('')}</div>
          <div class="cd-row"><button class="btn btn-secondary cd-inline" data-cd="addcast" type="button">+ ${L('Personaj', 'Character')}</button></div>
          <strong class="cd-mt">${L('Situații — adaugă rapid', 'Situations — quick add')}</strong>
          <div class="cd-sit">${Object.entries(SITUATIONS).map(([k, s]) => `<button class="cd-sit-btn" data-cd="addacc" data-sit="${k}" type="button" title="${esc(L(EFFECTS[s.effect].ro, EFFECTS[s.effect].en))}">${s.icon} ${L(s.ro, s.en)}</button>`).join('')}</div>
          <div class="cd-row"><button class="btn btn-primary cd-inline" data-cd="autoacc" type="button">🪄 ${L('Accente automate', 'Auto accents')}</button>${'FaceDetector' in window && videoSrc(clip) ? `<button class="btn btn-secondary cd-inline" data-cd="faces" type="button">🙂 ${L('Detectează fețe', 'Detect faces')}</button>` : ''}</div>
        </div>
        <div class="cd-card">
          <strong>${L('Scenă de focus', 'Focus stage')}</strong>
          <p class="hint">${L('Click (sau săgeți) pe cadru ca să fixezi unde cade accentul. Crop-ul 9:16 și efectele urmăresc acest punct.', 'Click (or arrow keys) to set where the accent lands. The 9:16 crop and effects follow this point.')}</p>
          <canvas id="cdStage" class="cd-stage" width="640" height="360" tabindex="0" role="img" aria-label="${L('Previzualizare accent selectat', 'Selected accent preview')}"></canvas>
          <div class="cd-row"><button class="btn btn-secondary cd-inline" data-cd="play" type="button">▶ ${L('Previzualizează', 'Preview')}</button>${videoSrc(clip) ? `<button class="btn btn-secondary cd-inline" data-cd="markNow" type="button">⏱ ${L('Accent la momentul din player', 'Accent at player time')}</button>` : ''}</div>
        </div>
      </div>
      <div class="cd-acc-list">
        ${c.accents.map((x) => `
          <div class="cd-acc-row${x.id === mem.selAccent ? ' active' : ''}" data-acc-row="${x.id}">
            <button class="cd-acc-pick" data-cd="pickacc" data-id="${x.id}" type="button" aria-pressed="${x.id === mem.selAccent}">${SITUATIONS[x.situation]?.icon || '•'}</button>
            <label>${L('Situație', 'Situation')}<select data-acc="${x.id}" data-f="situation">${Object.entries(SITUATIONS).map(([k, s]) => `<option value="${k}" ${x.situation === k ? 'selected' : ''}>${L(s.ro, s.en)}</option>`).join('')}</select></label>
            <label>${L('Personaj', 'Character')}<select data-acc="${x.id}" data-f="cast">${castOpts(x.cast)}</select></label>
            <label>${L('Efect', 'Effect')}<select data-acc="${x.id}" data-f="effect">${Object.entries(EFFECTS).map(([k, e]) => `<option value="${k}" ${x.effect === k ? 'selected' : ''}>${L(e.ro, e.en)}</option>`).join('')}</select></label>
            <label>${L('Start (s)', 'Start (s)')}<input type="number" step="0.1" min="0" value="${x.start}" data-acc="${x.id}" data-f="start"></label>
            <label>${L('Final (s)', 'End (s)')}<input type="number" step="0.1" min="0" value="${x.end}" data-acc="${x.id}" data-f="end"></label>
            <label>${L('Intensitate', 'Intensity')}<input type="range" min="0.1" max="1" step="0.05" value="${x.intensity}" data-acc="${x.id}" data-f="intensity"></label>
            <label class="span2">${L('Etichetă', 'Label')}<input type="text" value="${esc(x.label)}" data-acc="${x.id}" data-f="label" placeholder="${L('ex. „Totul într-un click”', 'e.g. “All in one click”')}"></label>
            <button class="tiny-btn" data-cd="rmacc" data-id="${x.id}" type="button" aria-label="${L('Șterge accent', 'Remove accent')}">✕</button>
          </div>`).join('') || `<div class="empty-state"><div class="empty-state-icon">🎯</div><h4>${L('Niciun accent', 'No accents')}</h4><p>${L('Folosește „Accente automate” sau adaugă o situație. Recomandat: hook, o dezvăluire și payoff-ul.', 'Use “Auto accents” or add a situation. Recommended: hook, one reveal and the payoff.')}</p></div>`}
      </div>
      ${c.accents.length ? `<details class="cd-card"><summary><strong>${L('Script FFmpeg pentru accente', 'FFmpeg script for accents')}</strong></summary><pre class="output-box mono cd-pre">${esc(accentsScript(clip))}</pre><div class="cd-row"><button class="btn btn-secondary cd-inline" data-cd="copyacc" type="button">${L('Copiază', 'Copy')}</button><button class="btn btn-secondary cd-inline" data-cd="dlacc" type="button">⬇ accents.sh</button></div></details>` : ''}`;
    setupStage(clip, sel);
  }

  async function setupStage(clip, accent) {
    const cv = document.getElementById('cdStage'); if (!cv) return;
    const c = creative(clip), cast = () => c.cast.find((p) => p.id === accent?.cast);
    const img = accent ? await stageImageFor(clip, (accent.start + accent.end) / 2) : await stageImageFor(clip, 0.5);
    const draw = (p = 0.7) => drawStage(cv, img, accent, p, cast());
    draw();
    cv.onclick = (e) => { if (!accent) return; const r = cv.getBoundingClientRect(); accent.x = clamp((e.clientX - r.left) / r.width, 0, 1); accent.y = clamp((e.clientY - r.top) / r.height, 0, 1); draw(); persist(); };
    cv.onkeydown = (e) => { if (!accent) return; const k = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key]; if (!k) return; e.preventDefault(); accent.x = clamp(accent.x + k[0], 0, 1); accent.y = clamp(accent.y + k[1], 0, 1); draw(); persist(); };
    mem.preview = () => {
      if (!accent) return; if (reduceMotion()) { draw(1); return; }
      const start = performance.now(), dur = 2400;
      const step = (now) => { const p = ((now - start) % dur) / dur; draw(p); if (now - start < dur * 2 && document.body.contains(cv)) requestAnimationFrame(step); else draw(); };
      requestAnimationFrame(step);
    };
  }

  /* ---- 4 UI */
  function renderMusic(clip, el) {
    const c = creative(clip), m = c.music, mood = MOODS[m.mood], gen = mem.music[clip.id], trk = mem.track[clip.id];
    const bpm = m.bpm || mood.bpm, dur = Math.max(6, Math.round(timelineLen(clip)));
    const beat = 60 / (trk?.bpm || bpm), q = mood.tags.join(' ');
    el.innerHTML = `
      <div class="cd-grid2">
        <div class="cd-card">
          <strong>${L('Generator muzical local — 100% fără drepturi', 'Local music generator — 100% royalty-free')}</strong>
          <p class="hint">${L('Compoziție originală sintetizată în browser, potrivită pe durata clipului, cu intro, build înainte de payoff și final. Fișierul WAV e al tău, fără atribuire.', 'Original music synthesized in your browser, fitted to the clip length with intro, a build before the payoff and an ending. The WAV is yours, no attribution.')}</p>
          ${m.why ? `<p class="sticky-note">✨ ${esc(m.why)}</p>` : ''}
          <div class="cd-form">
            <label>${L('Atmosferă', 'Mood')}<select data-music="mood">${Object.keys(MOODS).map((k) => `<option value="${k}" ${k === m.mood ? 'selected' : ''}>${moodLabel(k)}</option>`).join('')}</select></label>
            <label>BPM<input type="number" min="60" max="160" value="${bpm}" data-music="bpm"></label>
            <label>${L('Tonalitate', 'Key')}<select data-music="key">${Object.keys(KEYS).map((k) => `<option ${k === m.key ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
            <label>${L('Energie', 'Energy')}<input type="range" min="0.2" max="1" step="0.05" value="${m.energy}" data-music="energy"></label>
          </div>
          <p class="hint">${L('Durată', 'Length')}: ${dur}s · ${L('beat', 'beat')} = ${(60 / bpm).toFixed(2)}s · ${L('sugestie automată', 'auto pick')}: ${moodLabel(guessMood(clip))}</p>
          <div class="cd-row">
            <button class="btn btn-primary cd-inline" data-cd="mplay" type="button">${mem.playing ? '■ ' + L('Stop', 'Stop') : '▶ ' + L('Ascultă', 'Listen')}</button>
            <button class="btn btn-secondary cd-inline" data-cd="mrender" type="button">🎼 ${L('Generează WAV', 'Render WAV')}</button>
            ${gen ? `<button class="btn btn-secondary cd-inline" data-cd="mdl" type="button">⬇ ${esc(gen.name)}</button>` : ''}
          </div>
          ${gen ? `<audio class="cd-audio" controls src="${gen.url}"></audio>` : ''}
        </div>
        <div class="cd-card">
          <strong>${L('Piesa ta (din bibliotecile free)', 'Your own track (from free libraries)')}</strong>
          <p class="hint">${L('Încarcă piesa descărcată: detectez tempo-ul și momentul de vârf („drop”), ca să aliniez tăieturile și payoff-ul.', 'Load the downloaded track: I detect tempo and the peak (“drop”) to align cuts and payoff.')}</p>
          <input type="file" accept="audio/*" id="cdTrack" aria-label="${L('Încarcă piesă audio', 'Load audio track')}">
          ${trk ? `<audio class="cd-audio" controls src="${trk.url}"></audio><p class="hint">${esc(trk.name)} · <strong>${trk.bpm} BPM</strong> · ${L('vârf la', 'peak at')} ${fmt(trk.drop)} · ${Math.round(trk.duration)}s</p>
            <p class="sticky-note">${L(`Pornește piesa de la ${fmt(Math.max(0, trk.drop - Math.max(0, dur - 3)))} ca vârful să cadă pe payoff (ultimele 3s).`, `Start the track at ${fmt(Math.max(0, trk.drop - Math.max(0, dur - 3)))} so the peak lands on the payoff (last 3s).`)}</p>` : ''}
          <div class="cd-form cd-mt">
            <label class="span2">${L('Credit (pentru piese CC BY)', 'Credit (for CC BY tracks)')}</label>
            <label>${L('Titlu', 'Title')}<input id="cdCrTitle" type="text" value="${esc(c.credit?.title || '')}"></label>
            <label>${L('Artist', 'Artist')}<input id="cdCrArtist" type="text" value="${esc(c.credit?.artist || '')}"></label>
            <label>${L('Sursă (URL)', 'Source (URL)')}<input id="cdCrUrl" type="url" value="${esc(c.credit?.url || '')}"></label>
            <label>${L('Licență', 'License')}<select id="cdCrLic">${['CC BY 4.0', 'CC BY 3.0', 'CC0', 'Pixabay License', 'Mixkit License', 'YouTube Audio Library'].map((x) => `<option ${c.credit?.lic === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          </div>
          <div class="cd-row"><button class="btn btn-secondary cd-inline" data-cd="credit" type="button">${L('Generează & copiază creditul', 'Build & copy credit')}</button></div>
        </div>
      </div>
      <div class="cd-card">
        <strong>${L('Sincronizare cu montajul', 'Sync with the edit')}</strong>
        <div class="cd-beats" aria-hidden="true">${(clip.shots || []).map((s, i) => { const st = shotStarts(clip)[i], off = Math.abs(st / beat - Math.round(st / beat)) * beat; return `<span style="left:${(st / dur) * 100}%" class="${i && off > 0.08 ? 'off' : 'on'}"></span>`; }).join('')}${Array.from({ length: Math.floor(dur / (beat * 4)) + 1 }, (_, i) => `<i style="left:${((i * beat * 4) / dur) * 100}%"></i>`).join('')}</div>
        <p class="hint">${L('Linii fine = măsuri (4 beat-uri). Puncte verzi = tăieturi pe beat, roșii = în afara beat-ului.', 'Thin lines = bars (4 beats). Green dots = on-beat cuts, red = off-beat.')}</p>
        <div class="cd-row"><button class="btn btn-primary cd-inline" data-cd="snap" type="button">🥁 ${L('Aliniază tăieturile pe beat', 'Snap cuts to beat')}</button></div>
        <pre class="output-box mono cd-pre">ffmpeg -i video.mp4${trk && !gen ? ` -ss ${Math.max(0, trk.drop - Math.max(0, dur - 3)).toFixed(2)}` : ''} -i ${esc(gen?.name || trk?.name || 'music.wav')} -filter_complex "[1:a]atrim=0:${dur},afade=t=in:d=0.8,afade=t=out:st=${Math.max(0, dur - 2)}:d=2,volume=0.85[m]" -map 0:v -map "[m]" -c:v copy -shortest video_cu_muzica.mp4</pre>
      </div>
      <div class="cd-card">
        <strong>${L('Biblioteci de muzică gratuită', 'Free music libraries')}</strong>
        <p class="hint">${L('Căutare pregătită pentru atmosfera', 'Search pre-filled for the mood')} „${esc(moodLabel(m.mood))}” (${esc(q)}). ${L('Verifică licența fiecărei piese înainte de publicare.', 'Check each track’s license before publishing.')}</p>
        <div class="cd-libs">${LIBRARIES.map((lib) => `<a class="cd-lib tag-${lib.tag}" href="${lib.url(q)}" target="_blank" rel="noopener noreferrer"><strong>${esc(lib.name)} ↗</strong><span>${esc(lib.lic)}</span></a>`).join('')}</div>
      </div>`;
  }

  /* ---- persistence & events */
  function persist() {
    try { if (typeof captureHistoryAddon === 'function') captureHistoryAddon(); } catch {}
    try { document.dispatchEvent(new CustomEvent('lves:creative-change')); } catch {}
  }
  function frameById(clip, id) { return (mem.frames[clip.id] || []).find((f) => f.id === id); }
  function pushFrames(clip, list) { mem.frames[clip.id] = [...(mem.frames[clip.id] || []), ...list].slice(-24); }

  async function copy(text) { try { await navigator.clipboard.writeText(text); notify(L('Copiat.', 'Copied.'), 'ok'); } catch { notify(L('Nu am putut copia.', 'Could not copy.'), 'err'); } }

  async function runAnalysis(clip) {
    status(L('Analizez cadrele…', 'Analysing frames…'));
    mem.analysis[clip.id] = await analyzeClip(clip, progress(L('Analizez cadrele…', 'Analysing frames…')));
    const a = mem.analysis[clip.id];
    if (a.source === 'cors') notify(L('Hostul video blochează analiza pixelilor (CORS).', 'Video host blocks pixel analysis (CORS).'), 'err');
    else if (a.samples.length) notify(L('Analiză completă.', 'Analysis complete.'), 'ok');
  }

  async function onClick(e) {
    const sub = e.target.closest('[data-cd-sub]');
    if (sub && sub.closest('#view-creative')) { mem.sub = sub.dataset.cdSub; render(); return; }
    const b = e.target.closest('[data-cd]'); if (!b || !b.closest('#view-creative')) return;
    const clip = getClip(); if (!clip) return; const c = creative(clip), act = b.dataset.cd, panel = document.getElementById('cdPanel');
    try {
      if (act === 'analyze') { b.disabled = true; await runAnalysis(clip); render(); }
      else if (act === 'apply') { applySuggestion(clip, b.dataset.key); c.applied.push(b.dataset.id); persist(); renderAll(); notify(L('Corecție aplicată.', 'Fix applied.'), 'ok'); }
      else if (act === 'applyall') { buildSuggestions(clip, mem.analysis[clip.id]).filter((s) => s.apply && s.apply !== 'snap').forEach((s) => { applySuggestion(clip, s.apply); c.applied.push(s.id); }); persist(); renderAll(); notify(L('Corecțiile automate au fost aplicate.', 'Auto-fixes applied.'), 'ok'); }
      else if (act === 'dismiss') { c.applied.push(b.dataset.id); persist(); render(); }
      else if (act === 'seek') { const v = document.getElementById('videoPreview'); if (v && v.readyState) { v.currentTime = +b.dataset.t; v.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' }); } }
      else if (act === 'copygrade') copy(panel._grade);
      else if (act === 'ai') {
        if (!state.apiKey) { notify(typeof t === 'function' ? t('apiMissing') : 'API key missing', 'err'); return; }
        if (typeof setButtonLoading === 'function') setButtonLoading(b, true, L('Claude lucrează…', 'Claude is working…'));
        await askClaude(clip); persist(); render(); notify(L('Sugestii AI adăugate.', 'AI suggestions added.'), 'ok');
      }
      else if (act === 'zip') await downloadPack(clip);
      else if (act === 'smart') {
        b.disabled = true; if (!mem.analysis[clip.id]?.samples?.length) await runAnalysis(clip);
        status(L('Extrag cadrele…', 'Extracting frames…'));
        const list = await smartFrames(clip, +document.getElementById('cdSmartN').value, progress(L('Extrag cadrele…', 'Extracting frames…')));
        if (!list.length) notify(L('Nu am putut extrage cadre (verifică sursa / CORS).', 'Could not extract frames (check source / CORS).'), 'err');
        pushFrames(clip, list); render();
      }
      else if (act === 'card' || act === 'cardset') {
        const types = act === 'cardset' ? ['hook', 'character', 'cta', 'thumbnail'] : [document.getElementById('cdCardType').value];
        const aspect = document.getElementById('cdAspect').value, castP = c.cast.find((p) => p.id === document.getElementById('cdCardCast').value) || c.cast[0];
        const bgF = frameById(clip, document.getElementById('cdBg').value), title = document.getElementById('cdTitle').value, subt = document.getElementById('cdSub').value;
        const acc = c.accents.find((x) => x.cast === castP?.id) || c.accents[0];
        const out = [];
        for (const type of types) {
          if (type === 'storyboard') {
            const st = shotStarts(clip);
            for (let i = 0; i < (clip.shots || []).length; i++) {
              const ac = c.accents.find((x) => x.start >= st[i] && x.start < st[i] + shotDurations(clip)[i]);
              out.push({ id: uid(), kind: 'design', label: `Storyboard ${i + 1}`, note: clip.shots[i].time, image: await drawCard('storyboard', { aspect, shot: clip.shots[i], index: i, accent: ac, color: (c.cast.find((p) => p.id === ac?.cast) || castP)?.color, brand: clip.shortTitle }) });
            }
            continue;
          }
          const sit = acc ? SITUATIONS[acc.situation] : SITUATIONS.reveal;
          out.push({ id: uid(), kind: 'design', label: `${cardLabel(type)} · ${aspect}`, note: castP?.name || '', image: await drawCard(type, {
            aspect, bg: bgF?.image, focus: acc ? { x: acc.x, y: acc.y } : null, color: castP?.color, brand: clip.shortTitle,
            title: type === 'character' ? castP?.name : type === 'situation' ? (acc?.label || title) : title,
            subtitle: type === 'character' ? L(ROLES[castP?.role]?.[0] || '', ROLES[castP?.role]?.[1] || '') : subt,
            kicker: type === 'situation' ? `${sit.icon} ${L(sit.ro, sit.en)}` : L('Pasul următor', 'Next step'), url: clip.url || ''
          }) });
        }
        pushFrames(clip, out); render(); notify(L('Cadre generate.', 'Frames generated.'), 'ok');
      }
      else if (act === 'addkf' || act === 'allkf') {
        const list = act === 'allkf' ? mem.frames[clip.id] || [] : [frameById(clip, b.dataset.id)].filter(Boolean);
        clip.keyframes = clip.keyframes || [];
        list.forEach((f) => { if (!clip.keyframes.some((k) => k.cdId === f.id)) clip.keyframes.push({ cdId: f.id, timestamp: f.t ?? 0, label: f.label, image: f.image, generated: true }); });
        clip.keyframes.sort((x, y) => (x.timestamp || 0) - (y.timestamp || 0));
        persist(); renderAll(); notify(L('Adăugat în Keyframes.', 'Added to Keyframes.'), 'ok');
      }
      else if (act === 'dlframe') { const f = frameById(clip, b.dataset.id); if (f) { const blob = await (await fetch(f.image)).blob(); downloadFile(`${slugify(clip.shortTitle)}-${slugify(f.label)}.jpg`, blob); } }
      else if (act === 'rmframe') { mem.frames[clip.id] = (mem.frames[clip.id] || []).filter((f) => f.id !== b.dataset.id); render(); }
      else if (act === 'focusframe') { const f = frameById(clip, b.dataset.id); mem.stageImg[clip.id + '@' + Math.round((f.t || 0) * 4)] = await loadImg(f.image); c.accents.push({ id: uid(), cast: c.cast[0]?.id || '', situation: 'detail', effect: 'ring', start: +(f.t || 0).toFixed(2), end: +((f.t || 0) + 1.5).toFixed(2), x: 0.5, y: 0.45, intensity: 0.6, label: '' }); mem.selAccent = c.accents[c.accents.length - 1].id; mem.sub = 'accents'; persist(); render(); }
      else if (act === 'zipframes') await downloadPack(clip, true);
      else if (act === 'copyprompt') copy(panel._prompts[+b.dataset.i]);
      else if (act === 'addcast') { c.cast.push({ id: uid(), name: L('Personaj nou', 'New character'), role: 'support', color: ['#ff8f8f', '#c4a0ff', '#78efab', '#ffd36c'][c.cast.length % 4], note: '' }); persist(); render(); }
      else if (act === 'rmcast') { c.cast = c.cast.filter((p) => p.id !== b.dataset.id); persist(); render(); }
      else if (act === 'addacc') {
        const sit = b.dataset.sit, v = document.getElementById('videoPreview'), now = v && v.readyState && videoSrc(clip) ? v.currentTime : 0;
        const total = timelineLen(clip), start = sit === 'payoff' || sit === 'cta' ? Math.max(0, total - 2.5) : sit === 'hook' ? 0 : now;
        c.accents.push({ id: uid(), cast: c.cast[0]?.id || '', situation: sit, effect: SITUATIONS[sit].effect, start: +start.toFixed(2), end: +(start + 1.8).toFixed(2), x: 0.5, y: 0.45, intensity: 0.6, label: '' });
        c.accents.sort((x, y) => x.start - y.start); mem.selAccent = c.accents.find((x) => x.start === +start.toFixed(2) && x.situation === sit)?.id; persist(); render();
      }
      else if (act === 'markNow') { const v = document.getElementById('videoPreview'), t0 = v?.currentTime || 0; c.accents.push({ id: uid(), cast: c.cast[0]?.id || '', situation: 'emotion', effect: 'zoom', start: +t0.toFixed(2), end: +(t0 + 1.8).toFixed(2), x: 0.5, y: 0.45, intensity: 0.6, label: '' }); mem.selAccent = c.accents[c.accents.length - 1].id; c.accents.sort((x, y) => x.start - y.start); persist(); render(); }
      else if (act === 'autoacc') { if (videoSrc(clip) && !mem.analysis[clip.id]) await runAnalysis(clip); autoAccents(clip); persist(); render(); notify(L('Accente propuse — ajustează punctul de focus pe fiecare.', 'Accents proposed — adjust each focus point.'), 'ok'); }
      else if (act === 'faces') {
        const acc = c.accents.find((x) => x.id === mem.selAccent); if (!acc) return;
        const img = await stageImageFor(clip, (acc.start + acc.end) / 2); if (!img) return;
        const faces = await new window.FaceDetector({ fastMode: true }).detect(img);
        if (faces[0]) { const bb = faces[0].boundingBox; acc.x = (bb.x + bb.width / 2) / img.width; acc.y = (bb.y + bb.height / 2) / img.height; persist(); render(); notify(L(`${faces.length} față/fețe detectate.`, `${faces.length} face(s) found.`), 'ok'); }
        else notify(L('Nicio față detectată în acest cadru.', 'No face found in this frame.'));
      }
      else if (act === 'pickacc') { mem.selAccent = b.dataset.id; render(); }
      else if (act === 'rmacc') { c.accents = c.accents.filter((x) => x.id !== b.dataset.id); persist(); render(); }
      else if (act === 'play') mem.preview?.();
      else if (act === 'copyacc') copy(accentsScript(clip));
      else if (act === 'dlacc') downloadFile('accents.sh', accentsScript(clip), 'text/x-shellscript');
      else if (act === 'mplay') {
        if (mem.playing) { mem.playing.close?.(); mem.playing = null; render(); return; }
        const AC = window.AudioContext || window.webkitAudioContext, ac = new AC(), dur = Math.max(6, Math.round(timelineLen(clip)));
        renderSong(ac, { mood: c.music.mood, bpm: c.music.bpm || MOODS[c.music.mood].bpm, key: c.music.key, energy: c.music.energy, duration: dur, t0: ac.currentTime + 0.05 });
        mem.playing = ac; setTimeout(() => { if (mem.playing === ac) { ac.close(); mem.playing = null; if (mem.sub === 'music') render(); } }, dur * 1000 + 300); render();
      }
      else if (act === 'mrender') {
        if (typeof setButtonLoading === 'function') setButtonLoading(b, true, L('Compun…', 'Composing…'));
        const dur = Math.max(6, Math.round(timelineLen(clip))), bpm = c.music.bpm || MOODS[c.music.mood].bpm;
        const buf = await renderSongBuffer({ mood: c.music.mood, bpm, key: c.music.key, energy: c.music.energy, duration: dur });
        const blob = wavBlob(buf); if (mem.music[clip.id]?.url) URL.revokeObjectURL(mem.music[clip.id].url);
        mem.music[clip.id] = { blob, url: URL.createObjectURL(blob), bpm, name: `${slugify(clip.shortTitle)}-${c.music.mood}-${bpm}bpm.wav` };
        persist(); render(); notify(L('Muzică generată — fără drepturi de autor.', 'Music rendered — royalty-free.'), 'ok');
      }
      else if (act === 'mdl') { const g = mem.music[clip.id]; if (g) downloadFile(g.name, g.blob); }
      else if (act === 'snap') { snapToBeats(clip); persist(); renderAll(); notify(L('Tăieturile au fost aliniate pe beat.', 'Cuts snapped to the beat.'), 'ok'); }
      else if (act === 'credit') {
        c.credit = { title: document.getElementById('cdCrTitle').value.trim(), artist: document.getElementById('cdCrArtist').value.trim(), url: document.getElementById('cdCrUrl').value.trim(), lic: document.getElementById('cdCrLic').value };
        persist(); copy(creditText(c.credit));
      }
    } catch (err) {
      console.error(err); notify(L('Eroare: ', 'Error: ') + (err.message || err), 'err');
    } finally { if (typeof setButtonLoading === 'function' && b.querySelector?.('.spinner')) setButtonLoading(b, false); status(''); }
  }

  function creditText(cr) {
    if (!cr) return '';
    const lic = { 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/' }[cr.lic];
    return `Music: "${cr.title || 'Untitled'}"${cr.artist ? ' by ' + cr.artist : ''}${cr.url ? ' (' + cr.url + ')' : ''}${cr.lic ? ' — ' + cr.lic : ''}${lic ? ' ' + lic : ''}`;
  }

  function onChange(e) {
    const el = e.target; if (!el.closest || !el.closest('#view-creative')) return;
    const clip = getClip(); if (!clip) return; const c = creative(clip);
    if (el.dataset.cast) { const p = c.cast.find((x) => x.id === el.dataset.cast); if (p) p[el.dataset.f] = el.value; persist(); if (e.type === 'change') render(); return; }
    if (el.dataset.acc) {
      const a = c.accents.find((x) => x.id === el.dataset.acc); if (!a) return;
      const f = el.dataset.f; a[f] = ['start', 'end', 'intensity'].includes(f) ? Number(el.value) : el.value;
      if (f === 'situation' && e.type === 'change') a.effect = SITUATIONS[el.value].effect;
      if (a.end <= a.start) a.end = +(a.start + 0.5).toFixed(2);
      mem.selAccent = a.id; persist();
      if (e.type === 'change' && f !== 'label') render(); else if (f === 'label' || f === 'intensity') setupStage(clip, a);
      return;
    }
    if (el.dataset.music && e.type === 'change') { const k = el.dataset.music; c.music[k] = k === 'bpm' ? clamp(+el.value, 60, 160) : k === 'energy' ? +el.value : el.value; if (k === 'mood') { c.music.bpm = 0; c.music.why = ''; } persist(); render(); return; }
    if (el.id === 'cdTrack' && el.files?.[0]) {
      const file = el.files[0]; status(L('Analizez piesa…', 'Analysing track…'));
      analyzeTrack(file).then((r) => { if (mem.track[clip.id]?.url) URL.revokeObjectURL(mem.track[clip.id].url); mem.track[clip.id] = { ...r, url: URL.createObjectURL(file), name: file.name, file }; render(); notify(L(`Tempo detectat: ${r.bpm} BPM`, `Tempo detected: ${r.bpm} BPM`), 'ok'); })
        .catch(() => notify(L('Nu am putut decoda piesa.', 'Could not decode the track.'), 'err')).finally(() => status(''));
    }
  }

  /* ---- export */
  function creativeExport(clip) {
    const c = creative(clip), a = mem.analysis[clip.id];
    return {
      cast: c.cast, accents: c.accents, music: { ...c.music, generated: mem.music[clip.id]?.name || null, track: mem.track[clip.id] ? { name: mem.track[clip.id].name, bpm: mem.track[clip.id].bpm, drop: mem.track[clip.id].drop } : null, credit: c.credit ? creditText(c.credit) : null },
      suggestions: buildSuggestions(clip, a).map(({ sev, cat, title, detail, time, ff, aff }) => ({ sev, cat, title, detail, time, ff, aff })),
      analysis: a?.samples?.length ? { duration: a.duration, resolution: `${a.width}x${a.height}`, cuts: a.cuts, audio: a.audio ? { meanDb: a.audio.meanDb, peakDb: a.audio.peakDb, silences: a.audio.silences } : null } : null,
      framePrompts: c.framePrompts.length ? c.framePrompts : framePrompts(clip)
    };
  }
  async function downloadPack(clip, framesOnly) {
    if (typeof JSZip === 'undefined') { notify('JSZip indisponibil', 'err'); return; }
    const zip = new JSZip(), slug = slugify(clip.shortTitle), frames = mem.frames[clip.id] || [];
    const folder = framesOnly ? zip : zip.folder('frames');
    for (const f of frames) folder.file(`${slugify(f.label)}-${f.id.slice(-4)}.jpg`, f.image.split(',')[1], { base64: true });
    if (!framesOnly) {
      const data = creativeExport(clip);
      zip.file('creative-direction.json', JSON.stringify({ clip: { title: clip.shortTitle, duration: clip.duration, shots: clip.shots }, ...data }, null, 2));
      zip.file('accents.sh', accentsScript(clip));
      zip.file('grade.sh', `#!/usr/bin/env bash\n# Corecții de imagine/sunet sugerate\n${document.getElementById('cdPanel')?._grade || 'ffmpeg -i input.mp4 -c copy graded.mp4'}\n`);
      if (mem.music[clip.id]) zip.file(mem.music[clip.id].name, mem.music[clip.id].blob);
      zip.file('CREDITS.txt', [data.music.credit || '', mem.music[clip.id] ? `Music "${mem.music[clip.id].name}" — original, generated locally with Link Video Editor Studio (royalty-free).` : ''].filter(Boolean).join('\n') || 'No third-party music.');
      zip.file('README.md', `# ${clip.shortTitle} — pachet de regie creativă\n\n1. \`bash grade.sh\` — corecții de expunere/culoare/sunet\n2. \`bash accents.sh graded.mp4\` — accente pe personaje și situații\n3. Adaugă muzica (vezi comanda din aplicație, tabul Muzică)\n4. Cadrele generate sunt în \`frames/\`\n\nSugestii: ${data.suggestions.length} · Accente: ${data.accents.length}\n`);
    }
    downloadFile(`${slug}-${framesOnly ? 'frames' : 'creative-pack'}.zip`, await zip.generateAsync({ type: 'blob' }));
    notify(L('Pachet descărcat.', 'Pack downloaded.'), 'ok');
  }

  /* ---- hooks into the studio ---- */
  if (typeof setActiveView === 'function') {
    const orig = setActiveView;
    setActiveView = function (view) { orig(view); if (view === 'creative') render(); };
  }
  if (typeof renderSelectedClip === 'function') {
    const orig = renderSelectedClip;
    renderSelectedClip = function () { orig.apply(this, arguments); if (state.activeView === 'creative') render(); };
  }
  if (typeof applyLanguage === 'function') {
    const orig = applyLanguage;
    applyLanguage = function () { orig.apply(this, arguments); ensureView(); if (state.activeView === 'creative') render(); };
  }
  if (typeof generateExport === 'function') {
    const orig = generateExport;
    generateExport = function (clip, config) {
      const base = orig(clip, config);
      try { return clip?.creative ? base + '\n\n# CREATIVE DIRECTION\n' + JSON.stringify(creativeExport(clip), null, 2) : base; } catch { return base; }
    };
  }
  if (typeof buildClipFromPlan === 'function') {
    const orig = buildClipFromPlan;
    buildClipFromPlan = function (plan, inputs) {
      const clip = orig(plan, inputs);
      try {
        const D = state.videoMeta?.duration;
        if (clip && state.sourceMode === 'upload' && D > 2 && Math.abs(D - clip.duration) >= 1) fitToRealDuration(clip, D);
      } catch (err) { console.warn('creative fit', err); }
      return clip;
    };
  }
  if (typeof serializeClipStateAddon === 'function') {
    const orig = serializeClipStateAddon;
    serializeClipStateAddon = function (clip) {
      const out = orig(clip);
      if (!out || !clip?.creative) return out;
      try { const o = JSON.parse(out); o.creative = clip.creative; return JSON.stringify(o); } catch { return out; }
    };
  }
  const montageBtn = document.getElementById('sendMontagePlan');
  montageBtn?.addEventListener('click', () => {
    const clip = getClip(); if (!clip?.creative) return;
    try { sessionStorage.setItem('lves.creative.plan', JSON.stringify(creativeExport(clip))); } catch {}
  }, true);

  document.addEventListener('click', onClick);
  // capturăm evenimentele din panou ca handler-ele globale ale studioului (care re-randează la orice <select>) să nu reseteze formularele
  document.addEventListener('change', (e) => { if (e.target.closest?.('#view-creative')) { e.stopPropagation(); onChange(e); } }, true);
  document.addEventListener('input', (e) => { if (e.target.closest?.('#view-creative')) { e.stopPropagation(); if (e.target.dataset?.acc && ['label', 'intensity'].includes(e.target.dataset.f)) onChange(e); } }, true);

  const init = () => { ensureView(); if (state.activeView === 'creative') render(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();

  window.LVESCreative = { render, analyzeClip, buildSuggestions, drawCard, renderSongBuffer, accentsScript, creativeExport, _mem: mem };
})();
