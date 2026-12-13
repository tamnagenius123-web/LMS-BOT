// SK03.10/SK03.11 fixture rasters: node tests/fixtures/sk03/generate-rasters.mjs
// Deterministic PNGs drawn in plain Node (no browser, no download, no stock) from the synthetic SK03.5 course source
// (tests/slide-deck-fixture.ts, "uploads/ds-week8" r3): the week-8 graph and its BFS/DFS visiting orders. Each image is
// sized to the slot it fills and recorded in manifest.json with its source binding, focal point and sha256.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const root = dirname(fileURLToPath(import.meta.url));
const SOURCE = { artifactId: "uploads/ds-week8", revisionId: "r3" };

// ---------- minimal RGB rasterizer ----------
function canvas(w, h, bg) {
  const px = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) px.set(bg, i * 3);
  return { w, h, px };
}
function dot(c, x, y, rgb) {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  c.px.set(rgb, (y * c.w + x) * 3);
}
function disc(c, cx, cy, r, rgb) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++)
    for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) dot(c, x, y, rgb);
}
function line(c, x0, y0, x1, y1, width, rgb) {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let i = 0; i <= steps; i++) disc(c, x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, width / 2, rgb);
}
function rect(c, x, y, w, h, rgb) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) dot(c, xx, yy, rgb);
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let v = n;
  for (let k = 0; k < 8; k++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
  return v >>> 0;
});
const crc = buf => { let v = 0xffffffff; for (const b of buf) v = crcTable[(v ^ b) & 0xff] ^ (v >>> 8); return (v ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}
function png(c) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(c.w, 0); ihdr.writeUInt32BE(c.h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((c.w * 3 + 1) * c.h);
  for (let y = 0; y < c.h; y++) raw.set(c.px.subarray(y * c.w * 3, (y + 1) * c.w * 3), y * (c.w * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// ---------- the week-8 graph (source line 1: vertices and edges) ----------
// Vertices in unit coordinates; edges of an undirected graph. Visiting orders from vertex 0 (source lines 2–4).
const V = [[0.18, 0.5], [0.4, 0.22], [0.4, 0.78], [0.62, 0.22], [0.62, 0.78], [0.84, 0.5]];
const E = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 5], [1, 2]];
const BFS_LAYER = [0, 1, 1, 2, 2, 3]; // distance from vertex 0
const DFS_ORDER = [0, 1, 3, 5, 4, 2];
const PAPER = [246, 246, 243], INK = [40, 44, 52], EDGE = [150, 156, 166];
const LAYER = [[40, 44, 52], [70, 90, 160], [90, 130, 190], [140, 170, 210]];

// `area` is the vertical band [top, bottom] the drawing occupies (the cover keeps it above its text band).
function graph(w, h, kind, area = [0.08, 0.92], pad = 0.08) {
  const c = canvas(w, h, PAPER);
  const sx = x => Math.round((pad + x * (1 - 2 * pad)) * w), sy = y => Math.round((area[0] + y * (area[1] - area[0])) * h);
  const r = Math.max(6, Math.round(Math.min(w, h) * 0.06));
  for (const [a, b] of E) line(c, sx(V[a][0]), sy(V[a][1]), sx(V[b][0]), sy(V[b][1]), Math.max(2, r / 4), EDGE);
  if (kind === "dfs") for (let i = 1; i < DFS_ORDER.length; i++) {
    const a = V[DFS_ORDER[i - 1]], b = V[DFS_ORDER[i]];
    line(c, sx(a[0]), sy(a[1]), sx(b[0]), sy(b[1]), Math.max(3, r / 2.5), LAYER[1]);
  }
  V.forEach(([x, y], i) => {
    disc(c, sx(x), sy(y), r, kind === "bfs" ? LAYER[BFS_LAYER[i]] : INK);
    disc(c, sx(x), sy(y), r * 0.45, PAPER);
  });
  if (kind === "bfs") BFS_LAYER.forEach((_, i) => rect(c, Math.round(w * 0.05) + i * Math.round(w * 0.02), Math.round(h * 0.9), Math.round(w * 0.015), Math.round(h * 0.03), LAYER[BFS_LAYER[i]]));
  return c;
}

// ---------- fixtures: one per slot, at the slot's size ----------
const fixtures = [
  // Cover: the graph sits in the top 58% so the opaque text band (y >= 440 of 720) never covers it.
  { dir: "photo-cover", name: "graph-cover.png", w: 1280, h: 720, kind: "graph", area: [0.06, 0.56], focal: { x: 0.5, y: 0.31 }, depicts: "the week-8 graph (source p. 1)", anchor: 1 },
  { dir: "photo-cover", name: "bfs-section.png", w: 530, h: 720, kind: "bfs", focal: { x: 0.5, y: 0.5 }, depicts: "BFS layers from vertex 0 (source p. 2)", anchor: 2 },
  { dir: "photo-cover", name: "bfs-layers.png", w: 466, h: 440, kind: "bfs", focal: { x: 0.5, y: 0.5 }, depicts: "BFS layers from vertex 0 (source p. 2)", anchor: 2 },
  { dir: "photo-cover", name: "dfs-path.png", w: 466, h: 440, kind: "dfs", focal: { x: 0.5, y: 0.5 }, depicts: "DFS visiting path from vertex 0 (source p. 3)", anchor: 3 },
  { dir: "photo-cover", name: "undersized-cover.png", w: 320, h: 180, kind: "graph", focal: { x: 0.5, y: 0.5 }, depicts: "deliberately undersized copy for the refusal case", anchor: 1 },
  { dir: "academic", name: "figure-bfs-dfs.png", w: 672, h: 420, kind: "dfs", focal: null, depicts: "BFS vs DFS visiting order (source p. 3–4)", anchor: 3 },
];
const manifest = {};
for (const f of fixtures) {
  const bytes = png(graph(f.w, f.h, f.kind === "graph" ? "plain" : f.kind, f.area));
  const path = join(root, f.dir, f.name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  (manifest[f.dir] ??= []).push({ file: f.name, width: f.w, height: f.h, bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"), focal: f.focal, depicts: f.depicts,
    source: { ...SOURCE, anchor: { kind: "page", page: f.anchor } }, generator: "tests/fixtures/sk03/generate-rasters.mjs" });
}
for (const [dir, entries] of Object.entries(manifest))
  writeFileSync(join(root, dir, "manifest.json"), JSON.stringify({ images: entries }, null, 2) + "\n");
console.log(JSON.stringify(Object.fromEntries(Object.entries(manifest).map(([d, es]) => [d, es.map(e => `${e.file} ${e.width}x${e.height} ${e.bytes}B`)])), null, 1));
