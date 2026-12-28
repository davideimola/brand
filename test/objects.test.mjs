import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { prepareDrawSvg } from "../src/draw.mjs";
import { createSvgPen, drawCover, drawSvg, toSvg } from "../src/objects.mjs";

const COLOURS = { paper: "#F7F5F0", ink: "#1C2233", red: "#C91F37" };
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const draw = (build) => {
  const scene = new THREE.Group();
  build(createSvgPen(), scene);
  return drawSvg(scene);
};
const points = (d) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

test("a box from the front is its outline, and paper needs no fill", () => {
  const { strokes, fills } = draw((pen, s) => pen.solid(s, box(100, 60, 40)));
  const all = strokes.flatMap((s) => points(s.d));
  assert.equal(Math.min(...all.map((p) => p[0])), -50);
  assert.equal(Math.max(...all.map((p) => p[1])), 30);
  assert.deepEqual(fills, []);
});

test("what stands in front hides the line behind it", () => {
  const line = (z) =>
    draw((pen, s) => {
      pen.solid(s, box(40, 40, 10));
      pen.stroke(s, [[-60, 0, z], [60, 0, z]], false, "red");
    }).strokes.filter((s) => s.tone === "red");
  assert.equal(line(20).length, 1);
  const cut = line(-20);
  assert.equal(cut.length, 2);
  for (const [x] of cut.flatMap((s) => points(s.d))) assert.ok(Math.abs(x) >= 19);
});

test("glass has an outline but hides nothing", () => {
  const { strokes } = draw((pen, s) => {
    pen.solid(s, box(40, 40, 10), { glass: true });
    pen.stroke(s, [[-60, 0, -20], [60, 0, -20]], false, "red");
  });
  assert.equal(strokes.filter((s) => s.tone === "red").length, 1);
});

test("a round outline is one stroke, so it traces in one go", () => {
  const { strokes } = draw((pen, s) =>
    pen.solid(s, new THREE.SphereGeometry(30, 28, 20), { round: true })
  );
  assert.equal(strokes.length, 1);
});

test("a cover is centred, inside the rows dev.to keeps", () => {
  const scene = new THREE.Group();
  createSvgPen().solid(scene, box(100, 300, 40, 500, 900, 0));
  const all = drawCover(scene).strokes.flatMap((s) => points(s.d));
  const ys = all.map((p) => p[1]);
  const xs = all.map((p) => p[0]);
  assert.ok(Math.min(...ys) >= 114 && Math.max(...ys) <= 786);
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 800) < 2);
});

test("the file uses only the colours given, and can draw itself", () => {
  const scene = new THREE.Group();
  const pen = createSvgPen();
  scene.rotation.set(0.35, -0.6, 0);
  pen.solid(scene, box(120, 80, 80));
  pen.solid(scene, box(30, 20, 30, 0, 50, 0), { tone: "red" });
  const svg = toSvg(drawCover(scene), COLOURS);
  const used = new Set(svg.match(/#[0-9A-F]{6}/g));
  assert.deepEqual([...used].sort(), Object.values(COLOURS).sort());
  const ready = prepareDrawSvg(svg, [COLOURS.red], COLOURS.paper);
  assert.ok(ready.includes("data-draw"));
  assert.ok(ready.includes("data-accent"));
});
