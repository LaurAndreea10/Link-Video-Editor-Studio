import { clamp, ratios, timeline } from './montage-model.js';

export function createPreview(canvas, getVariant, media) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let sound;
  let destination;
  let current = null;
  let rejectPlayback = null;
  const audioNodes = new WeakMap();

  function audioNode(element) {
    if (!audioNodes.has(element)) {
      const source = sound.createMediaElementSource(element);
      const volume = sound.createGain();
      const compressor = sound.createDynamicsCompressor();
      compressor.ratio.value = 1;
      source.connect(compressor).connect(volume);
      volume.connect(destination);
      volume.connect(sound.destination);
      audioNodes.set(element, { volume, compressor });
    }
    return audioNodes.get(element);
  }

  async function enableSound() {
    if (!sound) {
      sound = new AudioContext();
      destination = sound.createMediaStreamDestination();
    }
    await sound.resume();
  }

  function pauses() {
    for (const { element } of media.values()) {
      if (element instanceof HTMLMediaElement) element.pause();
    }
  }

  function stop() {
    if (rejectPlayback) rejectPlayback(new DOMException('Stopped', 'AbortError'));
    pauses();
  }

  function dimensions(variant, exportSize) {
    const [x, y] = ratios[variant.ratio];
    const short = exportSize ? variant.resolution : 540;
    return x > y ? [Math.round(short * x / y / 2) * 2, short] :
      [short, Math.round(short * y / x / 2) * 2];
  }

  function resize(variant, exportSize) {
    const [width, height] = dimensions(variant, exportSize);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  function drawMedia(element, w, h, fit, x, y) {
    const sw = element.videoWidth || element.naturalWidth;
    const sh = element.videoHeight || element.naturalHeight;
    if (!sw || !sh || (element instanceof HTMLVideoElement && element.readyState < 2)) return;
    if (fit === 'blur') {
      ctx.save();
      ctx.filter = 'blur(24px) brightness(65%)';
      drawMedia(element, w, h, 'cover', 50, 50);
      ctx.restore();
    }
    if (fit === 'cover') {
      const scale = Math.max(w / sw, h / sh);
      const cropW = w / scale, cropH = h / scale;
      ctx.drawImage(element, (sw - cropW) * x / 100, (sh - cropH) * y / 100, cropW, cropH, 0, 0, w, h);
    } else {
      const scale = Math.min(w / sw, h / sh);
      ctx.drawImage(element, (w - sw * scale) / 2, (h - sh * scale) / 2, sw * scale, sh * scale);
    }
  }

  function textBox(text, cx, y, w, size, color) {
    if (!text) return;
    ctx.font = `600 ${size}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        const next = line ? line + ' ' + word : word;
        if (line && ctx.measureText(next).width > w) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      if (line) lines.push(line);
    }
    lines.slice(0, 5).forEach((line, index) => {
      const baseline = y + index * size * 1.25;
      const width = Math.min(w, ctx.measureText(line).width) + size;
      ctx.fillStyle = '#090c10e8';
      ctx.fillRect(cx - width / 2, baseline - size * 0.62, width, size * 1.24);
      ctx.fillStyle = color;
      ctx.fillText(line, cx, baseline, w);
    });
  }

  function draw(variant, time, entry, duration, showGuides = true) {
    const w = canvas.width, h = canvas.height;
    const scale = Math.min(w, h);
    ctx.fillStyle = '#090c10';
    ctx.fillRect(0, 0, w, h);
    const segment = entry?.segment;
    const asset = segment && media.get(segment.asset)?.element;
    if (asset) {
      ctx.save();
      if (segment.fade) ctx.globalAlpha = clamp(Math.min(time - entry.start, entry.end - time) / segment.fade, 0, 1);
      drawMedia(asset, w, h, segment.fit, segment.x, segment.y);
      ctx.restore();
    }
    if (segment?.mask) {
      ctx.fillStyle = '#090c10';
      ctx.fillRect(w * 0.08, h * 0.74, w * 0.84, h * 0.17);
    }
    if (segment?.focus) {
      ctx.strokeStyle = variant.color;
      ctx.lineWidth = Math.max(2, scale * 0.006);
      ctx.strokeRect(w * 0.15, h * 0.25, w * 0.7, h * 0.43);
    }
    const logo = media.get(variant.logo)?.element;
    if (logo instanceof HTMLImageElement && logo.naturalWidth) {
      const width = w * 0.15;
      const height = Math.min(h * 0.1, width * logo.naturalHeight / logo.naturalWidth);
      ctx.drawImage(logo, w * 0.07, h * 0.05, height * logo.naturalWidth / logo.naturalHeight, height);
    }
    if (time < 2) textBox(variant.title, w / 2, h * 0.16, w * 0.8, scale * 0.055, variant.color);
    textBox(segment?.label, w / 2, h * 0.35, w * 0.8, scale * 0.045, variant.color);
    if (duration - time < 2) textBox(variant.cta, w / 2, h * 0.6, w * 0.8, scale * 0.05, variant.color);
    const cue = variant.captions.find((item) => item.language === variant.captionLanguage && time >= item.start && time < item.end);
    if (cue && (showGuides || variant.burn)) textBox(cue.text, w / 2, h * 0.76, w * 0.78, scale * 0.043, '#fff');
    if (showGuides && variant.safe) {
      ctx.save();
      ctx.strokeStyle = variant.color;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(w * 0.08, h * 0.12, w * 0.78, h * 0.68);
      ctx.restore();
    }
  }

  function location(variant, time) {
    const entries = timeline(variant.segments);
    return { entry: entries.find((item) => time < item.end) || entries.at(-1), duration: entries.at(-1)?.end || 0 };
  }

  function seekVideo(video, time, signal) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (Math.abs(video.currentTime - time) < 0.01 && video.readyState >= 2 && !video.seeking) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('Video seek timed out')), 5000);
      function finish(error) {
        clearTimeout(timer);
        video.removeEventListener('seeked', done);
        video.removeEventListener('error', fail);
        signal?.removeEventListener('abort', abort);
        if (error) reject(error);
        else resolve();
      }
      const done = () => finish();
      const fail = () => finish(new Error('Video decoding failed'));
      const abort = () => finish(signal.reason);
      video.addEventListener('seeked', done, { once: true });
      video.addEventListener('error', fail, { once: true });
      signal?.addEventListener('abort', abort, { once: true });
      video.currentTime = clamp(time, 0, Math.max(0, video.duration - 0.015));
    });
  }

  let redrawToken = 0;
  async function show(time, guides = true) {
    const token = ++redrawToken;
    const variant = getVariant();
    resize(variant, false);
    const { entry, duration } = location(variant, time);
    const element = media.get(entry?.segment.asset)?.element;
    if (element instanceof HTMLVideoElement) {
      const elapsed = Math.min(entry.motion, time - entry.start);
      try { await seekVideo(element, entry.segment.start + elapsed * entry.segment.speed); }
      catch { /* Missing frames retain the empty preview. */ }
    }
    if (token === redrawToken) draw(variant, time, entry, duration, guides);
  }

  function validateMedia(variant) {
    const sources = [...variant.segments.map((segment) => segment.asset), variant.music, variant.voice, variant.logo].filter(Boolean);
    if (!variant.segments.length) throw new Error('empty');
    if (sources.some((source) => !media.has(source))) throw new Error('missing');
  }

  async function run(variant, from, onTime, recording = false) {
    validateMedia(variant);
    const sequence = timeline(variant.segments);
    const duration = sequence.at(-1).end;
    resize(variant, recording);
    ++redrawToken;
    const controller = new AbortController();
    const { signal } = controller;
    current = controller;
    rejectPlayback = (error) => controller.abort(error);
    const music = media.get(variant.music)?.element;
    const voice = media.get(variant.voice)?.element;
    const tracks = [
      { ref: variant.music, gain: variant.musicGain, loop: true },
      { ref: variant.voice, gain: variant.voiceGain, loop: false }
    ].filter((track) => track.ref);
    try {
      for (const { ref, gain, loop } of tracks) {
        const element = media.get(ref).element;
        element.loop = loop;
        audioNode(element).volume.gain.value = gain;
        if (loop || from < element.duration) {
          element.currentTime = loop ? from % element.duration : from;
          await element.play();
        }
      }
      for (const entry of sequence.filter((item) => item.end > from)) {
        if (signal.aborted) throw signal.reason;
        const segment = entry.segment;
        const element = media.get(segment.asset).element;
        const video = element instanceof HTMLVideoElement ? element : null;
        const offset = Math.max(from - entry.start, 0);
        const sourceTime = segment.start + Math.min(offset, entry.motion) * segment.speed;
        if (video) {
          const { volume, compressor } = audioNode(video);
          volume.gain.value = segment.gain;
          compressor.ratio.value = variant.normalize ? 4 : 1;
          video.playbackRate = segment.speed;
          await seekVideo(video, sourceTime, signal);
          if (offset < entry.motion) await video.play();
        }
        if (signal.aborted) throw signal.reason;
        const startClock = performance.now() - offset * 1000;
        await new Promise((resolve, reject) => {
          let frame;
          function abort() {
            cancelAnimationFrame(frame);
            reject(signal.reason);
          }
          function tick(now) {
            const elapsed = (now - startClock) / 1000;
            const time = Math.min(entry.start + elapsed, entry.end);
            if (video) {
              if (elapsed >= entry.motion) video.pause();
              if (segment.fade) audioNode(video).volume.gain.value =
                segment.gain * clamp(Math.min(elapsed, entry.end - time) / segment.fade, 0, 1);
            }
            if (music && voice && variant.duck) {
              audioNode(music).volume.gain.value = variant.musicGain * (time < voice.duration ? 0.35 : 1);
            }
            draw(variant, time, entry, duration, !recording);
            onTime(time, duration);
            if (time >= entry.end) {
              signal.removeEventListener('abort', abort);
              resolve();
            } else frame = requestAnimationFrame(tick);
          }
          signal.addEventListener('abort', abort, { once: true });
          frame = requestAnimationFrame(tick);
        });
        video?.pause();
      }
    } finally {
      if (current === controller) {
        current = null;
        rejectPlayback = null;
        pauses();
      }
    }
  }

  async function playback(from, onTime) {
    await enableSound();
    await run(getVariant(), from, onTime);
  }

  async function record(variant, onTime, cancelled) {
    validateMedia(variant);
    if (!window.MediaRecorder || !canvas.captureStream) throw new Error('unsupported');
    await enableSound();
    resize(variant, true);
    const stream = canvas.captureStream(30);
    for (const track of destination.stream.getAudioTracks()) stream.addTrack(track);
    const mimeType = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, { ...(mimeType && { mimeType }), videoBitsPerSecond: 6_000_000 });
    const chunks = [];
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    let recorderError;
    let cover;
    recorder.addEventListener('error', (event) => { recorderError = event.error; stop(); });
    const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve, { once: true }));
    try {
      const first = location(variant, 0);
      const element = media.get(first.entry.segment.asset).element;
      if (element instanceof HTMLVideoElement) await seekVideo(element, first.entry.segment.start);
      draw(variant, 0, first.entry, first.duration, false);
      cover = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (cancelled?.()) throw new DOMException('Stopped', 'AbortError');
      recorder.start(250);
      await run(variant, 0, onTime, true);
      if (recorderError) throw recorderError;
    } finally {
      if (recorder.state !== 'inactive') {
        recorder.stop();
        await stopped;
      }
      for (const track of stream.getVideoTracks()) track.stop();
    }
    const blob = new Blob(chunks, { type: recorder.mimeType });
    if (!blob.size) throw new Error('empty');
    return { blob, cover, extension: blob.type.startsWith('video/mp4') ? 'mp4' : 'webm' };
  }

  async function audioTrack() {
    await enableSound();
    return destination.stream.getAudioTracks()[0].clone();
  }

  return { show, playback, record, stop, audioTrack };
}
