// A scene from objects.mjs, live: paper faces and one ink line for every edge and
// outline, whatever the angle. The stage is transparent, renders only when
// something moves, and reads its colours from tokens.css, so it follows the theme.
// Browser only. Load it lazily, after the SVG has drawn itself.
import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";

export function readColours() {
  const css = getComputedStyle(document.documentElement);
  const get = (n) => new THREE.Color(css.getPropertyValue(n).trim());
  return { bg: get("--di-bg"), fg: get("--di-fg"), accent: get("--di-accent") };
}

export function createStage(host,
  /** The world box that always fits in the host, whatever its shape. */
  view, tick, onColours,
  /** How far the canvas spills over its box, so nothing is cut at the edge. */
  bleed = 0) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  }
  catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const canvas = renderer.domElement;
  const size = `${(1 + bleed * 2) * 100}%`;
  canvas.style.cssText = `position:absolute;left:${-bleed * 100}%;top:${-bleed * 100}%;width:${size};height:${size};max-width:none;display:block;pointer-events:none`;
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -4000, 4000);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0;
  let last = 0;
  let visible = true;
  const frame = (now) => {
    raf = 0;
    const dt = Math.min((now - (last || now)) / 1000, 0.05);
    last = now;
    const more = tick(dt, now);
    renderer.render(scene, camera);
    if (more && visible)
      raf = requestAnimationFrame(frame);
    else
      last = 0;
  };
  const wake = () => {
    if (!raf && visible)
      raf = requestAnimationFrame(frame);
  };
  const resize = () => {
    const k = 1 + bleed * 2;
    const w = host.clientWidth * k;
    const h = host.clientHeight * k;
    if (!w || !h)
      return;
    renderer.setSize(w, h, false);
    const scale = Math.max((view.w * k) / w, (view.h * k) / h);
    camera.left = (-w * scale) / 2;
    camera.right = (w * scale) / 2;
    camera.top = (h * scale) / 2;
    camera.bottom = (-h * scale) / 2;
    camera.updateProjectionMatrix();
    wake();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible)
      wake();
  });
  io.observe(host);
  const recolour = () => {
    onColours(readColours());
    wake();
  };
  const mo = new MutationObserver(recolour);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", recolour);
  // After the caller has the stage in hand and has built its scene.
  queueMicrotask(recolour);
  return {
    scene,
    camera,
    canvas,
    reduced,
    wake,
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      scheme.removeEventListener("change", recolour);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh)
          o.geometry.dispose();
      });
      renderer.dispose();
      canvas.remove();
    },
  };
}

/** `size` is the line, in the scene's own units. */
export function createPen(size) {
  const face = (extra = {}) => new THREE.MeshBasicMaterial({
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2,
    side: THREE.DoubleSide,
    ...extra,
  });
  const faces = { paper: face(), ink: face(), red: face() };
  const lines = {
    paper: new LineMaterial({ linewidth: size }),
    ink: new LineMaterial({ linewidth: size }),
    red: new LineMaterial({ linewidth: size }),
  };
  const shell = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
  const width = { value: 1 };
  shell.onBeforeCompile = (s) => {
    s.uniforms.uWidth = width;
    s.vertexShader = `uniform float uWidth;\n${s.vertexShader}`.replace("#include <begin_vertex>", "vec3 transformed = position + normal * uWidth;");
  };
  const segments = (positions, tone) => new LineSegments2(new LineSegmentsGeometry().setPositions(Float32Array.from(positions)), lines[tone]);
  return {
    /** A solid: paper by default, creases inked, outlined when `round`. */
    solid(into, geometry, { tone = "paper", round = false, line = "ink", glass = false, } = {}) {
      const part = new THREE.Group();
      if (!glass)
        part.add(new THREE.Mesh(geometry, faces[tone]));
      if (round)
        part.add(new THREE.Mesh(geometry, shell));
      const edges = new THREE.EdgesGeometry(geometry, 32).getAttribute("position");
      if (edges.count)
        part.add(segments(edges.array, line));
      into.add(part);
      return part;
    },
    /** A stroke through points; `closed` joins the ends. */
    stroke(into, points, closed = false, tone = "ink") {
      const out = [];
      const all = closed ? [...points, points[0]] : points;
      for (let i = 1; i < all.length; i++)
        out.push(...all[i - 1], ...all[i]);
      const s = segments(out, tone);
      into.add(s);
      return s;
    },
    /** The line is `size` in world units, so it scales with the drawing, as an SVG's does. */
    setScale(unitsPerPx) {
      width.value = size;
      for (const l of Object.values(lines))
        l.linewidth = size / unitsPerPx;
    },
    /** Paper turns red, and back. The ink stays ink. */
    tint(thing, red) {
      thing.traverse((o) => {
        if (!(o instanceof THREE.Mesh))
          return;
        if (red && o.material === faces.paper)
          o.material = faces.red;
        else if (!red && o.material === faces.red)
          o.material = faces.paper;
      });
    },
    colour(c) {
      faces.paper.color.copy(c.bg);
      faces.ink.color.copy(c.fg);
      faces.red.color.copy(c.accent);
      lines.paper.color.copy(c.bg);
      lines.ink.color.copy(c.fg);
      lines.red.color.copy(c.accent);
      shell.color.copy(c.fg);
    },
  };
}
