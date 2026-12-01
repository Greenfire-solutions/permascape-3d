import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { LayerId, SiteObject } from '../lib/types';
import { LAYER_OF } from '../lib/types';
import { Grid, heightAt } from '../lib/terrain';
import { buildObject, ModelContext } from '../lib/models';
import { sunVector } from '../lib/sun';
import { insertNode, removeNode, midpoints, Pt } from '../lib/drawing';
import { Quad, squareToQuad, invert, groundToImage, onImage, centre, moveQuad, scaleQuad, rotateQuad, quadAngle, isConvex } from '../lib/imageLayers';

export type Tool =
  | 'select' | 'raise' | 'lower' | 'smooth' | 'flatten' | 'berm' | 'swale' | 'contour'
  | 'path' | 'zone' | 'measure' | 'water'
  | 'plant' | 'building' | 'greenhouse' | 'tank' | 'pond' | 'garden' | 'compost' | 'coop' | 'hive' | 'irrigation'
  | 'guild' | 'hedge' | 'fence' | 'keyline' | 'sector' | 'paddock' | 'boundary';

export const SCULPT_TOOLS: Tool[] = ['raise', 'lower', 'smooth', 'flatten'];
export const STROKE_TOOLS: Tool[] = ['berm', 'swale', 'path', 'hedge', 'fence', 'sector'];
/** Line tools that can be drawn freehand or as straight runs between clicked corners. */
export const LINE_TOOLS: Tool[] = ['fence', 'path', 'hedge', 'berm', 'swale'];
export const PLACE_TOOLS: Tool[] = ['plant', 'building', 'greenhouse', 'tank', 'pond', 'garden', 'compost', 'coop', 'hive', 'irrigation'];
const CLICK_TOOLS: Tool[] = ['contour', 'zone', 'measure', 'guild', 'keyline', 'paddock', 'boundary', ...PLACE_TOOLS];

export interface OverlayLine { points: [number, number][]; color: string; closed?: boolean; width?: number }

/** The corners of the selected line or shape, shown as handles you can drag. */
export interface EditShape { id: string; nodes: Pt[]; closed: boolean }
export interface Mods { shift: boolean; alt: boolean }

/** A picture being lined up with the land: drawn over everything on the ground, with handles. */
export interface AlignImage {
  id: string;
  image: HTMLImageElement | HTMLCanvasElement;
  corners: Quad;
  opacity: number;
  /** 'fit' moves, turns and resizes it whole; 'corners' pulls each corner on its own */
  mode: 'fit' | 'corners';
}

export interface WaterSettings {
  dropCount: number; speed: number; life: number; pooling: number; paused: boolean;
  rain: boolean; rainIntensity: number; irrigationRate: number; irrigationSpread: number; clearToken: number;
}

export interface ViewportHandle {
  setView: (v: 'top' | 'perspective' | 'reset' | 'north' | 'south') => void;
  screenshot: (maxWidth?: number, type?: string) => string;
  exportGLB: () => Promise<Blob>;
}

interface Props {
  grid: Grid;
  exaggeration: number;
  mapCanvas: HTMLCanvasElement;
  mapVersion: number;
  objects: SiteObject[];
  modelCtx: ModelContext;
  selectedId: string | null;
  layers: Record<LayerId, boolean>;
  tool: Tool;
  brush: { size: number; strength: number; flattenHeight: number; fixed: boolean; amount: number };
  sun: { azimuth: number; altitude: number };
  water: WaterSettings;
  showGrid: boolean;
  overlayLines: OverlayLine[];
  /** the active line tool draws straight runs between clicks instead of following the pointer */
  straight?: boolean;
  edit?: EditShape | null;
  onEditNodes?: (id: string, nodes: Pt[]) => void;
  /** where a dragged corner lands: snapped to other shapes, or angle-locked with Shift */
  snapNode?: (x: number, y: number, id: string, nodes: Pt[], i: number, mods: Mods) => Pt;
  onHeightsCommit: (h: Float32Array) => void;
  onSelectObject: (id: string) => void;
  onGroundClick: (x: number, y: number, e: PointerEvent) => void;
  onGroundDoubleClick: (x: number, y: number) => void;
  onStroke: (points: [number, number][]) => void;
  onHover: (p: { x: number; y: number; shift?: boolean; alt?: boolean } | null) => void;
  onMoveObject: (id: string, x: number, y: number) => void;
  onFlattenPick: (h: number) => void;
  align?: AlignImage | null;
  onAlign?: (corners: Quad) => void;
}

const Viewport3D = forwardRef<ViewportHandle, Props>((props, ref) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const three = useRef<any>({});

  // ---- one-time scene setup ----------------------------------------------------------
  useEffect(() => {
    const mount = mountRef.current!;
    const T = three.current;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, mount.clientWidth / mount.clientHeight, 0.1, 50000);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    mount.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.screenSpacePanning = false;

    const hemi = new THREE.HemisphereLight(0xdfefff, 0x4a4030, 0.7);
    scene.add(hemi);
    const sunLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.6;
    scene.add(sunLight, sunLight.target);

    const texture = new THREE.CanvasTexture(propsRef.current.mapCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const terrainMat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95, metalness: 0 });
    const terrain = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 1), terrainMat);
    terrain.rotation.x = -Math.PI / 2;
    terrain.receiveShadow = true;
    terrain.castShadow = true;
    scene.add(terrain);

    const skirt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#4a3826', roughness: 1, side: THREE.DoubleSide }));
    scene.add(skirt);

    const objectsGroup = new THREE.Group();
    scene.add(objectsGroup);
    const linesGroup = new THREE.Group();
    scene.add(linesGroup);

    const brushMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.94, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xa7de75, transparent: true, opacity: 0.9, depthTest: false }),
    );
    brushMesh.renderOrder = 20;
    brushMesh.visible = false;
    scene.add(brushMesh);

    const strokeLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xfde68a, depthTest: false, transparent: true }));
    strokeLine.renderOrder = 21;
    scene.add(strokeLine);

    // corner handles for the selected shape: white corners, small amber dots between them to add one
    const handlesGroup = new THREE.Group();
    handlesGroup.renderOrder = 40;
    scene.add(handlesGroup);
    const handleGeo = new THREE.SphereGeometry(1, 14, 10);
    const cornerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true });
    const cornerRing = new THREE.MeshBasicMaterial({ color: 0x1c1917, depthTest: false, transparent: true });
    const midMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, depthTest: false, transparent: true, opacity: 0.85 });
    const editLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xfde68a, depthTest: false, transparent: true }));
    editLine.renderOrder = 39;
    scene.add(editLine);

    // the picture being aligned: a second skin on the terrain whose shader stretches the picture
    // onto its four corners, so dragging a handle only changes one matrix, never the texture
    const alignMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, hinv: { value: new THREE.Matrix3() }, opacity: { value: 1 } },
      vertexShader: 'varying vec2 vLocal; void main() { vLocal = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform mat3 hinv; uniform float opacity; varying vec2 vLocal;
        void main() {
          vec3 q = hinv * vec3(vLocal, 1.0);
          if (q.z <= 0.0) discard;
          vec2 uv = q.xy / q.z;
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
          vec4 c = texture2D(map, uv);
          gl_FragColor = vec4(c.rgb, c.a * opacity);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    const alignMesh = new THREE.Mesh(terrain.geometry, alignMat);
    alignMesh.rotation.x = -Math.PI / 2;
    alignMesh.renderOrder = 10;
    alignMesh.visible = false;
    scene.add(alignMesh);
    const alignGroup = new THREE.Group();
    scene.add(alignGroup);
    const turnMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, depthTest: false, transparent: true });
    const alignLineMat = new THREE.LineBasicMaterial({ color: 0xfde68a, depthTest: false, transparent: true });

    const MAX_P = 6000;
    const waterMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 6), new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.8 }), MAX_P);
    waterMesh.count = 0;
    waterMesh.frustumCulled = false;
    scene.add(waterMesh);

    let gridHelper: THREE.GridHelper | null = null;
    Object.assign(T, { scene, camera, renderer, controls, hemi, sunLight, texture, terrain, skirt, objectsGroup, linesGroup, brushMesh, waterMesh, handlesGroup, alignMesh, particles: [] as any[], objectGroups: {} as Record<string, THREE.Group>, extraDisposables: [] as any[] });
    T.setGridHelper = (size: number, show: boolean) => {
      if (gridHelper) { scene.remove(gridHelper); gridHelper.geometry.dispose(); (gridHelper.material as THREE.Material).dispose(); gridHelper = null; }
      if (!show) return;
      const steps = [1, 2, 5, 10, 20, 50, 100, 200];
      const step = steps.find((s) => size / s <= 40) || 200;
      gridHelper = new THREE.GridHelper(size, Math.round(size / step), 0xffffff, 0xffffff);
      (gridHelper.material as THREE.Material).transparent = true;
      (gridHelper.material as THREE.Material).opacity = 0.18;
      (gridHelper.material as any).depthTest = false;
      gridHelper.renderOrder = 5;
      const p = propsRef.current;
      let maxH = 0; for (const h of p.grid.heights) if (h > maxH) maxH = h;
      gridHelper.position.y = maxH * p.exaggeration + 0.05;
      scene.add(gridHelper);
    };

    // ---- interaction ----
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const cast = (e: PointerEvent | MouseEvent, target: THREE.Object3D) => {
      const r = mount.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(mouse, camera);
      return raycaster.intersectObject(target, true)[0] || null;
    };
    const ground = (e: PointerEvent | MouseEvent) => {
      const hit = cast(e, terrain);
      return hit ? { x: hit.point.x, y: -hit.point.z, point: hit.point } : null;
    };

    let sculpting: Float32Array | null = null;
    /** where the last brush dab landed, so a fast drag can fill the gap to the next one */
    let lastDab: [number, number] | null = null;
    let stroke: [number, number][] | null = null;
    let pouring = false;
    let drag: { id: string; group: THREE.Group; x: number; y: number; moved: boolean; sx: number; sy: number } | null = null;

    const spawn = (x: number, y: number, spread: number) => {
      const P = T.particles;
      if (P.length >= MAX_P) P.shift();
      const a = Math.random() * Math.PI * 2, r = Math.random() * spread;
      P.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: 0, vy: 0, age: 0, pooled: false });
    };

    /** one stamp of the brush; the mesh is refreshed by applyBrush once all stamps are in */
    const dab = (x: number, y: number) => {
      const p = propsRef.current, g = p.grid, h = sculpting!;
      const n = g.n, w = n + 1, cs = g.size / n, R = p.brush.size;
      const c0 = Math.max(0, Math.floor((x - R + g.size / 2) / cs)), c1 = Math.min(n, Math.ceil((x + R + g.size / 2) / cs));
      const r0 = Math.max(0, Math.floor((g.size / 2 - y - R) / cs)), r1 = Math.min(n, Math.ceil((g.size / 2 - y + R) / cs));
      const delta = (p.brush.strength / 100) * 0.5;
      // fixed height: the ground under the brush centre, as it was before the stroke, plus or minus
      // the amount; the bowl falls off to the edge and repeated passes never dig or pile past it
      const orig = g.heights;
      const centre = heightAt(g, x, y), fixed = p.brush.fixed && (p.tool === 'raise' || p.tool === 'lower') && Number.isFinite(centre);
      const target = fixed ? centre + (p.tool === 'raise' ? p.brush.amount : -p.brush.amount) : 0;
      let avg = 0, cnt = 0;
      if (p.tool === 'smooth') {
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
          if (Math.hypot(c * cs - g.size / 2 - x, g.size / 2 - r * cs - y) < R) { avg += h[r * w + c]; cnt++; }
        }
        if (cnt) avg /= cnt;
      }
      const pos = terrain.geometry.attributes.position.array as Float32Array;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const d = Math.hypot(c * cs - g.size / 2 - x, g.size / 2 - r * cs - y);
        if (d >= R) continue;
        const f = Math.cos((d / R) * Math.PI / 2);
        const i = r * w + c;
        let v = h[i];
        if (fixed) {
          const want = orig[i] + (target - orig[i]) * f;
          v = p.tool === 'raise' ? Math.max(v, want) : Math.min(v, want);
        } else if (p.tool === 'raise') v += delta * f;
        else if (p.tool === 'lower') v -= delta * f;
        else if (p.tool === 'flatten') v += (p.brush.flattenHeight - v) * Math.min(1, delta * f);
        else if (p.tool === 'smooth') v += (avg - v) * Math.min(1, delta * f);
        h[i] = v;
        pos[i * 3 + 2] = v * p.exaggeration;
      }
    };
    /** Brush to (x, y). Pointer events arrive far apart when the mouse moves fast, so the gap from
     * the last dab is filled with dabs a quarter of the brush apart; otherwise a quick stroke
     * leaves a row of separate pits instead of one even trench. */
    const applyBrush = (x: number, y: number) => {
      const g = propsRef.current.grid, R = propsRef.current.brush.size;
      const spacing = Math.max(g.size / g.n, R / 4);
      if (lastDab) {
        const [lx, ly] = lastDab, steps = Math.min(500, Math.ceil(Math.hypot(x - lx, y - ly) / spacing));
        for (let k = 1; k < steps; k++) dab(lx + ((x - lx) * k) / steps, ly + ((y - ly) * k) / steps);
      }
      dab(x, y);
      lastDab = [x, y];
      terrain.geometry.attributes.position.needsUpdate = true;
      terrain.geometry.computeVertexNormals();
    };

    const drawStroke = () => {
      const p = propsRef.current;
      const pts = (stroke || []).map(([x, y]) => new THREE.Vector3(x, ((heightAt(p.grid, x, y) || 0) + 0.3) * p.exaggeration, -y));
      strokeLine.geometry.dispose();
      strokeLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    };

    /** a point just above the ground; beyond the site's edge it keeps the edge's height */
    const lift = (x: number, y: number, up: number) => {
      const g = propsRef.current.grid, half = g.size / 2, cl = (v: number) => Math.max(-half, Math.min(half, v));
      return new THREE.Vector3(x, ((heightAt(g, cl(x), cl(y)) || 0) + up) * propsRef.current.exaggeration, -y);
    };
    /** a line that follows the ground between its corners */
    const groundLine = (pts: Pt[], closed: boolean) => {
      const p = propsRef.current, cs = p.grid.size / p.grid.n, out: THREE.Vector3[] = [];
      const seq = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
      for (let i = 0; i < seq.length - 1; i++) {
        const [ax, ay] = seq[i], [bx, by] = seq[i + 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / cs));
        for (let k = 0; k <= steps; k++) out.push(lift(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps, 0.3));
      }
      return out;
    };
    const buildHandles = (shape: EditShape | null | undefined) => {
      for (const c of [...handlesGroup.children]) handlesGroup.remove(c);
      if (!shape || shape.nodes.length < 2) return;
      shape.nodes.forEach(([x, y], i) => {
        const m = new THREE.Mesh(handleGeo, cornerMat);
        m.position.copy(lift(x, y, 0.3)); m.renderOrder = 42; m.userData = { handle: 'corner', i, size: 1 };
        const rim = new THREE.Mesh(handleGeo, cornerRing);
        rim.position.copy(m.position); rim.renderOrder = 41; rim.userData = { size: 1.35 };
        handlesGroup.add(rim, m);
      });
      midpoints(shape.nodes, shape.closed).forEach(([x, y], i) => {
        const m = new THREE.Mesh(handleGeo, midMat);
        m.position.copy(lift(x, y, 0.3)); m.renderOrder = 42; m.userData = { handle: 'mid', i, size: 0.7 };
        handlesGroup.add(m);
      });
    };
    T.buildHandles = buildHandles;
    const showEditLine = (shape: EditShape | null) => {
      editLine.geometry.dispose();
      editLine.geometry = shape ? new THREE.BufferGeometry().setFromPoints(groundLine(shape.nodes, shape.closed)) : new THREE.BufferGeometry();
    };
    const handleAt = (e: PointerEvent | MouseEvent) => {
      if (!handlesGroup.children.length) return null;
      const r = mount.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(mouse, camera);
      const hit = raycaster.intersectObjects(handlesGroup.children.filter((c) => c.userData.handle), false)[0];
      // corners win over the midpoint dots when they overlap on a short side
      return hit ? (hit.object.userData as { handle: 'corner' | 'mid'; i: number }) : null;
    };
    // ---- aligning a picture: white corners, an amber dot on a stem to turn it, drag inside to move it
    const alignHandles = (q: Quad | null, withHandles: boolean) => {
      for (const c of [...alignGroup.children]) { alignGroup.remove(c); if ((c as any).isLine) (c as THREE.Line).geometry.dispose(); }
      if (!q) return;
      const outline = new THREE.Line(new THREE.BufferGeometry().setFromPoints(groundLine(q, true)), alignLineMat);
      outline.renderOrder = 39;
      alignGroup.add(outline);
      if (!withHandles) return;
      q.forEach(([x, y], i) => {
        const m = new THREE.Mesh(handleGeo, cornerMat);
        m.position.copy(lift(x, y, 0.3)); m.renderOrder = 42; m.userData = { handle: 'corner', i, size: 1.1 };
        const rim = new THREE.Mesh(handleGeo, cornerRing);
        rim.position.copy(m.position); rim.renderOrder = 41; rim.userData = { size: 1.45 };
        alignGroup.add(rim, m);
      });
      const [a, b] = turnHandle(q);
      const stem = new THREE.Line(new THREE.BufferGeometry().setFromPoints([lift(a[0], a[1], 0.3), lift(b[0], b[1], 0.3)]), alignLineMat);
      stem.renderOrder = 39;
      const t = new THREE.Mesh(handleGeo, turnMat);
      t.position.copy(lift(b[0], b[1], 0.3)); t.renderOrder = 42; t.userData = { handle: 'turn', i: -1, size: 1.1 };
      alignGroup.add(stem, t);
    };
    /** the middle of the picture's top edge, and the turn handle a little beyond it */
    const turnHandle = (q: Quad): [Pt, Pt] => {
      const m: Pt = [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2], c = centre(q);
      const d = Math.hypot(m[0] - c[0], m[1] - c[1]) || 1, out = Math.max(1, Math.hypot(q[2][0] - q[0][0], q[2][1] - q[0][1]) * 0.08);
      return [m, [m[0] + ((m[0] - c[0]) / d) * out, m[1] + ((m[1] - c[1]) / d) * out]];
    };
    const setAlign = (a: AlignImage | null | undefined) => {
      if (!a) { alignMesh.visible = false; alignHandles(null, false); return; }
      if (T.alignSrc !== a.image) {
        (alignMat.uniforms.map.value as THREE.Texture | null)?.dispose();
        const tex = new THREE.Texture(a.image);
        tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); tex.needsUpdate = true;
        alignMat.uniforms.map.value = tex;
        T.alignSrc = a.image;
      }
      alignMat.uniforms.opacity.value = a.opacity;
      showAlign(a.corners, true);
      alignMesh.visible = a.opacity > 0;
    };
    const showAlign = (q: Quad, withHandles: boolean) => {
      (alignMat.uniforms.hinv.value as THREE.Matrix3).set(...(invert(squareToQuad(q)) as [number, number, number, number, number, number, number, number, number]));
      alignHandles(q, withHandles);
    };
    T.setAlign = setAlign;
    const alignHandleAt = (e: PointerEvent | MouseEvent) => {
      const hs = alignGroup.children.filter((c) => c.userData.handle);
      if (!hs.length) return null;
      const r = mount.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(mouse, camera);
      const hit = raycaster.intersectObjects(hs, false)[0];
      return hit ? (hit.object.userData as { handle: 'corner' | 'turn'; i: number }) : null;
    };
    let alignDrag: { kind: 'corner' | 'turn' | 'move'; i: number; start: Quad; from: Pt; live: Quad; moved: boolean; sx: number; sy: number; planeY: number } | null = null;
    // a picture often reaches past the site: off the land, the pointer follows a level plane instead
    const flat = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), onFlat = new THREE.Vector3();
    const alignGround = (e: PointerEvent | MouseEvent, planeY: number): Pt | null => {
      const gp = ground(e);
      if (gp) return [gp.x, gp.y];
      flat.constant = -planeY;
      return raycaster.ray.intersectPlane(flat, onFlat) ? [onFlat.x, -onFlat.z] : null;
    };
    const dragAlign = (gp: Pt, shift: boolean) => {
      const d = alignDrag!, a = propsRef.current.align;
      if (!a) return;
      const c = centre(d.start);
      let q = d.live;
      if (d.kind === 'move') q = moveQuad(d.start, gp[0] - d.from[0], gp[1] - d.from[1]);
      else if (d.kind === 'turn') {
        const a0 = Math.atan2(d.from[1] - c[1], d.from[0] - c[0]), a1 = Math.atan2(gp[1] - c[1], gp[0] - c[0]);
        let deg = (-(a1 - a0) * 180) / Math.PI;
        // Shift turns in 15 degree steps of the picture's own angle
        if (shift) { const was = quadAngle(d.start); deg = Math.round((was + deg) / 15) * 15 - was; }
        q = rotateQuad(d.start, deg, c);
      } else if (a.mode === 'fit') {
        const k = Math.hypot(gp[0] - c[0], gp[1] - c[1]) / (Math.hypot(d.start[d.i][0] - c[0], d.start[d.i][1] - c[1]) || 1);
        if (k > 0.01) q = scaleQuad(d.start, k, c);
      } else {
        const next = d.live.map((p, k) => (k === d.i ? gp : p)) as Quad;
        // a corner pulled across the picture would fold it over: it stops at the last good spot
        if (isConvex(next)) q = next;
      }
      d.live = q;
      showAlign(q, true);
    };

    let lastCorner: { id: string; i: number; t: number } | null = null;
    let nodeDrag: { id: string; nodes: Pt[]; closed: boolean; i: number; moved: boolean; added: boolean; sx: number; sy: number } | null = null;

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const p = propsRef.current;
      const gp = ground(e);
      if (p.align) {
        // while a picture is being lined up, the ground belongs to it: nothing else is picked
        const h = alignHandleAt(e);
        const start = p.align.corners;
        // the level a drag off the land follows: the grabbed handle's own height
        const handle: Pt | null = h ? (h.handle === 'corner' ? start[h.i] : turnHandle(start)[1]) : null;
        const planeY = handle ? lift(handle[0], handle[1], 0).y : gp ? gp.point.y : 0;
        const at = alignGround(e, planeY);
        if (at && (h || onImage(groundToImage(start, at)))) {
          e.stopPropagation();
          alignDrag = { kind: h ? h.handle : 'move', i: h?.i ?? -1, start, live: start, from: at, moved: false, sx: e.clientX, sy: e.clientY, planeY };
        }
        return;
      }
      if (p.tool === 'select' && p.edit) {
        const h = handleAt(e);
        if (h) {
          e.stopPropagation();
          const shape = p.edit;
          // Alt-click, or two quick presses on the same corner (a double-click or a double-tap), takes it out
          const now = performance.now(), again = h.handle === 'corner' && lastCorner?.id === shape.id && lastCorner.i === h.i && now - lastCorner.t < 500;
          lastCorner = h.handle === 'corner' && !again ? { id: shape.id, i: h.i, t: now } : null;
          if (h.handle === 'corner' && (e.altKey || again)) {
            const left = removeNode(shape.nodes, h.i, shape.closed);
            if (left) p.onEditNodes?.(shape.id, left);
            return;
          }
          let nodes = shape.nodes.slice(), i = h.i;
          if (h.handle === 'mid') { nodes = insertNode(nodes, h.i, midpoints(shape.nodes, shape.closed)[h.i]); i = h.i + 1; }
          nodeDrag = { id: shape.id, nodes, closed: shape.closed, i, moved: false, added: h.handle === 'mid', sx: e.clientX, sy: e.clientY };
          if (nodeDrag.added) { buildHandles({ id: shape.id, nodes, closed: shape.closed }); showEditLine({ id: shape.id, nodes, closed: shape.closed }); }
          return;
        }
      }
      if (p.tool === 'select') {
        const hit = cast(e, objectsGroup);
        const id = hit?.object.userData.id;
        if (id) {
          p.onSelectObject(id);
          const group = T.objectGroups[id];
          const gpt = gp || { x: 0, y: 0 };
          // a locked element is only selected: the drag goes to the camera instead
          if (group && !p.objects.find((o) => o.id === id)?.locked) {
            // keep the gesture away from OrbitControls so dragging moves the object, not the camera
            e.stopPropagation();
            drag = { id, group, x: gpt.x, y: gpt.y, moved: false, sx: e.clientX, sy: e.clientY };
          }
          return;
        }
        if (gp) p.onGroundClick(gp.x, gp.y, e);
        return;
      }
      if (!gp) return;
      if (SCULPT_TOOLS.includes(p.tool)) {
        if (p.tool === 'flatten' && (e.shiftKey || e.altKey)) { p.onFlattenPick(heightAt(p.grid, gp.x, gp.y)); return; }
        sculpting = new Float32Array(p.grid.heights);
        lastDab = null;
        applyBrush(gp.x, gp.y);
      } else if (STROKE_TOOLS.includes(p.tool) && !(p.straight && LINE_TOOLS.includes(p.tool))) {
        stroke = [[gp.x, gp.y]];
        drawStroke();
      } else if (p.tool === 'water') {
        pouring = true;
        for (let i = 0; i < p.water.dropCount; i++) spawn(gp.x, gp.y, p.brush.size * 0.5);
      } else if (CLICK_TOOLS.includes(p.tool) || LINE_TOOLS.includes(p.tool)) {
        p.onGroundClick(gp.x, gp.y, e);
      }
    };

    let hoverQueued: PointerEvent | null = null;
    const onMove = (e: PointerEvent) => {
      const p = propsRef.current;
      if (alignDrag) {
        const at = alignGround(e, alignDrag.planeY);
        if (at && (alignDrag.moved || Math.hypot(e.clientX - alignDrag.sx, e.clientY - alignDrag.sy) > 3)) { alignDrag.moved = true; dragAlign(at, e.shiftKey); }
        return;
      }
      if (p.align) {
        const gp = ground(e);
        const h = alignHandleAt(e);
        mount.style.cursor = h ? (h.handle === 'turn' ? 'alias' : 'move') : gp && onImage(groundToImage(p.align.corners, [gp.x, gp.y])) ? 'move' : 'grab';
        if (gp && !hoverQueued) requestAnimationFrame(() => { hoverQueued = null; propsRef.current.onHover({ x: gp.x, y: gp.y, shift: e.shiftKey, alt: e.altKey }); });
        if (gp) hoverQueued = e;
        return;
      }
      if (nodeDrag) {
        const gp = ground(e);
        if (gp && (nodeDrag.moved || Math.hypot(e.clientX - nodeDrag.sx, e.clientY - nodeDrag.sy) > 3)) {
          nodeDrag.moved = true;
          const at = p.snapNode ? p.snapNode(gp.x, gp.y, nodeDrag.id, nodeDrag.nodes, nodeDrag.i, { shift: e.shiftKey, alt: e.altKey }) : [gp.x, gp.y] as Pt;
          nodeDrag.nodes = nodeDrag.nodes.map((n, k) => (k === nodeDrag!.i ? at : n));
          const shape = { id: nodeDrag.id, nodes: nodeDrag.nodes, closed: nodeDrag.closed };
          buildHandles(shape); showEditLine(shape);
        }
        return;
      }
      if (p.tool === 'select' && p.edit && !drag) {
        const h = handleAt(e);
        mount.style.cursor = h ? (h.handle === 'corner' ? 'move' : 'copy') : 'grab';
      }
      if (drag) {
        const gp = ground(e);
        if (gp && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 3) {
          drag.moved = true; drag.x = gp.x; drag.y = gp.y;
          const obj = p.objects.find((o) => o.id === drag!.id);
          const h = obj?.type === 'pond' ? (obj.waterLevel ?? 0) : heightAt(p.grid, gp.x, gp.y);
          drag.group.position.set(gp.x, h * p.exaggeration, -gp.y);
        }
        return;
      }
      const showRing = SCULPT_TOOLS.includes(p.tool) || p.tool === 'water';
      const gp = ground(e);
      if (gp && showRing) {
        brushMesh.visible = true;
        brushMesh.position.set(gp.point.x, gp.point.y + 0.1, gp.point.z);
        brushMesh.scale.setScalar(p.brush.size);
      } else brushMesh.visible = false;
      if (!gp) { p.onHover(null); return; }
      if (sculpting) applyBrush(gp.x, gp.y);
      if (stroke) {
        const last = stroke[stroke.length - 1];
        if (Math.hypot(gp.x - last[0], gp.y - last[1]) > Math.max(0.4, p.grid.size / 300)) { stroke.push([gp.x, gp.y]); drawStroke(); }
      }
      if (pouring) for (let i = 0; i < Math.ceil(p.water.dropCount / 3); i++) spawn(gp.x, gp.y, p.brush.size * 0.5);
      if (!hoverQueued) requestAnimationFrame(() => { hoverQueued = null; propsRef.current.onHover({ x: gp.x, y: gp.y, shift: e.shiftKey, alt: e.altKey }); });
      hoverQueued = e;
    };

    const onUp = () => {
      const p = propsRef.current;
      if (alignDrag) {
        const d = alignDrag; alignDrag = null;
        if (d.moved) p.onAlign?.(d.live);
        else setAlign(p.align);
      }
      if (nodeDrag) {
        const d = nodeDrag; nodeDrag = null;
        if (d.moved) lastCorner = null;
        showEditLine(null);
        if (d.moved || d.added) p.onEditNodes?.(d.id, d.nodes);
        else buildHandles(p.edit);
      }
      if (drag) {
        if (drag.moved) p.onMoveObject(drag.id, drag.x, drag.y);
        drag = null;
      }
      if (sculpting) { const h = sculpting; sculpting = null; lastDab = null; p.onHeightsCommit(h); }
      if (stroke) {
        const s = stroke; stroke = null;
        strokeLine.geometry.dispose(); strokeLine.geometry = new THREE.BufferGeometry();
        if (s.length > 1) p.onStroke(s);
      }
      pouring = false;
    };
    const onLeave = () => { brushMesh.visible = false; propsRef.current.onHover(null); };
    const onDbl = (e: MouseEvent) => {
      const p = propsRef.current;
      // a double-click on a handle was already handled as two presses in onDown
      if (p.tool === 'select' && p.edit && handleAt(e)) return;
      const gp = ground(e); if (gp) p.onGroundDoubleClick(gp.x, gp.y);
    };

    mount.addEventListener('pointerdown', onDown, { capture: true });
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', onLeave);
    renderer.domElement.addEventListener('dblclick', onDbl);
    window.addEventListener('pointerup', onUp);

    const ro = new ResizeObserver(() => {
      renderer.setSize(mount.clientWidth, mount.clientHeight);
      camera.aspect = mount.clientWidth / Math.max(1, mount.clientHeight);
      camera.updateProjectionMatrix();
    });
    ro.observe(mount);

    // ---- animation loop: water physics ----
    const dummy = new THREE.Object3D();
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      controls.update();
      const p = propsRef.current, W = p.water, g = p.grid;
      if (!W.paused) {
        if (W.rain) for (let i = 0; i < W.rainIntensity * Math.max(1, g.size / 100); i++) spawn((Math.random() - 0.5) * g.size * 0.98, (Math.random() - 0.5) * g.size * 0.98, 0);
        for (const o of p.objects) {
          if (o.type !== 'irrigation' || o.isFlowing === false || !p.layers.water) continue;
          const drops = Math.floor(W.irrigationRate) + (Math.random() < W.irrigationRate % 1 ? 1 : 0);
          for (let i = 0; i < drops; i++) spawn(o.x, o.y, W.irrigationSpread);
        }
        const P = T.particles, keep: any[] = [];
        const eps = Math.max(0.3, g.size / g.n / 2);
        const radius = Math.max(0.18, g.size / 450);
        const scale = Math.max(1, g.size / 100);
        for (const q of P) {
          q.age++;
          if (q.age > W.life) continue;
          const h0 = heightAt(g, q.x, q.y);
          if (!Number.isFinite(h0)) continue;
          const dx = (heightAt(g, q.x + eps, q.y) - heightAt(g, q.x - eps, q.y)) / (2 * eps);
          const dy = (heightAt(g, q.x, q.y + eps) - heightAt(g, q.x, q.y - eps)) / (2 * eps);
          if (Number.isFinite(dx)) q.vx -= dx * W.speed * 0.05 * scale;
          if (Number.isFinite(dy)) q.vy -= dy * W.speed * 0.05 * scale;
          q.vx *= 0.85; q.vy *= 0.85;
          q.vx += (Math.random() - 0.5) * 0.005 * scale; q.vy += (Math.random() - 0.5) * 0.005 * scale;
          q.pooled = q.vx * q.vx + q.vy * q.vy < 0.0005 * W.pooling * scale * scale && q.age > 20;
          if (q.pooled) q.age -= 0.85;
          q.x += q.vx; q.y += q.vy;
          const h = heightAt(g, q.x, q.y);
          if (!Number.isFinite(h)) continue;
          const life = Math.max(0.05, 1 - q.age / W.life);
          if (q.pooled) { dummy.position.set(q.x, h * p.exaggeration + 0.05, -q.y); dummy.scale.set(radius * 2.4 * life, radius * 0.3, radius * 2.4 * life); }
          else { dummy.position.set(q.x, h * p.exaggeration + radius * 0.6, -q.y); dummy.scale.setScalar(radius * Math.max(0.4, life)); }
          dummy.updateMatrix();
          waterMesh.setMatrixAt(keep.length, dummy.matrix);
          keep.push(q);
        }
        T.particles = keep;
        waterMesh.count = keep.length;
        waterMesh.instanceMatrix.needsUpdate = true;
      }
      // handles keep the same size on screen however far the camera is
      for (const c of handlesGroup.children) c.scale.setScalar(camera.position.distanceTo(c.position) * 0.0075 * (c.userData.size || 1));
      for (const c of alignGroup.children) if (c.userData.size) c.scale.setScalar(camera.position.distanceTo(c.position) * 0.0075 * c.userData.size);
      renderer.render(scene, camera);
      if (T.onFrame) T.onFrame(controls.getAzimuthalAngle());
    };
    loop();

    // read-only hooks for the end-to-end test (test/e2e.mjs); `three` lets the showcase film steer the camera
    (window as any).__psView = {
      three: T,
      frames: () => renderer.info.render.frame,
      particles: () => waterMesh.count,
      project: (x: number, y: number) => {
        const p = propsRef.current;
        const v = lift(x, y, 0).project(camera);
        const r = mount.getBoundingClientRect();
        return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      },
    };

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mount.removeEventListener('pointerdown', onDown, { capture: true });
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      renderer.domElement.removeEventListener('dblclick', onDbl);
      window.removeEventListener('pointerup', onUp);
      controls.dispose();
      handleGeo.dispose(); cornerMat.dispose(); cornerRing.dispose(); midMat.dispose(); turnMat.dispose(); alignLineMat.dispose();
      (alignMat.uniforms.map.value as THREE.Texture | null)?.dispose(); alignMat.dispose();
      terrain.geometry.dispose();
      texture.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, []);

  const { grid, exaggeration, mapVersion, objects, modelCtx, selectedId, layers, tool, sun, water, showGrid, overlayLines, edit, align } = props;

  // ---- the picture being aligned ----
  const alignKey = align ? `${align.id}|${align.corners.flat().join(',')}|${align.opacity}|${align.mode}` : '';
  useEffect(() => {
    three.current.setAlign(align);
    if (!align) mountRef.current!.style.cursor = tool === 'select' ? 'grab' : 'crosshair';
  }, [alignKey, align?.image, grid, exaggeration]);

  // ---- corner handles of the selected shape ----
  const editKey = edit ? `${edit.id}|${edit.closed}|${edit.nodes.map((n) => n.join(',')).join(';')}` : '';
  useEffect(() => {
    three.current.buildHandles(edit);
    if (!edit && tool === 'select') mountRef.current!.style.cursor = 'grab';
  }, [editKey, grid, exaggeration]);

  // ---- terrain geometry: rebuilt when the grid shape changes, updated when heights change ----
  useEffect(() => {
    const T = three.current;
    const { terrain } = T;
    const want = (grid.n + 1) * (grid.n + 1);
    if (!T.geomKey || T.geomKey !== `${grid.n}|${grid.size}`) {
      terrain.geometry.dispose();
      terrain.geometry = new THREE.PlaneGeometry(grid.size, grid.size, grid.n, grid.n);
      T.alignMesh.geometry = terrain.geometry;
      T.geomKey = `${grid.n}|${grid.size}`;
      frameCamera(T, grid.size, 'reset');
      const sc = T.sunLight.shadow.camera as THREE.OrthographicCamera;
      const ext = grid.size * 0.75;
      sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = grid.size * 6;
      sc.updateProjectionMatrix();
      T.controls.maxDistance = grid.size * 4;
      T.controls.minDistance = Math.max(1, grid.size / 200);
      T.particles = [];
    }
    const pos = terrain.geometry.attributes.position.array as Float32Array;
    if (pos.length / 3 === want) {
      for (let i = 0; i < want; i++) pos[i * 3 + 2] = grid.heights[i] * exaggeration;
      terrain.geometry.attributes.position.needsUpdate = true;
      terrain.geometry.computeVertexNormals();
      terrain.geometry.computeBoundingSphere();
      terrain.geometry.computeBoundingBox();
    }
    T.skirt.geometry.dispose();
    T.skirt.geometry = buildSkirt(grid, exaggeration);
    T.setGridHelper(grid.size, showGrid);
  }, [grid, exaggeration, showGrid]);

  useEffect(() => { three.current.texture.needsUpdate = true; }, [mapVersion]);

  // ---- sun ----
  useEffect(() => {
    const T = three.current;
    const [x, y, z] = sunVector(sun.azimuth, Math.max(sun.altitude, 0.5));
    const d = grid.size * 1.6;
    T.sunLight.position.set(x * d, y * d, z * d);
    T.sunLight.target.position.set(0, 0, 0);
    const day = Math.max(0, Math.min(1, (sun.altitude + 4) / 18));
    T.sunLight.intensity = sun.altitude > 0 ? 0.6 + 2.0 * Math.min(1, sun.altitude / 35) : 0;
    T.sunLight.color.setHSL(0.09, 0.6, 0.6 + 0.3 * Math.min(1, sun.altitude / 30));
    T.hemi.intensity = 0.18 + 0.6 * day;
    // a vertical gradient sky: deep at the top, warm haze at the horizon near sunrise and sunset
    const top = new THREE.Color('#05080a').lerp(new THREE.Color('#5d8fb8'), day);
    const horizon = new THREE.Color('#10171a').lerp(new THREE.Color(sun.altitude < 10 ? '#e8b48a' : '#cfe0e6'), day);
    const c = document.createElement('canvas'); c.width = 2; c.height = 256;
    const g2 = c.getContext('2d')!; const gr = g2.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#' + top.getHexString()); gr.addColorStop(0.62, '#' + horizon.getHexString()); gr.addColorStop(1, '#' + horizon.clone().multiplyScalar(0.55).getHexString());
    g2.fillStyle = gr; g2.fillRect(0, 0, 2, 256);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    if (T.scene.background && (T.scene.background as any).isTexture) (T.scene.background as THREE.Texture).dispose();
    T.scene.background = tex;
    T.scene.fog = new THREE.Fog(horizon, grid.size * 3, grid.size * 12);
  }, [sun.azimuth, sun.altitude, grid.size]);

  // ---- objects ----
  useEffect(() => {
    const T = three.current;
    const group: THREE.Group = T.objectsGroup;
    for (const c of [...group.children]) group.remove(c);
    T.extraDisposables.forEach((g: THREE.BufferGeometry) => g.dispose());
    T.extraDisposables = [];
    T.objectGroups = {};
    for (const o of objects) {
      if (!layers[LAYER_OF[o.type]]) continue;
      const g = buildObject(o, modelCtx, o.id === selectedId);
      g.traverse((c: any) => { if (c.geometry?.type === 'ExtrudeGeometry') T.extraDisposables.push(c.geometry); });
      const h = o.type === 'pond' ? (o.waterLevel ?? heightAt(grid, o.x, o.y)) : heightAt(grid, o.x, o.y);
      g.position.set(o.x, (Number.isFinite(h) ? h : 0) * exaggeration, -o.y);
      group.add(g);
      T.objectGroups[o.id] = g;
    }
  }, [objects, modelCtx, selectedId, layers, grid, exaggeration]);

  // ---- overlay lines (measure, zone drafts, contour preview) ----
  useEffect(() => {
    const T = three.current;
    const lg: THREE.Group = T.linesGroup;
    for (const c of [...lg.children]) { lg.remove(c); (c as any).geometry.dispose(); (c as any).material.dispose(); }
    for (const l of overlayLines) {
      if (l.points.length < 2) continue;
      const pts: THREE.Vector3[] = [];
      const seq = l.closed ? [...l.points, l.points[0]] : l.points;
      for (let i = 0; i < seq.length - 1; i++) {
        const [ax, ay] = seq[i], [bx, by] = seq[i + 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (grid.size / grid.n)));
        for (let k = 0; k <= steps; k++) {
          const x = ax + ((bx - ax) * k) / steps, y = ay + ((by - ay) * k) / steps;
          pts.push(new THREE.Vector3(x, ((heightAt(grid, x, y) || 0) + 0.25) * exaggeration + 0.1, -y));
        }
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: l.color, depthTest: false, transparent: true, linewidth: l.width || 2 }));
      line.renderOrder = 30;
      lg.add(line);
    }
  }, [overlayLines, grid, exaggeration]);

  // ---- tool changes the left mouse button ----
  useEffect(() => {
    const c = three.current.controls as OrbitControls;
    c.mouseButtons.LEFT = tool === 'select' ? THREE.MOUSE.ROTATE : (null as any);
    if (tool !== 'water' && !SCULPT_TOOLS.includes(tool)) three.current.brushMesh.visible = false;
  }, [tool]);

  useEffect(() => {
    if (water.clearToken) { three.current.particles = []; three.current.waterMesh.count = 0; }
  }, [water.clearToken]);

  useImperativeHandle(ref, () => ({
    setView: (v) => frameCamera(three.current, propsRef.current.grid.size, v),
    screenshot: (maxWidth = 0, type = 'image/png') => {
      const T = three.current;
      T.renderer.render(T.scene, T.camera);
      const src: HTMLCanvasElement = T.renderer.domElement;
      if (!maxWidth || src.width <= maxWidth) return src.toDataURL(type, 0.85);
      const c = document.createElement('canvas');
      c.width = maxWidth; c.height = Math.round((src.height / src.width) * maxWidth);
      c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL(type, 0.8);
    },
    exportGLB: () => new Promise<Blob>((resolve, reject) => {
      const T = three.current;
      const root = new THREE.Group();
      root.add(T.terrain.clone(), T.skirt.clone(), T.objectsGroup.clone());
      new GLTFExporter().parse(root, (res) => resolve(new Blob([res as ArrayBuffer], { type: 'model/gltf-binary' })), (err) => reject(err), { binary: true });
    }),
  }), []);

  // compass needle follows the camera
  const needle = useRef<HTMLDivElement>(null);
  useEffect(() => {
    three.current.onFrame = (az: number) => { if (needle.current) needle.current.style.transform = `rotate(${(az * 180) / Math.PI}deg)`; };
  }, []);

  return (
    <div className="absolute inset-0">
      <div ref={mountRef} className="absolute inset-0" style={{ cursor: tool === 'select' ? 'grab' : 'crosshair' }} />
      <div className="absolute top-3 right-3 w-14 h-14 rounded-full bg-zinc-950/70 border border-zinc-700 backdrop-blur flex items-center justify-center pointer-events-none no-print" title="North">
        <div ref={needle} className="relative w-10 h-10">
          <div className="absolute left-1/2 top-0 -translate-x-1/2 text-[10px] font-bold text-red-400">N</div>
          <div className="absolute left-1/2 top-3 -translate-x-1/2 w-0 h-0 border-l-[5px] border-r-[5px] border-b-[12px] border-l-transparent border-r-transparent border-b-red-500" />
          <div className="absolute left-1/2 bottom-0 -translate-x-1/2 w-0 h-0 border-l-[5px] border-r-[5px] border-t-[12px] border-l-transparent border-r-transparent border-t-zinc-400" />
        </div>
      </div>
    </div>
  );
});

export default Viewport3D;

function frameCamera(T: any, size: number, v: 'top' | 'perspective' | 'reset' | 'north' | 'south') {
  const cam: THREE.PerspectiveCamera = T.camera;
  cam.far = size * 20;
  cam.near = Math.max(0.05, size / 5000);
  cam.updateProjectionMatrix();
  const c = T.controls as OrbitControls;
  c.target.set(0, 0, 0);
  if (v === 'top') cam.position.set(0, size * 1.25, 0.001);
  else if (v === 'north') cam.position.set(0, size * 0.45, -size * 0.95);
  else if (v === 'south') cam.position.set(0, size * 0.45, size * 0.95);
  else cam.position.set(size * 0.55, size * 0.5, size * 0.8);
  c.update();
}

function buildSkirt(g: Grid, ex: number) {
  const n = g.n, w = n + 1, half = g.size / 2;
  let minH = Infinity;
  for (const h of g.heights) if (h < minH) minH = h;
  const bottom = (minH - Math.max(2, g.size * 0.03)) * ex;
  const pos: number[] = [], idx: number[] = [];
  const edge = (pts: [number, number, number][]) => {
    const start = pos.length / 3;
    for (const [x, z, h] of pts) pos.push(x, h * ex, z, x, bottom, z);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = start + i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };
  const cs = g.size / n;
  edge(Array.from({ length: w }, (_, c) => [c * cs - half, -half, g.heights[c]] as [number, number, number]));
  edge(Array.from({ length: w }, (_, c) => [c * cs - half, half, g.heights[n * w + c]] as [number, number, number]));
  edge(Array.from({ length: w }, (_, r) => [-half, r * cs - half, g.heights[r * w]] as [number, number, number]));
  edge(Array.from({ length: w }, (_, r) => [half, r * cs - half, g.heights[r * w + n]] as [number, number, number]));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
