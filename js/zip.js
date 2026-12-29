// Kleines ZIP ohne Bibliothek. Schreibt unkomprimiert (Fotos sind schon JPEG),
// liest auch komprimierte Archive, falls die Datei unterwegs neu gepackt wurde.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

export function makeZip(files, now = new Date()) {
  const enc = new TextEncoder(), parts = [], central = [];
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
  let pos = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : new Uint8Array(f.data), crc = crc32(data);
    const head = (sig, extra) => {
      const v = new DataView(new ArrayBuffer(extra ? 46 : 30)); let o = 0;
      const w = (n, x) => { n === 4 ? v.setUint32(o, x, true) : v.setUint16(o, x, true); o += n; };
      w(4, sig); if (extra) w(2, 20);
      w(2, 20); w(2, 0x800); w(2, 0); w(2, time); w(2, date); w(4, crc); w(4, data.length); w(4, data.length); w(2, name.length); w(2, 0);
      if (extra) { w(2, 0); w(2, 0); w(2, 0); w(4, 0); w(4, pos); }
      return new Uint8Array(v.buffer);
    };
    central.push(head(0x02014b50, true), name);
    const h = head(0x04034b50, false);
    parts.push(h, name, data); pos += h.length + name.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, pos, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

export async function readZip(buffer) {
  const v = new DataView(buffer), u8 = new Uint8Array(buffer), dec = new TextDecoder(), out = new Map();
  let e = buffer.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Das ist keine ZIP-Datei.');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Die ZIP-Datei ist beschädigt.');
    const method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    let data = u8.slice(from, from + size);
    if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (method !== 0) throw new Error('Die ZIP-Datei nutzt ein unbekanntes Format.');
    if (crc32(data) !== crc) throw new Error(`Die Datei ${name} in der Sicherung ist beschädigt.`);
    out.set(name, data);
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
