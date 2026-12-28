import * as THREE from "three";
export type Tone = "paper" | "ink" | "red";
export type P3 = [number, number, number];

/** What a scene draws with: on paper (createSvgPen) or live (createPen). */
export interface Pen {
  /** A solid: paper by default, creases inked, outlined when `round`. Glass shows what is behind it. */
  solid(into: THREE.Object3D, geometry: THREE.BufferGeometry, options?: {
    tone?: Tone;
    round?: boolean;
    line?: Tone;
    glass?: boolean;
  }): THREE.Group;
  /** A stroke through points; `closed` joins the ends. */
  stroke(into: THREE.Object3D, points: P3[], closed?: boolean, tone?: Tone): THREE.Object3D;
}

export declare function circle(cx: number, cy: number, r: number, z?: number, ry?: number, n?: number): P3[];

export interface Drawing {
  strokes: {
    tone: Tone;
    d: string;
  }[];
  fills: {
    tone: Tone;
    d: string;
  }[];
}

/** A pen that only remembers. Same calls as createPen, so any object works. */
export declare function createSvgPen(): Pen;

/** What `root` looks like from the front. `scale` and `x`,`y` place it on the page. */
export declare function drawSvg(root: THREE.Object3D, { scale, x, y, tolerance }?: {
  scale?: number | undefined;
  tolerance?: number | undefined;
  x?: number | undefined;
  y?: number | undefined;
}): Drawing;

/** Where a scene goes on a 1600x900 cover: centred in the part no one crops
  (dev.to keeps the middle 672 of its 900 rows). */
export declare function fitCover(root: THREE.Object3D): {
  mid: THREE.Vector2;
  scale: number;
};

export declare function drawCover(root: THREE.Object3D): Drawing;

/** The drawing as a file, in the colours given: the ground, the fills, then the strokes. */
export declare function toSvg(drawing: Drawing, colours: Record<Tone, string>, { width, height, stroke }?: {
  height?: number | undefined;
  stroke?: number | undefined;
  width?: number | undefined;
}): string;
