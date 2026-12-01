// The pictures under the design: the satellite photo and your own drone photos, plans and
// sketches, as a stack you can reorder, hide, fade, line up with the land, lock and remove.
import React, { useRef } from 'react';
import { Eye, EyeOff, ChevronUp, ChevronDown, Lock, LockOpen, Move, Crosshair, Trash2, ImagePlus, Images, Satellite, Check, RectangleHorizontal } from 'lucide-react';
import type { ImageLayer } from '../lib/types';
import { Quad, quadAngle, quadWidth, rotateQuad, scaleQuad } from '../lib/imageLayers';
import { imageUrl } from '../lib/imageWarp';
import { SidebarPanel, Slider, ConfirmBtn, Segmented, Btn } from './ui';
import { Units, lenIn, lenOut } from '../lib/units';

export type AlignMode = 'fit' | 'corners';

const iconBtn = 'w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none';

export function ImageLayersPanel({ layers, projectId, hasSatellite, satThumb, realSite, aligning, onAdd, onChange, onMove, onDelete, onAlign, onMatch }: {
  layers: ImageLayer[]; projectId: string; hasSatellite: boolean; satThumb: string | null; realSite: boolean; aligning: string | null;
  onAdd: (f: File) => void; onChange: (id: string, p: Partial<ImageLayer>, key?: string) => void; onMove: (id: string, dir: 1 | -1) => void;
  onDelete: (id: string) => void; onAlign: (id: string) => void; onMatch: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  // a sandbox has no satellite photo to show or hide
  const shown = layers.filter((l) => l.kind === 'custom' || realSite);
  const top = [...shown].reverse();
  return (
    <SidebarPanel title="Pictures under the design" icon={Images} right={<span className="text-[10px] text-zinc-500">{shown.length}</span>}>
      <p className="text-[11px] text-zinc-500 -mt-1">Lay your own drone photo, plan or sketch over the land and line it up. The top of the list is drawn on top. Zones, paths and contours always stay above the pictures.</p>
      <div className="space-y-2" data-image-layers>
        {top.map((l) => {
          const i = shown.indexOf(l);
          const sat = l.kind === 'satellite';
          const missing = sat && !hasSatellite;
          return (
            <div key={l.id} data-image-layer={l.id} className={`rounded-xl border p-2 space-y-2 ${aligning === l.id ? 'border-amber-300/50 bg-amber-300/[0.06]' : 'border-white/[0.07] bg-zinc-950/40'}`}>
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 rounded-lg overflow-hidden bg-zinc-900 border hairline shrink-0 flex items-center justify-center">
                  {sat ? (satThumb ? <img src={satThumb} alt="" className="w-full h-full object-cover" /> : <Satellite size={15} className="text-zinc-600" />)
                    : <img src={imageUrl(projectId, l.file!)} alt="" className={`w-full h-full object-cover ${l.visible ? '' : 'opacity-40'}`} />}
                </div>
                <div className="flex-1 min-w-0">
                  {sat ? <div className="text-[13px] text-zinc-200 truncate">{l.name}{missing ? <span className="text-zinc-500"> (not loaded)</span> : null}</div>
                    : <input value={l.name} onChange={(e) => onChange(l.id, { name: e.target.value }, `img:${l.id}:name`)} title="Rename"
                        className="w-full bg-transparent border border-transparent hover:border-white/10 focus:border-emerald-400/60 rounded-md px-1 -mx-1 py-0.5 text-[13px] text-zinc-100 focus:outline-none" />}
                  <div className="text-[10.5px] text-zinc-500 truncate">{sat ? 'Esri World Imagery, fills the site' : l.locked ? 'Locked in place' : `${l.px![0]} by ${l.px![1]} px`}</div>
                </div>
                <button className={iconBtn} title={l.visible ? 'Hide' : 'Show'} data-image-eye onClick={() => onChange(l.id, { visible: !l.visible })}>{l.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                <div className="flex flex-col">
                  <button className={`${iconBtn} !h-3.5`} title="Move up the stack" data-image-up disabled={i === shown.length - 1} onClick={() => onMove(l.id, 1)}><ChevronUp size={13} /></button>
                  <button className={`${iconBtn} !h-3.5`} title="Move down the stack" data-image-down disabled={i === 0} onClick={() => onMove(l.id, -1)}><ChevronDown size={13} /></button>
                </div>
              </div>
              {l.visible && !missing && (
                <Slider label="Opacity" value={l.opacity} min={0} max={1} step={0.05} onChange={(v) => onChange(l.id, { opacity: v }, `img:${l.id}:opacity`)} display={`${Math.round(l.opacity * 100)}%`} />
              )}
              {!sat && (
                <div className="flex items-center gap-1">
                  <Btn kind={aligning === l.id ? 'primary' : 'plain'} className="flex-1 !py-1" disabled={l.locked} onClick={() => onAlign(l.id)} title="Move, turn, resize or pull its corners on the land" data-image-align><Move size={12} /> Align</Btn>
                  <Btn className="flex-1 !py-1" disabled={l.locked} onClick={() => onMatch(l.id)} title="Click the same spots on your picture and on the map, side by side, and it lines itself up" data-image-match><Crosshair size={12} /> Match points</Btn>
                  <button className={iconBtn} title={l.locked ? 'Unlock' : 'Lock in place'} onClick={() => onChange(l.id, { locked: !l.locked })}>{l.locked ? <Lock size={13} /> : <LockOpen size={13} />}</button>
                  <ConfirmBtn kind="plain" title="Remove this picture" className="!px-1.5 !py-1 !bg-transparent !border-0 text-zinc-500 hover:!text-red-400" confirmText="Remove?" onConfirm={() => onDelete(l.id)}><Trash2 size={13} /></ConfirmBtn>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Btn className="w-full" onClick={() => input.current?.click()} data-image-add><ImagePlus size={13} /> Add a picture: drone photo, plan or sketch</Btn>
      <p className="text-[11px] text-zinc-500">JPEG, PNG or WebP. Big pictures are reduced to 4096 pixels across. A PNG keeps its transparency, so a sketch on a clear background shows the land through it.</p>
      <input ref={input} type="file" accept="image/*" className="hidden" data-image-input onChange={(e) => { const f = e.target.files?.[0]; if (f) onAdd(f); e.target.value = ''; }} />
    </SidebarPanel>
  );
}

/** Floats over the land while a picture is lined up: the way handles work, and exact numbers. */
export function AlignBar({ layer, corners, mode, units, onMode, onCorners, onSquareUp, onMatch, onDone }: {
  layer: ImageLayer; corners: Quad; mode: AlignMode; units: Units;
  onMode: (m: AlignMode) => void; onCorners: (q: Quad) => void; onSquareUp: () => void; onMatch: () => void; onDone: () => void;
}) {
  const angle = quadAngle(corners), width = quadWidth(corners);
  const num = 'w-16 bg-zinc-950/70 border border-zinc-700/70 rounded-md px-1.5 py-0.5 text-xs text-zinc-100 font-mono focus:outline-none focus:border-emerald-400/70';
  return (
    <div className="glass rounded-2xl shadow-glass px-4 py-3 text-xs text-zinc-200 space-y-2 w-[min(560px,calc(100vw-120px))]" data-align-bar>
      <div className="flex items-center gap-2">
        <Move size={14} className="text-amber-300 shrink-0" />
        <div className="flex-1 min-w-0 truncate"><b className="text-zinc-50">Aligning {layer.name}.</b> Drag inside it to move it. The amber dot turns it (Shift for 15° steps).</div>
        <Btn kind="primary" onClick={onDone} data-align-done><Check size={12} /> Done</Btn>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Segmented value={mode} onChange={onMode} options={[{ id: 'fit', label: 'Resize and turn', title: 'The white corners resize it, keeping its shape' }, { id: 'corners', label: 'Pull corners', title: 'Each white corner moves on its own, to straighten a photo taken at an angle' }]} />
        <label className="flex items-center gap-1 text-[11px] text-zinc-400">Turn
          <input key={`a${angle.toFixed(1)}`} type="number" step={1} defaultValue={+angle.toFixed(1)} className={num} data-align-turn
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && Math.abs(v - angle) > 0.01) onCorners(rotateQuad(corners, v - angle)); }} />°
        </label>
        <label className="flex items-center gap-1 text-[11px] text-zinc-400">Width
          <input key={`w${width.toFixed(2)}`} type="number" step={0.1} min={0.1} defaultValue={lenIn(width, units)} className={num} data-align-width
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            onBlur={(e) => { const v = lenOut(Number(e.target.value), units); if (v > 0 && Math.abs(v - width) > 0.001) onCorners(scaleQuad(corners, v / width)); }} />{units === 'imperial' ? 'ft' : 'm'}
        </label>
        <Btn kind="ghost" onClick={onSquareUp} title="Back to a true rectangle with the picture's own proportions"><RectangleHorizontal size={12} /> Square it up</Btn>
        <Btn kind="ghost" onClick={onMatch} data-align-match><Crosshair size={12} /> Match points</Btn>
      </div>
    </div>
  );
}
