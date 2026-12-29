// Foto laden, verkleinern, Aufnahmezeit lesen, Zählerstand erkennen.
import { toGray, readMeter } from './ocr.js';
import { identify } from './label.js';

export function exifTime(buf) {
  try {
    const v = new DataView(buf); if (v.getUint16(0) !== 0xFFD8) return null;
    for (let p = 2; p < v.byteLength - 12;) {
      const m = v.getUint16(p), len = v.getUint16(p + 2);
      if (m === 0xFFE1 && v.getUint32(p + 4) === 0x45786966) {
        const t = p + 10, le = v.getUint16(t) === 0x4949, u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
        const find = (ifd, tag) => { for (let i = 0, n = u16(ifd); i < n; i++) if (u16(ifd + 2 + i * 12) === tag) return ifd + 2 + i * 12; };
        const sub = find(u32(4), 0x8769), e = sub && find(u32(sub + 8), 0x9003);
        if (!e) return null;
        let s = ''; for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(t + u32(e + 8) + i));
        const q = s.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/); if (!q) return null;
        const d = new Date(q[1], q[2] - 1, q[3], q[4], q[5], q[6]).getTime();
        return d > 1e12 && d < Date.now() + 864e5 ? d : null;
      }
      if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) return null;
      p += 2 + len;
    }
  } catch { /* unlesbare Metadaten sind kein Fehler */ }
  return null;
}

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
async function decode(blob) {
  const url = URL.createObjectURL(blob), img = new Image();
  try { img.src = url; await img.decode(); return img; } catch { throw new Error('Dieses Bild lässt sich nicht öffnen. Bitte ein JPEG- oder PNG-Foto wählen.'); } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}
function draw(img, max) {
  const f = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = canvas(Math.round(img.naturalWidth * f), Math.round(img.naturalHeight * f));
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
  return c;
}
const pause = () => new Promise(r => setTimeout(r, 30)); // Oberfläche zeichnen lassen

const gray = c => toGray(c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width, c.height);
// fine: dasselbe Foto in höherer Auflösung, für den Aufkleber und die kleine Registeranzeige
function recognise(c, quad, fine = c) {
  const { width: w, height: h } = c, r = readMeter(gray(c), quad);
  if (!r) return { quad: null, read: null, crop: null, seen: null };
  const f = fine.width / w, seen = r.usable ? identify(gray(fine), r.quad.map(p => [p[0] * f, p[1] * f]), r.fit) : null;
  return { seen, quad: r.quad.map(p => [p[0] / w, p[1] / h]), read: r.usable ? { text: r.text, value: r.value, sure: r.sure } : null, crop: cropUrl(r.warped) };
}
// Entzerrtes, aufgehelltes Display zum Vergleichen
function cropUrl({ w, h, d }) {
  const s = Float32Array.from(d).sort(), lo = s[s.length * 0.01 | 0], hi = s[s.length * 0.93 | 0], c = canvas(w, h), x = c.getContext('2d'), im = x.createImageData(w, h);
  for (let i = 0; i < d.length; i++) { const v = 255 * Math.min(1, Math.max(0, (d[i] - lo) / (hi - lo || 1))) ** 0.75; im.data.set([v * .93, v, v * .9, 255], i * 4); }
  x.putImageData(im, 0, 0);
  return c.toDataURL('image/jpeg', 0.75);
}

export async function importPhoto(file) {
  const taken = exifTime(await file.arrayBuffer()), img = await decode(file), c = draw(img, 1600);
  await pause();
  const r = recognise(c, null, draw(img, 2600)), blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
  return { bytes: await blob.arrayBuffer(), type: 'image/jpeg', taken, ...r };
}
export async function rereadPhoto(photo, quad) {
  const c = draw(await decode(new Blob([photo.bytes], { type: photo.type })), 1600);
  await pause();
  const r = recognise(c, quad?.map(p => [p[0] * c.width, p[1] * c.height]));
  return { ...photo, ...r, quad: quad || r.quad };
}
