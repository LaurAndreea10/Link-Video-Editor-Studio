export const id = () => crypto.randomUUID();
export const round = (seconds) => Math.round(seconds * 1000) / 1000;
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const ratios = { '9:16': [9, 16], '1:1': [1, 1], '16:9': [16, 9] };
export const languages = ['ro', 'en', 'es', 'fr'];

export function makeVariant(name) {
  return {
    id: id(), name, segments: [], captions: [], notes: [], checks: [],
    ratio: '9:16', resolution: 720, platform: 'reels', captionLanguage: 'ro', burn: true,
    title: '', cta: '', logo: '', color: '#c8f287', music: '', voice: '', musicGain: 0.25,
    voiceGain: 1, duck: true, normalize: false, safe: false
  };
}

export function makeProject(name) {
  return { id: id(), name, assets: [], variants: [makeVariant(name)], versions: [], archived: false };
}

export function makeSegment(asset) {
  return {
    id: id(), asset: asset.id, start: 0, end: Math.min(asset.duration, 15), speed: 1,
    fit: 'contain', x: 50, y: 50, gain: 1, fade: 0, freeze: 0, label: '', mask: false,
    focus: false
  };
}

export function timeline(segments) {
  let total = 0;
  return segments.map((segment) => {
    const start = total;
    const motion = (segment.end - segment.start) / segment.speed;
    total += motion + segment.freeze;
    return { segment, start, end: total, motion };
  });
}

export function timestamp(seconds, separator = ',') {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const parts = [ms / 3600000, ms / 60000 % 60, ms / 1000 % 60];
  return parts.map((value) => String(Math.floor(value)).padStart(2, '0')).join(':') +
    separator + String(ms % 1000).padStart(3, '0');
}

export function parseCaptions(text, language) {
  const time = '(?:(\\d+):)?([0-5]?\\d):([0-5]\\d)[.,](\\d{3})';
  const timing = new RegExp(`^${time}\\s+-->\\s+${time}(?:\\s.*)?$`);
  function seconds(parts) {
    return Number(parts[0] || 0) * 3600 + Number(parts[1]) * 60 +
      Number(parts[2]) + Number(parts[3]) / 1000;
  }
  return text.replace(/^\uFEFF/, '').trim().split(/\r?\n[\t ]*\r?\n/).flatMap((block) => {
    const lines = block.split(/\r?\n/);
    const index = lines.findIndex((line) => timing.test(line.trim()));
    if (index < 0) return [];
    const match = timing.exec(lines[index].trim());
    const start = seconds(match.slice(1, 5)), end = seconds(match.slice(5, 9));
    const phrase = lines.slice(index + 1).join('\n').trim();
    return end > start && phrase ? [{ id: id(), start, end, text: phrase, language }] : [];
  });
}

export function captionSrt(captions, language, duration) {
  return captions.filter((cue) => cue.language === language && cue.start < duration && cue.text.trim())
    .sort((a, b) => a.start - b.start).map((cue, index) =>
      `${index + 1}\n${timestamp(cue.start)} --> ${timestamp(Math.min(duration, cue.end))}\n${cue.text.trim().replace(/\n\s*\n/g, '\n')}\n`
    ).join('\n');
}

export function cappedSegments(segments, limit) {
  return timeline(segments).filter((entry) => entry.start < limit).map(({ segment, start, end, motion }) => {
    const remaining = limit - start;
    if (end <= limit) return { ...segment, id: id() };
    return {
      ...segment, id: id(), end: round(segment.start + Math.min(motion, remaining) * segment.speed),
      freeze: round(Math.max(0, remaining - motion))
    };
  });
}

export function validateProject(project) {
  const finite = (n, min, max = 86400) => Number.isFinite(n) && n >= min && n <= max;
  const string = (value, max = 500) => typeof value === 'string' && value.length <= max;
  if (!project || !string(project.id, 100) || !string(project.name, 100) ||
      !Array.isArray(project.assets) || project.assets.length > 200 ||
      !Array.isArray(project.variants) || !project.variants.length || project.variants.length > 50) return false;
  const assets = new Map(project.assets.map((asset) => [asset?.id, asset]));
  if (assets.size !== project.assets.length || project.assets.some((asset) =>
    !asset || !string(asset.id, 100) || !string(asset.name) || !['video', 'audio', 'image'].includes(asset.kind) ||
    !finite(asset.duration, 0.001) || !finite(asset.size, 0, Number.MAX_SAFE_INTEGER))) return false;
  return project.variants.every((variant) => {
    if (!variant || !string(variant.id, 100) || !string(variant.name, 100) ||
        !Object.hasOwn(ratios, variant.ratio) || ![540, 720, 1080].includes(variant.resolution) ||
        !languages.includes(variant.captionLanguage) || !Array.isArray(variant.segments) || variant.segments.length > 200 ||
        !Array.isArray(variant.captions) || variant.captions.length > 2000 ||
        !Array.isArray(variant.notes) || !Array.isArray(variant.checks) ||
        !string(variant.title) || !string(variant.cta) || !/^#[\da-f]{6}$/i.test(variant.color) ||
        !finite(variant.musicGain, 0, 1) || !finite(variant.voiceGain, 0, 1)) return false;
    return variant.segments.every((segment) => {
      const asset = assets.get(segment?.asset);
      return asset && asset.kind !== 'audio' && string(segment.id, 100) && finite(segment.start, 0) &&
        finite(segment.end, segment.start + 0.0005, asset.duration + 0.001) && finite(segment.speed, 0.25, 4) &&
        finite(segment.freeze, 0, 10) && finite(segment.gain, 0, 1) && finite(segment.fade, 0, 3) &&
        ['contain', 'cover', 'blur'].includes(segment.fit) && finite(segment.x, 0, 100) &&
        finite(segment.y, 0, 100) && string(segment.label);
    }) && variant.captions.every((cue) => cue && string(cue.id, 100) && string(cue.text, 2000) &&
      languages.includes(cue.language) && finite(cue.start, 0) && finite(cue.end, cue.start + 0.0005)) &&
      variant.notes.every((note) => note && string(note.id, 100) && string(note.text, 300) && finite(note.time, 0));
  });
}
