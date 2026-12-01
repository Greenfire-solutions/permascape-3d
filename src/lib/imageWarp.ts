// The browser side of image layers: shrinking a dropped-in picture before it is stored, the
// server calls that store it, and drawing it, stretched onto its four corners, into a square
// the size of the ground texture. The stretch is projective (a photo taken at an angle comes
// out straight), which a 2D canvas cannot draw, so it runs as one small WebGL pass.
import type { ImageLayer, Project } from './types';
import { Quad, squareToQuad, invert } from './imageLayers';

/** the longest side a stored picture keeps: sharp enough for the ground, small enough to save quickly */
export const MAX_SIDE = 4096;

export const imageUrl = (projectId: string, file: string) => `/api/projects/${projectId}/images/${file}`;

export interface Prepared { blob: Blob; ext: 'jpg' | 'png'; px: [number, number] }

/** Reads a picture file, shrinks it to MAX_SIDE, and keeps transparency for PNG, WebP and GIF. */
export async function prepareUpload(file: File): Promise<Prepared> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('this browser cannot read that picture. Save it as JPEG or PNG first'); }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const png = /png|webp|gif/.test(file.type);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.9));
  if (!blob) throw new Error('could not encode the picture');
  return { blob, ext: png ? 'png' : 'jpg', px: [w, h] };
}

async function ok(r: Response) {
  if (!r.ok) { let m = `${r.status}`; try { m = (await r.json()).error || m; } catch { /* not json */ } throw new Error(m); }
  return r;
}
export const uploadImage = (projectId: string, file: string, blob: Blob) =>
  fetch(imageUrl(projectId, file), { method: 'PUT', headers: { 'content-type': blob.type || 'application/octet-stream' }, body: blob }).then(ok);
/** Removes stored pictures no layer uses any more. Only safe when the project has just been opened (no undo history yet). */
export const pruneImages = (projectId: string, keep: string[]) =>
  fetch(`/api/projects/${projectId}/images/prune`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keep }) }).then(ok);

const customFiles = (layers: ImageLayer[] | undefined) => (layers || []).filter((l) => l.kind === 'custom' && l.file).map((l) => l.file!);

/** Copies a project's pictures to another project id (save as a copy). */
export async function copyImages(fromId: string, toId: string, layers: ImageLayer[] | undefined) {
  for (const f of customFiles(layers)) {
    const blob = await (await ok(await fetch(imageUrl(fromId, f)))).blob();
    await uploadImage(toId, f, blob);
  }
}

/** Puts the pictures inside an exported project file, so it opens complete on another Mac. */
export async function embedImages(p: Project): Promise<Project> {
  const files = customFiles(p.imageLayers);
  if (!files.length) return p;
  const data: Record<string, string> = {};
  for (const f of files) {
    const blob = await (await ok(await fetch(imageUrl(p.id, f)))).blob();
    data[f] = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  }
  return { ...p, imageData: data };
}

/** Stores the pictures carried in an imported project file under its new id; returns the project without them. */
export async function unpackImages(p: Project): Promise<Project> {
  const { imageData, ...rest } = p;
  if (!imageData) return rest;
  for (const [f, url] of Object.entries(imageData)) {
    if (!customFiles(p.imageLayers).includes(f)) continue;
    await uploadImage(p.id, f, await (await fetch(url)).blob());
  }
  return rest;
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not load ' + url));
    img.src = url;
  });
}

// ------------------------------------------------------------------ the projective stretch
const VS = `#version 300 es
in vec2 a;
uniform float half_;
out vec2 local;
void main() { local = a * half_; gl_Position = vec4(a, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D img;
uniform mat3 hinv;
in vec2 local;
out vec4 color;
void main() {
  vec3 q = hinv * vec3(local, 1.0);
  if (q.z <= 0.0) discard;
  vec2 uv = q.xy / q.z;
  // a soft edge one pixel wide instead of a jagged one
  vec2 fw = max(fwidth(uv), vec2(1e-6));
  vec2 edge = clamp(min(uv, 1.0 - uv) / fw + 0.5, 0.0, 1.0);
  float a = edge.x * edge.y;
  if (a <= 0.0) discard;
  color = texture(img, clamp(uv, 0.0, 1.0)) * a;
}`;

interface Warper { gl: WebGL2RenderingContext; canvas: HTMLCanvasElement; prog: WebGLProgram; tex: WeakMap<object, WebGLTexture>; size: number }
let warper: Warper | null = null;

function getWarper(size: number): Warper {
  if (warper && warper.size === size) return warper;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  if (!gl) throw new Error('WebGL 2 is not available, so your own pictures cannot be drawn');
  const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); return s; };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  warper = { gl, canvas, prog, tex: new WeakMap(), size };
  return warper;
}

function textureFor(w: Warper, img: HTMLImageElement | HTMLCanvasElement) {
  const { gl } = w;
  let t = w.tex.get(img);
  if (t) return t;
  t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  w.tex.set(img, t);
  return t;
}

/** The picture stretched onto its corners, as a canvas covering the whole site square (north up). */
export function warpToSite(img: HTMLImageElement | HTMLCanvasElement, corners: Quad, siteSize: number, size: number): HTMLCanvasElement {
  const w = getWarper(size), { gl } = w;
  gl.viewport(0, 0, size, size);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(w.prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, textureFor(w, img));
  gl.uniform1i(gl.getUniformLocation(w.prog, 'img'), 0);
  gl.uniform1f(gl.getUniformLocation(w.prog, 'half_'), siteSize / 2);
  // WebGL takes matrices column by column: hand it the transpose of the row-by-row inverse
  gl.uniformMatrix3fv(gl.getUniformLocation(w.prog, 'hinv'), true, new Float32Array(invert(squareToQuad(corners))));
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const out = document.createElement('canvas');
  out.width = out.height = size;
  out.getContext('2d')!.drawImage(w.canvas, 0, 0);
  return out;
}
