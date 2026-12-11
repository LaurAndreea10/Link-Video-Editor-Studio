const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});
const encoder = new TextEncoder();

export async function makeZip(files) {
  const local = [], central = [];
  let offset = 0, centralSize = 0;
  for (const [filename, value] of files) {
    const name = encoder.encode(filename);
    const data = typeof value === 'string' ? encoder.encode(value) : new Uint8Array(await value.arrayBuffer());
    if (offset + data.length > 0xffffffff) throw new Error('ZIP exceeds 4 GB');
    let crc = 0xffffffff;
    for (const byte of data) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
    crc = (crc ^ 0xffffffff) >>> 0;
    const entry = new DataView(new ArrayBuffer(30));
    entry.setUint32(0, 0x04034b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 0x0800, true);
    entry.setUint32(14, crc, true);
    entry.setUint32(18, data.length, true);
    entry.setUint32(22, data.length, true);
    entry.setUint16(26, name.length, true);
    const directory = new DataView(new ArrayBuffer(46));
    directory.setUint32(0, 0x02014b50, true);
    directory.setUint16(4, 20, true);
    new Uint8Array(directory.buffer).set(new Uint8Array(entry.buffer).subarray(4, 30), 6);
    directory.setUint32(42, offset, true);
    local.push(entry.buffer, name, data);
    central.push(directory.buffer, name);
    offset += 30 + name.length + data.length;
    centralSize += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...local, ...central, end.buffer], { type: 'application/zip' });
}
