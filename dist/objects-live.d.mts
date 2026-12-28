import * as THREE from "three";
import type { Pen } from "./objects.mjs";

export interface Colours {
  bg: THREE.Color;
  fg: THREE.Color;
  accent: THREE.Color;
}

export interface Stage {
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  canvas: HTMLCanvasElement;
  reduced: boolean;
  /** Ask for a frame; `tick` keeps going for as long as it returns true. */
  wake: () => void;
  dispose: () => void;
}

export declare function readColours(): Colours;

export declare function createStage(host: HTMLElement,
  /** The world box that always fits in the host, whatever its shape. */
  view: {
  w: number;
  h: number;
}, tick: (dt: number, now: number) => boolean, onColours: (c: Colours) => void,
  /** How far the canvas spills over its box, so nothing is cut at the edge. */
  bleed?: number): Stage | null;

/** `size` is the line, in the scene's own units. */
export declare function createPen(size: number): LivePen;

/** A pen that draws live, and what its stage needs to keep the line and the inks right. */
export interface LivePen extends Pen {
  setScale(unitsPerPx: number): void;
  tint(thing: THREE.Object3D, red: boolean): void;
  colour(c: Colours): void;
}
