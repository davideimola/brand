// The brand's line drawings, built as objects. A scene is made of three.js
// geometry through a pen; this pen looks at it from the front, keeps only the
// lines you can see and gives them back as SVG strokes and fills. So a cover, a
// slide and a live 3D object (objects-live.mjs takes the same scene) come from
// the same hand, and the SVG can draw itself with draw.mjs. No DOM: runs in Node.
import * as THREE from "three";

export function circle(cx, cy, r, z = 0, ry = r, n = 28) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * ry, z];
  });
}

/** A pen that only remembers. Same calls as createPen, so any object works. */
export function createSvgPen() {
  return {
    solid(into, geometry, { tone = "paper", round = false, line = "ink", glass = false } = {}) {
      const part = new THREE.Group();
      const mesh = new THREE.Mesh(geometry);
      mesh.userData.solid = { tone, round, line, glass };
      part.add(mesh);
      into.add(part);
      return part;
    },
    stroke(into, points, closed = false, tone = "ink") {
      const o = new THREE.Object3D();
      o.userData.stroke = { tone, points: closed ? [...points, points[0]] : points };
      into.add(o);
      return o;
    },
  };
}
const CELL = 8;
const EPS = 1.3; // how far behind a surface a line may sit and still be on it

/** Triangles by the cells of the page they cover, to ask what hides a point. */
class Cover {
  cells = new Map();
  t = [];
  add(a, b, c) {
    const id = this.t.length;
    this.t.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    const cell = (n) => Math.floor(n / CELL);
    for (let x = cell(Math.min(a.x, b.x, c.x)); x <= cell(Math.max(a.x, b.x, c.x)); x++)
      for (let y = cell(Math.min(a.y, b.y, c.y)); y <= cell(Math.max(a.y, b.y, c.y)); y++) {
        const key = `${x},${y}`;
        const list = this.cells.get(key);
        if (list)
          list.push(id);
        else
          this.cells.set(key, [id]);
      }
  }
  /** 1 with something in front of the point, -1 with all of it behind, 0 with nothing there. */
  side(p) {
    const t = this.t;
    let side = 0;
    for (const i of this.cells.get(`${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`) ?? []) {
      const [ax, ay, bx, by, cx, cy] = [t[i], t[i + 1], t[i + 3], t[i + 4], t[i + 6], t[i + 7]];
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-6)
        continue;
      const v = ((p.x - ax) * (cy - ay) - (cx - ax) * (p.y - ay)) / area;
      const w = ((bx - ax) * (p.y - ay) - (p.x - ax) * (by - ay)) / area;
      if (v < 0 || w < 0 || v + w > 1)
        continue;
      if (t[i + 2] * (1 - v - w) + t[i + 5] * v + t[i + 8] * w > p.z + EPS)
        return 1;
      side = -1;
    }
    return side;
  }
  hides(p) {
    return this.side(p) > 0;
  }
}

/** Everything behind a box, as seen from the front. */
const shade = (box) => new THREE.Box3(new THREE.Vector3(box.min.x, box.min.y, Number.NEGATIVE_INFINITY), box.max);

/** Whether a shape lies behind `front`, for most of where the two overlap. */
function hidden(tris, front) {
  const N = 6;
  let vote = 0;
  for (const [a, b, c] of tris)
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N - i; j++) {
        const [v, w] = [(i + 1 / 3) / N, (j + 1 / 3) / N];
        vote += front.side(a
          .clone()
          .multiplyScalar(1 - v - w)
          .addScaledVector(b, v)
          .addScaledVector(c, w));
      }
  return vote > 0;
}

/** The outline of a patch of triangles: every edge two of them share cancels out. */
function outline(tris) {
  const key = (p) => `${Math.round(p.x * 50)},${Math.round(p.y * 50)},${Math.round(p.z * 50)}`;
  const edges = new Map();
  for (const [a, b, c] of tris) {
    const ccw = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y) > 0;
    const t = ccw ? [a, b, c] : [a, c, b];
    for (let i = 0; i < 3; i++) {
      const [p, q] = [t[i], t[(i + 1) % 3]];
      const [k, l] = [key(p), key(q)];
      if (k === l)
        continue;
      if (!edges.delete(`${l}|${k}`))
        edges.set(`${k}|${l}`, [p, q]);
    }
  }
  const from = new Map();
  for (const e of edges.values()) {
    const k = key(e[0]);
    from.set(k, [...(from.get(k) ?? []), e]);
  }
  const loops = [];
  for (const list of from.values())
    while (list.length) {
      const first = list.pop();
      const loop = [first[0]];
      const home = key(first[0]);
      let tip = first[1];
      while (key(tip) !== home) {
        loop.push(tip);
        const next = from.get(key(tip))?.pop();
        if (!next)
          break;
        tip = next[1];
      }
      loops.push(loop);
    }
  return loops;
}
const n1 = (n) => String(Math.round(n * 10) / 10);

/** Drop the points that a straight line would pass through anyway. */
function simplify(p, tolerance) {
  if (p.length < 3)
    return p;
  const [a, b] = [p[0], p[p.length - 1]];
  const ab = b.clone().sub(a);
  const len = ab.length();
  let far = 0;
  let at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const v = p[i].clone().sub(a);
    const d = len < 1e-6 ? v.length() : Math.abs(v.cross(ab)) / len;
    if (d > far) {
      far = d;
      at = i;
    }
  }
  if (far <= tolerance)
    return [a, b];
  return [
    ...simplify(p.slice(0, at + 1), tolerance).slice(0, -1),
    ...simplify(p.slice(at), tolerance),
  ];
}

/** Join pieces that share an end into lines a pen would draw in one go. */
function chain(segments, tolerance) {
  const key = (p) => `${Math.round(p.x * 4)},${Math.round(p.y * 4)}`;
  const seen = new Set();
  const pool = [];
  const ends = new Map();
  const index = (k, i) => {
    const s = ends.get(k) ?? new Set();
    s.add(i);
    ends.set(k, s);
  };
  for (const [a, b] of segments) {
    const [p, q] = [new THREE.Vector2(a.x, a.y), new THREE.Vector2(b.x, b.y)];
    const [k, l] = [key(p), key(q)];
    const id = [k, l].sort().join("|");
    if (k === l || seen.has(id))
      continue;
    seen.add(id);
    index(k, pool.length);
    index(l, pool.length);
    pool.push([p, q]);
  }
  const lines = [];
  for (let i = 0; i < pool.length; i++) {
    const first = pool[i];
    if (!first)
      continue;
    pool[i] = null;
    const line = [...first];
    for (const forward of [true, false]) {
      for (;;) {
        const tip = forward ? line[line.length - 1] : line[0];
        const before = forward ? line[line.length - 2] : line[1];
        const k = key(tip);
        const way = tip.clone().sub(before).normalize();
        let best = -1;
        let straight = 0.3; // never double back
        for (const j of ends.get(k) ?? []) {
          const s = pool[j];
          if (!s)
            continue;
          const other = key(s[0]) === k ? s[1] : s[0];
          const turn = other.clone().sub(tip).normalize().dot(way);
          if (turn > straight) {
            straight = turn;
            best = j;
          }
        }
        if (best < 0)
          break;
        const s = pool[best];
        const other = key(s[0]) === k ? s[1] : s[0];
        pool[best] = null;
        if (forward)
          line.push(other);
        else
          line.unshift(other);
      }
    }
    lines.push(line);
  }
  return weld(lines)
    .filter((l) => lengthOf(l) > 1.5)
    .map((l) => simplify(l, tolerance));
}
const lengthOf = (l) => l.reduce((sum, p, i) => (i ? sum + p.distanceTo(l[i - 1]) : 0), 0);
const SAME = 0.8; // closer than this, two lines are one under the same pen
const GAP = 2.2; // a break shorter than this is not one the eye can see

/** One stroke where the pieces of an outline overlap or almost touch, so it is
  drawn in one go instead of a dash at a time. */
function weld(pieces) {
  const inked = new Map();
  const covered = (p) => {
    const [x, y] = [Math.floor(p.x), Math.floor(p.y)];
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++)
        if (inked.get(`${i},${j}`)?.some((q) => q.distanceTo(p) < SAME))
          return true;
    return false;
  };
  const pool = [];
  for (const line of pieces.sort((a, b) => lengthOf(b) - lengthOf(a))) {
    const dots = line.flatMap((p, i) => {
      if (!i)
        return [p];
      const from = line[i - 1];
      const n = Math.max(1, Math.ceil(p.distanceTo(from) / 0.5));
      return Array.from({ length: n }, (_, k) => from.clone().lerp(p, (k + 1) / n));
    });
    let [a, b] = [0, dots.length - 1];
    while (a <= b && covered(dots[a]))
      a++;
    while (b > a && covered(dots[b]))
      b--;
    const rest = dots.slice(a, b + 1);
    if (rest.length < 2)
      continue;
    for (const p of rest) {
      const k = `${Math.floor(p.x)},${Math.floor(p.y)}`;
      inked.set(k, [...(inked.get(k) ?? []), p]);
    }
    pool.push(rest);
  }
  const out = [];
  for (let i = 0; i < pool.length; i++) {
    let line = pool[i];
    if (!line)
      continue;
    pool[i] = null;
    for (let turned = 0; turned < 2;) {
      const tip = line[line.length - 1];
      const way = tip
        .clone()
        .sub(line[Math.max(0, line.length - 5)])
        .normalize();
      let best = -1;
      let next = [];
      let score = 0.3; // never double back
      pool.forEach((s, j) => {
        if (!s)
          return;
        for (const t of [s, [...s].reverse()]) {
          if (t[0].distanceTo(tip) > GAP)
            continue;
          const onward = t[Math.min(4, t.length - 1)].clone().sub(t[0]).normalize().dot(way);
          if (onward > score)
            [best, next, score] = [j, t, onward];
        }
      });
      if (best < 0) {
        line = line.reverse();
        turned++;
        continue;
      }
      pool[best] = null;
      line = [...line, ...next];
    }
    // Back where it started: close the loop.
    const [first, last] = [line[0], line[line.length - 1]];
    if (lengthOf(line) > 12 && first.distanceTo(last) < GAP)
      line.push(first.clone());
    out.push(line);
  }
  return out;
}

/** What `root` looks like from the front. `scale` and `x`,`y` place it on the page. */
export function drawSvg(root, { scale = 1, x = 0, y = 0, tolerance = 0.18 } = {}) {
  root.updateMatrixWorld(true);
  const cover = new Cover();
  const lines = { paper: [], ink: [], red: [] };
  const bodies = [];
  root.traverse((o) => {
    const stroke = o.userData.stroke;
    if (stroke) {
      const p = stroke.points.map((q) => new THREE.Vector3(...q).applyMatrix4(o.matrixWorld));
      for (let i = 1; i < p.length; i++)
        lines[stroke.tone].push([p[i - 1], p[i]]);
    }
    const solid = o.userData.solid;
    if (!solid || !(o instanceof THREE.Mesh))
      return;
    const geo = o.geometry.clone();
    const crease = new THREE.EdgesGeometry(geo, 32).getAttribute("position");
    const at = (a, i) => new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld);
    // A flat patch laid on another solid has only its fill, as in the 3D pen.
    const bare = !geo.getAttribute("normal");
    if (!bare)
      for (let i = 0; i < crease.count; i += 2)
        lines[solid.line].push([at(crease, i), at(crease, i + 1)]);
    if (bare)
      geo.computeVertexNormals();
    const pos = geo.getAttribute("position");
    const nor = geo.getAttribute("normal");
    const turn = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
    const id = (i) => (geo.index ? geo.index.getX(i) : i);
    const tris = [];
    for (let i = 0; i < (geo.index?.count ?? pos.count); i += 3) {
      const tri = [0, 1, 2].map((k) => at(pos, id(i + k)));
      if (!solid.glass)
        cover.add(tri[0], tri[1], tri[2]);
      const face = tri[1].clone().sub(tri[0]).cross(tri[2].clone().sub(tri[0]));
      if (face.z > 1e-6 || bare)
        tris.push(tri);
      if (!solid.round)
        continue;
      // The outline of a round thing: where its surface turns away from us.
      const n = [0, 1, 2].map((k) => new THREE.Vector3()
        .fromBufferAttribute(nor, id(i + k))
        .applyMatrix3(turn)
        .normalize());
      const nz = n.map((v) => v.z);
      const cut = [];
      for (const [a, b] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ])
        if (nz[a] > 0 !== nz[b] > 0) {
          const t = nz[a] / (nz[a] - nz[b]);
          // Just outside the body, or it would hide its own outline.
          cut.push(tri[a]
            .clone()
            .lerp(tri[b], t)
            .addScaledVector(n[a].clone().lerp(n[b], t).normalize(), 0.6));
        }
      if (cut.length === 2)
        lines.ink.push([cut[0], cut[1]]);
    }
    const box = new THREE.Box3().setFromPoints(tris.flat());
    if (!solid.glass)
      bodies.push({ tone: solid.tone, bare, box, z: box.getCenter(new THREE.Vector3()).z, tris });
  });
  // Cut each line where something stands in front of it.
  const seen = (list) => list.flatMap(([a, b]) => {
    const n = Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) / 0.8));
    const out = [];
    let from = -1;
    for (let i = 0; i <= n; i++) {
      const open = i < n && !cover.hides(a.clone().lerp(b, (i + 0.5) / n));
      if (open && from < 0)
        from = i;
      if (!open && from >= 0) {
        out.push([a.clone().lerp(b, from / n), a.clone().lerp(b, i / n)]);
        from = -1;
      }
    }
    return out;
  });
  const at = (p) => `${n1(x + p.x * scale)} ${n1(y - p.y * scale)}`;
  const tones = ["ink", "paper", "red"];
  // Colour goes on from the back; paper only after a colour it stands in front of.
  const flat = (body) => outline(body.tris.filter(([a, b, c]) => !body.bare || !cover.hides(a.clone().add(b).add(c).divideScalar(3))))
    .map((loop) => {
    const p = loop.map((v) => new THREE.Vector2(v.x, v.y));
    return `M${simplify([...p, p[0]], tolerance)
      .slice(0, -1)
      .map(at)
      .join("L")}Z`;
  })
    .join("");
  const coloured = bodies.filter((b) => b.tone !== "paper").sort((a, b) => a.z - b.z);
  const masks = new Map();
  for (const body of coloured.length ? bodies.filter((b) => b.tone === "paper") : []) {
    const own = new Cover();
    for (const [a, b, c] of body.tris)
      own.add(a, b, c);
    const last = coloured.findLast((c) => c.box.intersectsBox(shade(body.box)) && hidden(c.tris, own));
    if (last)
      masks.set(last, [...(masks.get(last) ?? []), body]);
  }
  const fills = [];
  for (const body of coloured.flatMap((c) => [
    c,
    ...(masks.get(c) ?? []).sort((a, b) => a.z - b.z),
  ])) {
    const d = flat(body);
    if (d)
      fills.push({ tone: body.tone, d });
  }
  return {
    strokes: tones.flatMap((tone) => chain(seen(lines[tone]), tolerance).map((l) => ({ tone, d: `M${l.map(at).join("L")}` }))),
    fills,
  };
}

/** Where a scene goes on a 1600x900 cover: centred in the part no one crops
  (dev.to keeps the middle 672 of its 900 rows). */
export function fitCover(root) {
  const box = new THREE.Box2();
  for (const { d } of drawSvg(root).strokes)
    for (const m of d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g))
      box.expandByPoint(new THREE.Vector2(Number(m[1]), Number(m[2])));
  const size = box.getSize(new THREE.Vector2());
  const mid = box.getCenter(new THREE.Vector2());
  return { mid, scale: Math.min(3.9, 1340 / size.x, 620 / size.y) };
}

export function drawCover(root) {
  const { mid, scale } = fitCover(root);
  return drawSvg(root, {
    scale,
    x: 800 - mid.x * scale,
    y: 450 - mid.y * scale,
    tolerance: 0.5 / scale,
  });
}

/** The drawing as a file, in the colours given: the ground, the fills, then the strokes. */
export function toSvg(drawing, colours, { width = 1600, height = 900, stroke = 10 } = {}) {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `  <rect width="${width}" height="${height}" fill="${colours.paper}"/>`,
    ...drawing.fills.map((f) => `  <path d="${f.d}" fill="${colours[f.tone]}"/>`),
    `  <g fill="none" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">`,
    ...drawing.strokes.map((s) => `    <path d="${s.d}" stroke="${colours[s.tone]}"/>`),
    "  </g>",
    "</svg>\n",
  ].join("\n");
}
