// Bakes the FreeSurfer fsaverage5 pial surface (GIFTI, via nilearn) into public/cortex.bin.
// Usage: node tools/bake-cortex.mjs <dir with {pial,sulc}_{left,right}.gii.gz>
// Layout: u32 vertsPerHemisphere, u32 indexCount,
//         i16 xyz[2 * verts] (0.01 mm), u8 sulcalDepth[2 * verts], pad to 2, u16 index[indexCount] (left winding)
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, inflateSync } from 'node:zlib';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Pass the directory that holds the .gii.gz files');

function arrays(name) {
  const xml = gunzipSync(readFileSync(path.join(dir, name))).toString('utf8');
  return [...xml.matchAll(/<DataArray([^>]*)>[\s\S]*?<Data>([\s\S]*?)<\/Data>/g)].map(([, attrs, data]) => {
    const raw = inflateSync(Buffer.from(data.trim(), 'base64'));
    const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    return attrs.includes('INT32') ? new Int32Array(buf) : new Float32Array(buf);
  });
}

const [lp, li] = arrays('pial_left.gii.gz');
const [rp, ri] = arrays('pial_right.gii.gz');
const sulc = [arrays('sulc_left.gii.gz')[0], arrays('sulc_right.gii.gz')[0]];
const verts = lp.length / 3;

const key = (ix) => {
  const out = new Set();
  for (let i = 0; i < ix.length; i += 3) out.add([ix[i], ix[i + 1], ix[i + 2]].sort((a, b) => a - b).join());
  return out;
};
const rightFaces = key(ri);
for (const face of key(li)) if (!rightFaces.has(face)) throw new Error('Hemispheres do not share topology');

const header = Buffer.from(Uint32Array.of(verts, li.length).buffer);
const pos = new Int16Array(verts * 6);
[...lp, ...rp].forEach((v, i) => (pos[i] = Math.round(v * 100)));
const depth = new Uint8Array(verts * 2);
sulc.forEach((s, h) => s.forEach((v, i) => (depth[h * verts + i] = Math.round((Math.max(-1.5, Math.min(1.5, v)) / 3 + 0.5) * 255))));
const out = Buffer.concat([header, Buffer.from(pos.buffer), Buffer.from(depth.buffer), Buffer.from(Uint16Array.from(li).buffer)]);
writeFileSync(new URL('../public/cortex.bin', import.meta.url), out);

let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i] / 100); hi[i % 3] = Math.max(hi[i % 3], pos[i] / 100); }
console.log({ verts, tris: li.length / 3, bytes: out.length, lo, hi, sulcRange: [Math.min(...sulc[0]), Math.max(...sulc[0])] });
