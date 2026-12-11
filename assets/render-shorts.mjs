import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const formats = {
  '9:16': [1080, 1920],
  '1:1': [1080, 1080],
  '16:9': [1920, 1080]
};

function milliseconds(value) {
  const match = /^(?:(\d+):)?(\d+):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(value.trim());
  if (!match) return NaN;
  return ((Number(match[1] || 0) * 60 + Number(match[2])) * 60 +
    Number(match[3])) * 1000 + Number((match[4] || '').padEnd(3, '0'));
}

function srtTime(ms) {
  const seconds = Math.floor(ms / 1000);
  const fields = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return fields.map((field) => String(field).padStart(2, '0')).join(':') +
    ',' + String(ms % 1000).padStart(3, '0');
}

function trimCaptions(srt, from, to) {
  const cues = [];
  for (const block of srt.trim().split(/\r?\n\s*\r?\n/)) {
    const [, range, ...lines] = block.split(/\r?\n/);
    const bounds = range?.split(/\s+-->\s+/);
    if (bounds?.length !== 2) continue;
    const start = Math.max(from, milliseconds(bounds[0]));
    const end = Math.min(to, milliseconds(bounds[1]));
    if (!(end > start) || !lines.length) continue;
    cues.push(`${cues.length + 1}\n${srtTime(start - from)} --> ${srtTime(end - from)}\n${lines.join('\n')}`);
  }
  return cues.length ? cues.join('\n\n') + '\n' : '';
}

try {
  const [, , input, selection = 'all'] = process.argv;
  if (!input) throw new Error('Usage: node render-shorts.mjs <local-video-file> [short-number|all]');
  const readPack = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
  const { shorts } = JSON.parse(readPack('shorts.json'));
  const { srt = {} } = JSON.parse(readPack('captions.json'));
  if (!Array.isArray(shorts) || !shorts.length) throw new Error('The pack does not contain shorts.');
  const selected = selection === 'all' ? shorts.map((_, index) => index) : [Number(selection) - 1];
  if (selected.some((index) => !Number.isInteger(index) || index < 0 || index >= shorts.length)) {
    throw new Error('Select an existing short number or all.');
  }
  const inputPath = resolve(input);
  const duration = Number(execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', inputPath
  ], { encoding: 'utf8' }));
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Could not read the source video duration.');
  const jobs = selected.map((index) => {
    const short = shorts[index];
    const [from, to] = String(short.range).split(/\s*[-–—]\s*/).map(milliseconds);
    if (!(from >= 0 && to > from && to <= Math.round(duration * 1000))) {
      throw new Error(`Short ${index + 1} has a range outside the source duration. Edit it in Studio first.`);
    }
    return { index, from, to, dimensions: formats[short.format] || formats['9:16'] };
  });
  const output = resolve('output');
  mkdirSync(output, { recursive: true });
  for (const { index, from, to, dimensions } of jobs) {
    const [width, height] = dimensions;
    const name = `short-${index + 1}`;
    const filter = `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
    execFileSync('ffmpeg', [
      '-nostdin', '-y', '-v', 'error', '-ss', (from / 1000).toFixed(3), '-i', inputPath,
      '-t', ((to - from) / 1000).toFixed(3), '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', filter, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      '-movflags', '+faststart', join(output, name + '.mp4')
    ], { stdio: 'inherit' });
    for (const [language, captions] of Object.entries(srt)) {
      if (!/^[a-z]{2}(?:-[a-zA-Z0-9]+)*$/.test(language) || typeof captions !== 'string') continue;
      writeFileSync(join(output, `${name}.${language}.srt`), trimCaptions(captions, from, to));
    }
    console.log(`Rendered ${name}.mp4`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
