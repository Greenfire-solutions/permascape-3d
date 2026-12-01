// Match points, side by side: your picture on the left, one of the other pictures (or the
// shaded land with the design) on the right. Click a spot on one side and the same spot on the
// other; each pair gets its own number and colour. Two pairs or more line the picture up.
// Both panes zoom with the wheel or the buttons and pan by dragging; a placed point can be
// dragged to fine-tune it.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Check, X, Undo2, Plus, Minus, Maximize2, Trash2 } from 'lucide-react';
import type { ImageLayer } from '../lib/types';
import { fitMatches, squareToQuad, apply, Match, Pt } from '../lib/imageLayers';
import { warpToSite } from '../lib/imageWarp';
import { Btn, Segmented } from './ui';

/** something to match against: a picture already stretched over the site square, north up */
export interface MatchRef { id: string; name: string; canvas: HTMLCanvasElement }

const COLORS = ['#f59e0b', '#38bdf8', '#a3e635', '#f472b6', '#c084fc', '#2dd4bf', '#fb7185', '#facc15'];
const colorOf = (i: number) => COLORS[i % COLORS.length];

interface Mark { key: string; x: number; y: number; color: string; label: string; pending?: boolean; ring?: boolean }

export default function MatchPoints({ layer, image, refs, siteSize, onApply, onClose }: {
  layer: ImageLayer; image: HTMLImageElement; refs: MatchRef[]; siteSize: number;
  onApply: (corners: NonNullable<ImageLayer['corners']>, pairs: Match[]) => void; onClose: () => void;
}) {
  const px = layer.px!;
  const [pairs, setPairs] = useState<Match[]>(layer.matches || []);
  const [pending, setPending] = useState<{ px?: Pt; map?: Pt }>({});
  const [refId, setRefId] = useState(refs[0]?.id ?? '');
  const [mode, setMode] = useState<'shape' | 'free'>('shape');
  const [showFit, setShowFit] = useState(true);
  const ref = refs.find((r) => r.id === refId) ?? refs[0];
  const W = ref?.canvas.width ?? 2048;

  const fit = useMemo(() => fitMatches(pairs, px, mode === 'shape' ? 'similar' : 'perspective'), [pairs, px, mode]);
  const fitCanvas = useMemo(() => {
    if (!fit || !showFit) return null;
    try { return warpToSite(image, fit.corners, siteSize, 1024); } catch { return null; }
  }, [fit, showFit, image, siteSize]);

  // the map pane works in the reference canvas's pixels; the pairs keep local metres
  const toCanvas = useCallback((p: Pt): Pt => [(p[0] / siteSize + 0.5) * W, (0.5 - p[1] / siteSize) * W], [siteSize, W]);
  const toLocal = useCallback((c: Pt): Pt => [(c[0] / W - 0.5) * siteSize, (0.5 - c[1] / W) * siteSize], [siteSize, W]);

  const place = (side: 'px' | 'map', p: Pt) => {
    const next = { ...pending, [side]: p };
    if (next.px && next.map) { setPairs((ps) => [...ps, { px: next.px!, map: next.map! }]); setPending({}); }
    else setPending(next);
  };
  const takeBack = () => {
    if (pending.px || pending.map) setPending({});
    else setPairs((ps) => ps.slice(0, -1));
  };
  const drag = (side: 'px' | 'map', key: string, p: Pt) => {
    if (key === 'pending') { setPending((q) => ({ ...q, [side]: p })); return; }
    const i = Number(key);
    setPairs((ps) => ps.map((m, k) => (k === i ? { ...m, [side]: p } : m)));
  };
  const apply_ = () => { if (fit) onApply(fit.corners, pairs); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'SELECT') return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); apply_(); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); takeBack(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const n = pairs.length + 1;
  const picMarks: Mark[] = pairs.map((m, i) => ({ key: String(i), x: m.px[0], y: m.px[1], color: colorOf(i), label: String(i + 1) }));
  if (pending.px) picMarks.push({ key: 'pending', x: pending.px[0], y: pending.px[1], color: colorOf(pairs.length), label: String(n), pending: true });
  const mapMarks: Mark[] = pairs.map((m, i) => { const c = toCanvas(m.map); return { key: String(i), x: c[0], y: c[1], color: colorOf(i), label: String(i + 1) }; });
  if (pending.map) { const c = toCanvas(pending.map); mapMarks.push({ key: 'pending', x: c[0], y: c[1], color: colorOf(pairs.length), label: String(n), pending: true }); }
  // where each picture spot lands with the fit: a ring joined to its map spot, so a bad pair stands out
  const links: [Pt, Pt, string][] = [];
  if (fit) {
    const H = squareToQuad(fit.corners);
    pairs.forEach((m, i) => {
      const at = toCanvas(apply(H, [m.px[0] / px[0], m.px[1] / px[1]]));
      mapMarks.push({ key: `fit${i}`, x: at[0], y: at[1], color: colorOf(i), label: '', ring: true });
      links.push([at, toCanvas(m.map), colorOf(i)]);
    });
  }

  const step = pending.px ? <>Point {n}: now click the same spot on <b className="text-sky-200">the map</b>.</>
    : pending.map ? <>Point {n}: now click the same spot on <b className="text-amber-200">your picture</b>.</>
    : <>Point {n}: click a spot you can find on both sides, like a building corner, a path crossing or a fence post. Either side first.</>;
  const fitText = !fit ? (pairs.length >= 2 ? 'Those points do not fit together. Drag one, or take the last pair back.' : `${pairs.length} of at least 2 pairs.`)
    : `${pairs.length} pairs: ${fit.kind === 'similar' ? 'moved, turned and resized' : fit.kind === 'affine' ? 'moved, turned, resized and skewed' : 'stretched in perspective'}${fit.errorM != null ? `. The points agree within ${fit.errorM < 1 ? `${Math.round(fit.errorM * 100)} cm` : `${fit.errorM.toFixed(1)} m`} on average` : ''}.`;

  // read-only hooks for the end-to-end test: where a picture pixel or a ground point is on screen
  const panes = useRef<{ pic?: PaneApi; map?: PaneApi }>({});
  useEffect(() => {
    (window as any).__psMatch = {
      picture: (x: number, y: number) => panes.current.pic?.toScreen([x, y]),
      map: (x: number, y: number) => panes.current.map?.toScreen(toCanvas([x, y])),
    };
    return () => { delete (window as any).__psMatch; };
  }, [toCanvas]);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-3 no-print" data-match-modal>
      <div className="bg-zinc-900 border hairline rounded-3xl shadow-glass w-full max-w-[1500px] h-[94vh] flex flex-col animate-sheet">
        <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-3 border-b hairline">
          <div className="min-w-0">
            <h2 className="text-zinc-50 font-display text-xl font-medium tracking-tight flex items-center gap-2"><Crosshair size={17} className="text-amber-300" /> Match points: {layer.name}</h2>
            <p className="text-[12px] text-zinc-300 mt-1" data-match-step>{step}</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 -mr-1 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/5 shrink-0" title="Close without changing it (Esc)"><X size={17} /></button>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-3 p-3">
          <div className="flex flex-col min-h-0 rounded-2xl border border-amber-300/25 overflow-hidden">
            <div className="h-10 px-3 flex items-center text-[12px] text-amber-100 font-semibold bg-amber-300/[0.06] border-b hairline shrink-0">Your picture</div>
            <ZoomPane api={(a) => { panes.current.pic = a; }} src={image} w={px[0]} h={px[1]} marks={picMarks} onPick={(p) => place('px', p)} onDrag={(k, p) => drag('px', k, p)} testId="picture" />
          </div>
          <div className="flex flex-col min-h-0 rounded-2xl border border-sky-300/25 overflow-hidden">
            <div className="h-10 px-3 flex items-center gap-2 text-[12px] bg-sky-300/[0.06] border-b hairline shrink-0">
              <span className="text-sky-100 font-semibold shrink-0">The map:</span>
              <select value={ref?.id} onChange={(e) => setRefId(e.target.value)} className="min-w-0 flex-1 bg-zinc-950/70 border border-zinc-700/70 rounded-lg px-2 py-1 text-[12px] text-zinc-100 focus:outline-none focus:border-sky-400/70" data-match-ref title="Which picture to match against">
                {refs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <label className="flex items-center gap-1.5 text-zinc-300 shrink-0 cursor-pointer" title="Your picture laid on the map as the points place it">
                <input type="checkbox" checked={showFit} onChange={(e) => setShowFit(e.target.checked)} className="accent-sky-400" disabled={!fit} /> Show the fit
              </label>
            </div>
            {ref && <ZoomPane api={(a) => { panes.current.map = a; }} src={ref.canvas} w={W} h={W} overlay={fitCanvas} marks={mapMarks} links={links} onPick={(c) => place('map', toLocal(c))} onDrag={(k, c) => drag('map', k, toLocal(c))} testId="map" />}
          </div>
        </div>

        <div className="px-5 py-3 border-t hairline flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0" data-match-pairs>
            {pairs.map((_, i) => (
              <span key={i} className="flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-[11px] font-semibold text-zinc-950" style={{ background: colorOf(i) }} data-match-pair>
                {i + 1}<button title="Remove this pair" onClick={() => setPairs((ps) => ps.filter((__, k) => k !== i))} className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-black/15"><X size={10} /></button>
              </span>
            ))}
            {pairs.length > 0 && <button onClick={() => { setPairs([]); setPending({}); }} className="text-[11px] text-zinc-500 hover:text-red-300 flex items-center gap-1 ml-1"><Trash2 size={11} /> Clear</button>}
          </div>
          <div className="flex-1 min-w-[220px] text-[11.5px] text-zinc-400" data-match-fit>{fitText}</div>
          <Segmented value={mode} onChange={setMode} options={[
            { id: 'shape', label: 'Keep its shape', title: 'Move, turn and resize only: right for a drone map or a scanned plan' },
            { id: 'free', label: 'Allow perspective', title: '3 pairs may skew it, 4 or more straighten a photo taken at an angle' },
          ]} />
          <Btn onClick={takeBack} disabled={!pairs.length && !pending.px && !pending.map}><Undo2 size={12} /> Take back</Btn>
          <Btn kind="ghost" onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" disabled={!fit} onClick={apply_} data-match-apply><Check size={12} /> Use this fit</Btn>
        </div>
      </div>
    </div>
  );
}

interface PaneApi { toScreen: (p: Pt) => { x: number; y: number } }

/** A picture you can zoom (wheel, buttons) and pan (drag), with numbered points you can click and drag. */
function ZoomPane({ src, w, h, overlay, marks, links = [], onPick, onDrag, testId, api }: {
  src: CanvasImageSource; w: number; h: number; overlay?: CanvasImageSource | null; marks: Mark[]; links?: [Pt, Pt, string][];
  onPick: (p: Pt) => void; onDrag: (key: string, p: Pt) => void; testId: string; api: (a: PaneApi) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const view = useRef({ k: 1, x: 0, y: 0, fitted: false, min: 0.01 });
  const [, redraw] = useState(0);
  const live = useRef({ marks, onPick, onDrag });
  live.current = { marks, onPick, onDrag };

  const fitView = () => {
    const el = wrap.current!, cw = el.clientWidth, ch = el.clientHeight;
    const k = Math.min(cw / w, ch / h) * 0.96;
    view.current = { k, x: (cw - w * k) / 2, y: (ch - h * k) / 2, fitted: true, min: k * 0.5 };
    redraw((t) => t + 1);
  };
  const zoomAt = (f: number, cx: number, cy: number) => {
    const v = view.current, k = Math.max(v.min, Math.min(v.min * 2 * 40, v.k * f));
    v.x = cx - ((cx - v.x) * k) / v.k; v.y = cy - ((cy - v.y) * k) / v.k; v.k = k;
    redraw((t) => t + 1);
  };

  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => { const c = cv.current!, d = window.devicePixelRatio || 1; c.width = el.clientWidth * d; c.height = el.clientHeight * d; if (!view.current.fitted) fitView(); else redraw((t) => t + 1); });
    ro.observe(el);
    const onWheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('wheel', onWheel); };
  }, [w, h]);
  useEffect(() => { view.current.fitted = false; if (wrap.current?.clientWidth) fitView(); }, [src]);

  useEffect(() => {
    api({ toScreen: ([x, y]) => { const r = wrap.current!.getBoundingClientRect(), v = view.current; return { x: r.left + v.x + x * v.k, y: r.top + v.y + y * v.k }; } });
  });

  // draw
  useEffect(() => {
    const c = cv.current;
    if (!c || !c.width) return;
    const ctx = c.getContext('2d')!, d = window.devicePixelRatio || 1, v = view.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0f0c'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(d * v.k, 0, 0, d * v.k, d * v.x, d * v.y);
    ctx.imageSmoothingEnabled = v.k < 4;
    ctx.drawImage(src, 0, 0, w, h);
    if (overlay) { ctx.globalAlpha = 0.5; ctx.drawImage(overlay, 0, 0, w, h); ctx.globalAlpha = 1; }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
    ctx.strokeRect(v.x, v.y, w * v.k, h * v.k);
    const S = (p: Pt): Pt => [v.x + p[0] * v.k, v.y + p[1] * v.k];
    for (const [a, b, col] of links) {
      const [ax, ay] = S(a), [bx, by] = S(b);
      if (Math.hypot(ax - bx, ay - by) < 3) continue;
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
    }
    for (const m of marks) {
      const [x, y] = S([m.x, m.y]);
      if (m.ring) { ctx.strokeStyle = m.color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.stroke(); continue; }
      // a crosshair through the exact spot, and a numbered tag beside it
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x + 11, y); ctx.moveTo(x, y - 11); ctx.lineTo(x, y + 11); ctx.stroke();
      ctx.strokeStyle = m.color; ctx.lineWidth = 2;
      if (m.pending) ctx.setLineDash([3, 2]);
      ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x + 11, y); ctx.moveTo(x, y - 11); ctx.lineTo(x, y + 11); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = m.color; ctx.beginPath(); ctx.arc(x + 15, y - 15, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b0f0c'; ctx.font = '700 11px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(m.label, x + 15, y - 14.5);
    }
  });

  const gesture = useRef<{ kind: 'pan' | 'mark'; key?: string; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);
  const local = (e: React.PointerEvent): Pt => { const r = wrap.current!.getBoundingClientRect(), v = view.current; return [(e.clientX - r.left - v.x) / v.k, (e.clientY - r.top - v.y) / v.k]; };
  const clampIn = (p: Pt): Pt => [Math.max(0, Math.min(w, p[0])), Math.max(0, Math.min(h, p[1]))];
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const r = wrap.current!.getBoundingClientRect(), v = view.current, sx = e.clientX - r.left, sy = e.clientY - r.top;
    const hit = live.current.marks.filter((m) => !m.ring).find((m) => Math.hypot(v.x + m.x * v.k - sx, v.y + m.y * v.k - sy) <= 12);
    gesture.current = hit ? { kind: 'mark', key: hit.key, sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, moved: false } : { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) { const r = wrap.current!.getBoundingClientRect(), v = view.current, sx = e.clientX - r.left, sy = e.clientY - r.top; wrap.current!.style.cursor = live.current.marks.some((m) => !m.ring && Math.hypot(v.x + m.x * v.k - sx, v.y + m.y * v.k - sy) <= 12) ? 'move' : 'crosshair'; return; }
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 4) return;
    g.moved = true;
    if (g.kind === 'mark') live.current.onDrag(g.key!, clampIn(local(e)));
    else { view.current.x = g.vx + e.clientX - g.sx; view.current.y = g.vy + e.clientY - g.sy; wrap.current!.style.cursor = 'grabbing'; redraw((t) => t + 1); }
  };
  const onUp = (e: React.PointerEvent) => {
    const g = gesture.current; gesture.current = null;
    if (!g || g.moved || g.kind === 'mark') return;
    const p = local(e);
    if (p[0] >= 0 && p[1] >= 0 && p[0] <= w && p[1] <= h) live.current.onPick(p);
  };

  const zb = 'w-7 h-7 rounded-lg bg-zinc-950/80 border border-white/10 text-zinc-300 hover:text-white flex items-center justify-center';
  return (
    <div ref={wrap} className="relative flex-1 min-h-[180px] select-none touch-none" style={{ cursor: 'crosshair' }} data-match-pane={testId}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { gesture.current = null; }}>
      <canvas ref={cv} className="absolute inset-0 w-full h-full" />
      <div className="absolute right-2 bottom-2 flex flex-col gap-1" onPointerDown={(e) => e.stopPropagation()}>
        <button className={zb} title="Zoom in" onClick={() => { const el = wrap.current!; zoomAt(1.6, el.clientWidth / 2, el.clientHeight / 2); }}><Plus size={13} /></button>
        <button className={zb} title="Zoom out" onClick={() => { const el = wrap.current!; zoomAt(1 / 1.6, el.clientWidth / 2, el.clientHeight / 2); }}><Minus size={13} /></button>
        <button className={zb} title="Fit the whole picture" onClick={fitView}><Maximize2 size={12} /></button>
      </div>
      <div className="absolute left-2 bottom-2 text-[10px] text-zinc-400 bg-zinc-950/70 rounded-md px-1.5 py-0.5 pointer-events-none">Scroll to zoom, drag to pan, drag a point to fine-tune it</div>
    </div>
  );
}
