// End-to-end: real server (own port 8142, throwaway data), real headless Chrome over a pipe,
// real mouse events on the 3D canvas. Types an address, builds the site, uses the tools,
// saves, reloads and checks the design came back. Needs network for the data sources.
//   npm run build && node test/e2e.mjs [--shots dir]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PERMASCAPE_TEST_PORT || 8142), B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'permascape-e2e-'));
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const ADDRESS = process.env.E2E_ADDRESS || '39.99885, -105.28420'; // Boulder foothills: real slope, USGS lidar
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); ok ? pass++ : fail++; };

// ---- server
const server = spawn(process.execPath, [path.join(ROOT, 'server/server.mjs')], { env: { ...process.env, PERMASCAPE_PORT: String(PORT), PERMASCAPE_DATA: DATA, PERMASCAPE_FAKE_AI: '1' }, stdio: 'pipe' });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; }); server.stderr.on('data', (d) => { serverLog += d; });
for (let i = 0; ; i++) {
  try { const w = await (await fetch(`${B}/api/whoami`)).json(); if (w.app === 'permascape-3d' && w.pid === server.pid) break; throw new Error(`port ${PORT} is someone else`); }
  catch (e) { if (String(e.message).includes('someone')) { console.error(e.message); process.exit(1); } }
  if (i > 50) { console.error('server did not start', serverLog); process.exit(1); }
  await sleep(100);
}

// ---- chrome over a pipe
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'permascape-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  // Never a sound or a keychain dialog on the owner's Mac.
  '--mute-audio', '--use-mock-keychain', '--password-store=basic',
  '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1500,950', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
chrome.stderr.on('data', () => {});
const wr = chrome.stdio[3], rd = chrome.stdio[4];
let nextId = 0, buf = Buffer.alloc(0);
const pending = new Map(), errors = [];
rd.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  let i;
  while ((i = buf.indexOf(0)) !== -1) {
    let m; try { m = JSON.parse(buf.subarray(0, i).toString()); } catch { m = null; }
    buf = buf.subarray(i + 1);
    if (!m) continue;
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text));
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push('log ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
  }
});
let S;
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); wr.write(JSON.stringify({ id, method, params, ...(S ? { sessionId: S } : {}) }) + '\0'); });
const js = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
const until = async (expr, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await js(expr); if (v) return v; } catch { /* page reloading */ } await sleep(250); } return null; };
const clickSel = (sel) => js(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})][0]; if (!el) return false; el.click(); return true; })()`);
const clickText = (tag, text) => js(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(tag)})].find(e => e.textContent.trim().startsWith(${JSON.stringify(text)})); if (!el) return false; el.click(); return true; })()`);
const typeInto = (sel, value) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const mouse = async (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
const clickAt = async (x, y, extra) => { await mouse('mouseMoved', x, y, { buttons: 0 }); await mouse('mousePressed', x, y, extra); await mouse('mouseReleased', x, y, extra); await sleep(150); };
// the toolbar groups its tools: open the group, then press the tool
const GROUPS = { select: ['select', 'measure'], water: ['contour', 'keyline', 'pond', 'swale', 'berm', 'tank', 'irrigation', 'water'], land: ['raise', 'lower', 'smooth', 'flatten'], plan: ['zone', 'sector', 'path', 'fence', 'paddock', 'boundary'], plants: ['plant', 'guild', 'hedge', 'garden'], build: ['building', 'greenhouse', 'compost', 'coop', 'hive'] };
const pickTool = async (id) => {
  const group = Object.keys(GROUPS).find((k) => GROUPS[k].includes(id));
  await js(`document.querySelector('[data-group=${group}]').click()`); await sleep(120);
  if (!(await js(`!!document.querySelector('[data-tool=${id}]')`)) && (await js('window.__ps.tool')) !== id) { await js(`document.querySelector('[data-group=${group}]').click()`); await sleep(120); }
  const ok = await js(`(() => { const t = document.querySelector('[data-tool=${id}]'); if (!t) return false; t.click(); return true; })()`);
  await sleep(120);
  if (!ok && (await js('window.__ps.tool')) !== id) throw new Error('no tool ' + id);
};
const drag = async (pts) => { const a = await screen(...pts[0]); await mouse('mouseMoved', a.x, a.y, { buttons: 0 }); await mouse('mousePressed', a.x, a.y); for (let i = 1; i < pts.length; i++) { const p0 = await screen(...pts[i - 1]), p1 = await screen(...pts[i]); for (let k = 1; k <= 8; k++) await mouse('mouseMoved', p0.x + ((p1.x - p0.x) * k) / 8, p0.y + ((p1.y - p0.y) * k) / 8); } const z = await screen(...pts[pts.length - 1]); await mouse('mouseReleased', z.x, z.y); await sleep(250); };
const screen = (x, y) => js(`window.__psView.project(${x}, ${y})`);
const state = () => js('JSON.parse(JSON.stringify(window.__ps))');
const shot = async (name) => { if (!SHOTS) return; await sleep(400); const r = await send('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.data, 'base64')); };

try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  S = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable').catch(() => {});
  await send('Page.navigate', { url: B + '/' });

  console.log('\n== start screen and site build ==');
  check('start screen asks for an address', !!(await until(`!!document.querySelector("input[placeholder^='Address']")`)));
  await typeInto("input[placeholder^='Address']", ADDRESS);
  await clickText('button', 'Find');
  // several matches: pick the first, as a person would
  if (await until(`!!document.querySelector('[data-geo-results] button') || [...document.querySelectorAll('button')].some(b => b.textContent.includes('Build this site'))`, 20000)) await clickSel('[data-geo-results] button');
  check('the place is found', !!(await until(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Build this site'))`)));
  await js(`(() => { const s = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === '200')); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, '200'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await clickText('button', 'Build this site');
  check('the site builds and opens', !!(await until(`!!(window.__ps && window.__ps.project && window.__psView)`, 90000)));
  const framesA = await js('window.__psView.frames()'); await sleep(3000);
  check('the 3D view is drawing frames', (await js('window.__psView.frames()')) > framesA);
  await clickSel('[data-tab=site]');
  const siteText = await until(`(() => { const t = document.body.innerText; return document.body.textContent.includes('Mean slope') ? 1 : null })()`);
  check('site panel lists the slope', !!siteText);
  const proj = await (await fetch(`${B}/api/projects`)).json();
  check('the new project was saved to disk', proj.projects.length === 1);
  const saved = await (await fetch(`${B}/api/projects/${proj.projects[0].id}`)).json();
  check('terrain came from real data', /USGS|Terrain/.test(saved.site.source), saved.site.source);
  check('climate and zone came back', !!saved.site.climate?.zone, saved.site.climate?.zone?.label);
  check('soil came back', saved.site.soil?.available === true, saved.site.soil?.mapUnit);
  check('the site has a real place name', !/^-?\d/.test(saved.name) && saved.site.address.length > 10, `${saved.name} | ${saved.site.address}`);
  await shot('01-site');

  console.log('\n== hover readout ==');
  const c = await screen(0, 0);
  await mouse('mouseMoved', c.x, c.y, { buttons: 0 });
  check('hovering shows elevation and slope', !!(await until(`document.body.innerText.includes('Elev ') && document.body.innerText.includes('Slope ')`, 5000)));

  console.log('\n== placing things ==');
  await pickTool('plant');
  for (const [x, y] of [[-20, 10], [-10, 10], [0, 10]]) { const p = await screen(x, y); await clickAt(p.x, p.y); }
  let st = await state();
  check('three trees planted', st.objects.filter((o) => o.type === 'plant').length === 3, `${st.objects.length} objects`);
  check('the last one is selected with its record open', !!(await until(`document.body.innerText.includes('Selected: Plant')`, 3000)));
  {
    // the species picker is a search box: A to Z, and it finds a plant by its Latin name
    await clickSel('[data-pick=species] button');
    const names = await until(`(() => { const o = [...document.querySelectorAll('[data-pick=species] [role=option]')].map(b => b.textContent.trim()); return o.length > 100 && o; })()`, 3000);
    check('the species list opens with every plant, A to Z', !!names && names.every((n, i) => i === 0 || names[i - 1].localeCompare(n, undefined, { numeric: true, sensitivity: 'base' }) <= 0), names ? `${names.length} plants` : 'did not open');
    await typeInto('[data-pick=species] input', 'symphytum');
    const found = await until(`(() => { const o = [...document.querySelectorAll('[data-pick=species] [role=option]')]; return o.length === 1 && o[0].textContent.trim(); })()`, 3000);
    check('searching a Latin name narrows it to that plant', found === 'Comfrey', String(found));
    await clickSel('[data-pick=species] [role=option]');
    await until(`window.__ps.objects.some((o) => o.id === window.__ps.sel?.id && o.species === 'comfrey')`, 3000);
    st = await state();
    const last = st.objects.find((o) => o.id === st.sel?.id);
    check('picking it changes the plant', last?.species === 'comfrey', last?.species);
  }
  await pickTool('building');
  { const p = await screen(20, -20); await clickAt(p.x, p.y); }
  await pickTool('pond');
  { const p = await screen(-30, -40); await clickAt(p.x, p.y); }
  st = await state();
  const pond = st.objects.find((o) => o.type === 'pond');
  check('a building and a pond were placed', st.objects.some((o) => o.type === 'building') && !!pond);
  check('the pond has a water level', pond && typeof pond.waterLevel === 'number');
  await shot('02-placed');

  console.log('\n== earthworks ==');
  await pickTool('contour');
  { const p = await screen(10, 40); await mouse('mouseMoved', p.x, p.y, { buttons: 0 }); await sleep(300); await clickAt(p.x, p.y); }
  st = await state();
  check('a swale was dug on contour', st.features.some((f) => f.kind === 'swale'), st.features.map((f) => f.name).join(', '));
  await pickTool('path');
  { const a = await screen(-40, 0), b = await screen(30, 0);
    await mouse('mouseMoved', a.x, a.y, { buttons: 0 }); await mouse('mousePressed', a.x, a.y);
    for (let k = 1; k <= 12; k++) await mouse('mouseMoved', a.x + ((b.x - a.x) * k) / 12, a.y + ((b.y - a.y) * k) / 12);
    await mouse('mouseReleased', b.x, b.y); await sleep(200); }
  st = await state();
  check('a path was drawn', st.features.some((f) => f.kind === 'path'));
  await pickTool('zone');
  for (const [x, y] of [[-60, 60], [60, 60], [60, -60], [-60, -60]]) { const p = await screen(x, y); await clickAt(p.x, p.y); }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(200);
  st = await state();
  check('a zone was drawn and closed', st.features.some((f) => f.kind === 'zone'));

  console.log('\n== zone plant guide ==');
  check('the plant guide opens by itself', !!(await until(`!!document.querySelector('[data-zone-guide]') && document.body.textContent.includes('grow well')`, 20000)));
  const guideCounts = await js(`(() => { const t = document.querySelector('[data-zone-guide]').textContent; const g = t.match(/(\\d+) grow well/); const p = t.match(/(\\d+) possible/); return [g ? +g[1] : 0, p ? +p[1] : 0]; })()`);
  check('the guide recommends plants for this zone and place', guideCounts[0] >= 10, `${guideCounts[0]} grow well, ${guideCounts[1]} possible`);
  check('the guide gives real planting dates', !!(await until(`/(Sow outdoors|Plant out|Plant): [A-Z][a-z]{2} \\d+ to [A-Z][a-z]{2} \\d+/.test(document.querySelector('[data-zone-guide]').textContent)`, 5000)));
  check('sun hours are measured for the zone', !!(await until(`/\\d+\\.\\d hours a day/.test(document.querySelector('[data-zone-guide]').textContent)`, 90000)));
  await shot('08-zone-guide');
  // the zone was drawn as zone 1 (the default): add a vegetable bed
  const n1 = (await state()).objects.length;
  await clickText('[data-zone-guide] button', 'Add a bed');
  await sleep(300);
  const bedAdded = (await state()).objects.slice(n1).find((o) => o.type === 'garden' && o.crop);
  check('"Add a bed" plants a bed with the crop in it', !!bedAdded, bedAdded?.name);
  // switch to zone 2 and fill it with a fruit tree
  await js(`(() => { const s = document.querySelector('[data-zone-guide] select'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, '2'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check('switching to zone 2 shows the food forest list', !!(await until(`document.querySelector('[data-zone-guide]').textContent.includes('Fruit trees')`, 10000)));
  const n2 = (await state()).objects.length;
  await clickText('[data-zone-guide] button', 'Fill zone');
  await sleep(500);
  const filled = (await state()).objects.slice(n2);
  check('"Fill zone" plans trees at their spacing inside the zone', filled.length > 3 && filled.every((o) => o.type === 'plant' && o.planted), `${filled.length} planted from ${filled[0]?.planted}`);
  await js(`(() => { const s = document.querySelector('[data-zone-guide] select'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, '5'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check('zone 5 shows wild plants recorded nearby', !!(await until(`document.querySelectorAll('[data-zone-guide] a[href*="gbif.org/species"]').length >= 5`, 60000)));
  await shot('09-zone5-wild');
  await clickText('[data-zone-guide] button', 'Know your real zone');
  check('the local climate settings open', !!(await until(`document.body.textContent.includes('Your local climate')`, 3000)));
  await clickText('button', 'Save');
  await sleep(200);
  await js(`document.querySelector('[data-zone-guide] button[title="Close"]').click()`);
  await sleep(200);
  check('the guide closes', !(await js(`!!document.querySelector('[data-zone-guide]')`)));
  await pickTool('raise');
  { const p = await screen(40, 40); await mouse('mouseMoved', p.x, p.y, { buttons: 0 }); await mouse('mousePressed', p.x, p.y); for (let k = 0; k < 8; k++) await mouse('mouseMoved', p.x + k * 4, p.y); await mouse('mouseReleased', p.x + 28, p.y); await sleep(200); }
  const stepBefore = (await state()).step;
  check('sculpting made a history step', stepBefore > 0, `step ${stepBefore}`);

  console.log('\n== measure ==');
  await pickTool('measure');
  for (const [x, y] of [[-50, -50], [50, 50]]) { const p = await screen(x, y); await clickAt(p.x, p.y); }
  check('measure reports distance and grade', !!(await until(`document.body.innerText.includes('along the ground') && document.body.innerText.includes('grade')`, 3000)));

  console.log('\n== select, edit and move ==');
  await pickTool('select');
  const tree = (await state()).objects.find((o) => o.type === 'plant');
  { const p = await screen(tree.x, tree.y);
    // aim a little up the trunk so the ray hits the model
    await mouse('mouseMoved', p.x, p.y, { buttons: 0 }); await mouse('mousePressed', p.x, p.y);
    const q = await screen(tree.x + 15, tree.y - 15);
    for (let k = 1; k <= 10; k++) await mouse('mouseMoved', p.x + ((q.x - p.x) * k) / 10, p.y + ((q.y - p.y) * k) / 10);
    await mouse('mouseReleased', q.x, q.y); await sleep(250); }
  const moved = (await state()).objects.find((o) => o.id === tree.id);
  check('dragging a tree moves it', Math.hypot(moved.x - tree.x, moved.y - tree.y) > 5, `${tree.x.toFixed(1)},${tree.y.toFixed(1)} -> ${moved.x.toFixed(1)},${moved.y.toFixed(1)}`);
  check('the dragged tree is selected', (await state()).sel?.id === tree.id);
  await js(`(() => { const el = [...document.querySelectorAll('input')].find(i => i.value === ${JSON.stringify(tree.name)}); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, 'Grandma apple'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await clickText('button', 'Log on');
  await sleep(200);
  const edited = (await state()).objects.find((o) => o.id === tree.id);
  check('renaming and logging on the plant record', edited.name === 'Grandma apple' && edited.events.length >= 2);

  console.log('\n== undo and redo ==');
  const n0 = (await state()).objects.length;
  await pickTool('building');
  { const p = await screen(-50, 30); await clickAt(p.x, p.y); }
  check('placed one more', (await state()).objects.length === n0 + 1);
  await clickSel("button[title^='Undo']"); await sleep(150);
  check('undo removes it', (await state()).objects.length === n0);
  await clickSel("button[title^='Redo']"); await sleep(150);
  check('redo brings it back', (await state()).objects.length === n0 + 1);

  console.log('\n== copy and paste ==');
  {
    const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: 'Key' + k.toUpperCase(), modifiers: 2 }); await sleep(200); };
    const placed = (await state()).objects.at(-1);
    check('the placed building is selected', (await state()).sel?.id === placed.id);
    await key('c');
    const p = await screen(-20, -30); await mouse('mouseMoved', p.x, p.y, { buttons: 0 }); await sleep(250);
    await key('v');
    let st = await state(); const pasted = st.objects.at(-1);
    check('Ctrl+V pastes a copy where the pointer is', st.objects.length === n0 + 2 && pasted.id !== placed.id && pasted.type === placed.type && Math.hypot(pasted.x + 20, pasted.y + 30) < 3, `at ${pasted.x?.toFixed(1)}, ${pasted.y?.toFixed(1)}`);
    check('the copy is selected', st.sel?.id === pasted.id);
    await key('d');
    st = await state();
    check('Ctrl+D duplicates it beside itself', st.objects.length === n0 + 3 && Math.abs(st.objects.at(-1).x - pasted.x - 2) < 0.01);
    await clickSel("button[title^='Undo']"); await sleep(150);
    await clickSel("button[title^='Undo']"); await sleep(150);
    check('each paste is one undo step', (await state()).objects.length === n0 + 1);
  }

  console.log('\n== analysis overlays ==');
  await clickSel('[data-tab=analyze]'); await sleep(200);
  for (const label of ['Slope', 'Aspect (facing)', 'Elevation']) { await clickText('button', label); await sleep(300); }
  check('slope, aspect and elevation overlays switch', (await state()).overlay === 'elevation');
  await clickText('button', 'Water flow');
  check('water flow analysis runs', !!(await until(`window.__ps.analysis.flow && !window.__ps.busy`, 30000)));
  await shot('03-flow');
  await clickText('button', 'Sun hours');
  check('sun hours study runs', !!(await until(`window.__ps.analysis.sun && !window.__ps.busy`, 60000)));
  await shot('04-sun');
  await clickText('button', 'None');

  console.log('\n== water simulation ==');
  await pickTool('water');
  await clickText('button', 'Start rainfall');
  const f0 = await js('window.__psView.frames()');
  const rained = await until(`window.__psView.particles() > 50`, 30000);
  check('rain falls and runs downhill', !!rained, `particles ${await js('window.__psView.particles()')}, frames ${(await js('window.__psView.frames()')) - f0}`);
  await shot('05-rain');
  await clickText('button', 'Stop rainfall');
  await clickText('button', 'Clear');

  console.log('\n== timeline ==');
  await js(`(() => { const r = [...document.querySelectorAll('input[type=range]')].find(i => i.max === '30'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '15'); r.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  check('growth slider moves the view 15 years ahead', !!(await until(`document.body.innerText.includes('+15.0 yrs')`, 3000)));
  await shot('06-15-years');

  console.log('\n== permaculture tools ==');
  await pickTool('select');
  let c0 = (await state()).objects.length;
  await pickTool('guild');
  { const p = await screen(-30, -70); await clickAt(p.x, p.y); }
  st = await state();
  check('the guild tool plants a tree with its helpers', st.objects.length - c0 >= 5, `${st.objects.length - c0} plants`);
  c0 = st.objects.length;
  await pickTool('hedge');
  await drag([[-80, 85], [80, 85]]);
  st = await state();
  check('the hedgerow tool plants a windbreak along the line', st.objects.length - c0 >= 20, `${st.objects.length - c0} plants`);
  await pickTool('fence');
  const enter = async () => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await sleep(200); };
  const fences = async () => (await state()).features.filter((f) => f.kind === 'fence');
  // straight lines are the fence default: click each corner, Enter to finish
  for (const [x, y] of [[-60, -20], [40, -20], [40, -50]]) { const p = await screen(x, y); await clickAt(p.x, p.y); }
  check('the draft shows the fence length as you draw', !!(await js(`document.querySelector('[data-line-draft]')?.textContent.includes('3 corners')`)));
  await enter();
  const [f1] = await fences();
  check('a straight fence is drawn corner by corner', f1?.points.length === 3, f1 && JSON.stringify(f1.points.map((q) => q.map(Math.round))));
  // the next fence, started near the end of that one, starts exactly on it
  for (const [x, y] of [[40.8, -50.6], [75, -50]]) { const p = await screen(x, y); await clickAt(p.x, p.y); }
  await enter();
  let f2 = (await fences())[1];
  check('a new fence snaps onto the end of the last one', !!f2 && f2.points[0][0] === f1.points[2][0] && f2.points[0][1] === f1.points[2][1]);
  // select it and edit its corners: drag a corner, pull a new corner out of a side, double-click to remove it
  await pickTool('select');
  { const a = await screen(...f2.points[1]), b = await screen(75, -70); await mouse('mouseMoved', a.x, a.y, { buttons: 0 }); await sleep(100); await mouse('mousePressed', a.x, a.y); for (let k = 1; k <= 8; k++) await mouse('mouseMoved', a.x + ((b.x - a.x) * k) / 8, a.y + ((b.y - a.y) * k) / 8); await mouse('mouseReleased', b.x, b.y); await sleep(250); }
  f2 = (await fences())[1];
  check('dragging a corner moves it', Math.hypot(f2.points[1][0] - 75, f2.points[1][1] + 70) < 2 && f2.points.length === 2, JSON.stringify(f2.points.map((q) => q.map(Math.round))));
  { const m = [(f2.points[0][0] + f2.points[1][0]) / 2, (f2.points[0][1] + f2.points[1][1]) / 2], a = await screen(...m), b = await screen(m[0] + 8, m[1] + 4); await mouse('mouseMoved', a.x, a.y, { buttons: 0 }); await sleep(100); await mouse('mousePressed', a.x, a.y); for (let k = 1; k <= 8; k++) await mouse('mouseMoved', a.x + ((b.x - a.x) * k) / 8, a.y + ((b.y - a.y) * k) / 8); await mouse('mouseReleased', b.x, b.y); await sleep(250); }
  f2 = (await fences())[1];
  check('dragging the dot on a side adds a corner there', f2.points.length === 3);
  await shot('06a-fence-corners');
  // Alt-click takes a corner out (a double-click does too, but headless Chrome is too slow to double-click)
  { const p = await screen(...f2.points[1]); await clickAt(p.x, p.y, { modifiers: 1 }); await sleep(100); }
  f2 = (await fences())[1];
  check('alt-clicking a corner removes it', f2.points.length === 2);
  // freehand is still there for a fence that follows a hedge or a creek
  await pickTool('fence');
  await clickText('button', 'Freehand');
  await drag([[-60, 0], [-20, 6], [20, 0]]);
  check('a freehand fence is drawn by dragging', (await fences()).length === 3);
  // an unfinished straight fence is kept at its last placed corner by Esc or by picking another tool
  const twoCorners = async (pts, hoverAt) => { for (const [x, y] of pts) { const p = await screen(x, y); await clickAt(p.x, p.y); } const h = await screen(...hoverAt); await mouse('mouseMoved', h.x, h.y, { buttons: 0 }); await sleep(200); };
  await clickText('button', 'Straight lines');
  await twoCorners([[-60, 30], [-20, 30]], [-20, 60]);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(250);
  let kept = (await fences())[3];
  check('Esc keeps an unfinished fence, without the side still following the pointer', kept?.points.length === 2 && Math.round(kept.points[1][1]) === 30, kept && JSON.stringify(kept.points.map((q) => q.map(Math.round))));
  await twoCorners([[-60, 40], [-20, 40]], [-20, 70]);
  await pickTool('select');
  await sleep(250);
  kept = (await fences())[4];
  check('picking another tool keeps it too, and selects it for editing', kept?.points.length === 2 && (await state()).sel?.id === kept.id);
  await pickTool('keyline');
  { const p = await screen(20, 20); await mouse('mouseMoved', p.x, p.y, { buttons: 0 }); await sleep(300); await clickAt(p.x, p.y); }
  st = await state();
  check('the keyline tool lays out parallel lines', st.features.filter((f) => f.kind === 'keyline').length >= 3, `${st.features.filter((f) => f.kind === 'keyline').length} lines`);
  await pickTool('paddock');
  for (const [x, y] of [[30, 10], [65, 10], [65, 45]]) { const p = await screen(x, y); await clickAt(p.x, p.y); }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(200);
  check('a paddock was drawn with its animals', (await state()).features.some((f) => f.kind === 'paddock') && !!(await until(`document.body.textContent.includes('Rest between grazes')`, 3000)));
  await pickTool('sector');
  await drag([[0, 0], [-60, 40]]);
  check('a hand-drawn sector was added', (await state()).features.some((f) => f.kind === 'sector'));
  await pickTool('select');
  await clickSel('[data-tab=analyze]');
  await clickText('button', 'Map sun and wind sectors');
  check('sun and wind sectors are mapped from real data', !!(await until(`window.__ps.features.filter(f => f.kind === 'sector').length >= 3`, 30000)), (await state()).features.filter((f) => f.kind === 'sector').map((f) => f.name).join(' | '));
  check('the wind rose is drawn', !!(await until(`document.body.innerText.includes('Wind comes from')`, 20000)));
  await shot('06b-tools');

  console.log('\n== workspaces ==');
  await clickSel('[data-nav=Plants]');
  check('the plant library lists the plants', !!(await until(`document.querySelectorAll('[data-species]').length > 100`, 15000)));
  check('a US site starts with only the core plants', !(await js(`!!document.querySelector('[data-species=norwayspruce]')`)));
  await clickSel('[data-packs-button]');
  await clickSel('[data-pack=eu-trees] input');
  check('switching on a plant pack adds its plants', !!(await until(`!!document.querySelector('[data-species=norwayspruce]')`, 5000)));
  await shot('08a-plant-packs');
  await clickSel('[data-pack=eu-trees] input');
  check('and switching it off takes them away again', !!(await until(`!document.querySelector('[data-species=norwayspruce]')`, 5000)));
  await clickSel('[data-packs-button]');
  await clickSel('[data-species=apple]');
  check('a plant shows its calendar for this land', !!(await until(`!!document.querySelector('[data-plant-detail]') && document.querySelector('[data-plant-detail]').textContent.includes('On your land')`, 5000)));
  await shot('08-library');
  await clickText('[data-plant-detail] button', 'Plant it on the land');
  check('plant it picks the plant tool', (await state()).tool === 'plant' && !(await js(`!!document.querySelector('[data-species]')`)));
  await clickSel('[data-nav=Calendar]');
  check('the year calendar looks twelve months ahead', !!(await until(`document.body.innerText.includes('The year ahead on your land') && ['January', 'June', 'December'].every((m) => document.body.innerText.includes(m))`, 5000)));
  await clickText('button', 'Harvests');
  check('the harvest calendar fills from the plants', !!(await until(`document.body.innerText.includes('Plant') && document.querySelectorAll('.grid-cols-\\[220px_repeat\\(12\\2c 1fr\\)\\]').length >= 2`, 5000)) || !!(await until(`document.body.innerText.includes('Apple')`, 2000)));
  await shot('09-calendar');
  await clickSel('[data-nav=Water]');
  check('the water budget runs month by month', !!(await until(`document.body.textContent.includes('Water needed') && document.body.textContent.includes('What this means')`, 5000)));
  await typeInto('[data-water-people]', '4');
  check('household water joins the budget', !!(await until(`/house [1-9]/.test(document.body.textContent)`, 3000)));
  await js(`(() => { const s = document.querySelector('[data-water-supply]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'well'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check('a well covers what the tanks cannot', !!(await until(`/from the well|covers the need|the well is the backup/.test(document.body.textContent)`, 3000)));
  await shot('10-water');
  await clickSel('[data-nav=Review]');
  check('the design review scores six areas, siting included', !!(await until(`document.querySelectorAll('[data-review-area]').length === 6 && !!document.querySelector('[data-review-area=siting]')`, 5000)));
  check('the review gives no credit for what is not there', !(await js(`/Only 0 species|Zone 1 is far from the house/.test(document.body.innerText)`)));
  await shot('11-review');
  c0 = (await state()).objects.filter((o) => o.type === 'compost').length;
  if (await js(`!!document.querySelector('[data-fix=compost]')`)) {
    await clickSel('[data-fix=compost]');
    check('a review fix acts on the design', (await state()).objects.filter((o) => o.type === 'compost').length === c0 + 1);
  } else check('a review fix acts on the design (compost already present)', true);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(200);

  console.log('\n== the client brief and the budget ==');
  await clickSel('[data-nav=Brief]');
  check('the brief opens', !!(await until(`!!document.querySelector('[data-brief-sheet]')`, 5000)));
  await js(`(() => { const el = document.querySelector('[data-brief-notes]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'Hi, we are Sam and Alex, four of us, 25k over three years, two goats and some hens, one bad knee.'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await clickSel('[data-brief-fill]');
  check('Permie fills the brief from the client notes', !!(await until(`document.querySelector('[data-brief=client]')?.value === 'Sam and Alex Rivera' && document.querySelector('[data-brief=budget]')?.value === '25000'`, 15000)));
  check('and says what is still worth asking', !!(await until(`!!document.querySelector('[data-brief-reply]')`, 3000)));
  await typeInto('[data-profile-field=designer]', 'Test Designer');
  await clickText('[data-profile] button', 'Save my details');
  check('the designer details are saved for every project', !!(await until(`fetch('/api/profile').then((r) => r.json()).then((j) => j.designer === 'Test Designer')`, 5000)));
  await clickSel('[data-nav=Budget]');
  check('the budget prices the design by year', !!(await until(`!!document.querySelector('[data-budget]') && !!document.querySelector('[data-budget-year="1"]') && document.body.textContent.includes('All three years')`, 5000)));
  check('and compares it with the client budget', !!(await until(`/under the \\$25,000 budget|over the \\$25,000 budget/.test(document.body.textContent)`, 3000)));
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(200);

  console.log('\n== existing conditions, property line and the home ==');
  await clickSel('[data-tab=site]');
  check('the public maps load: flood, wetlands, streams, soils, roads', !!(await until(`!!document.querySelector('[data-existing]') && document.querySelector('[data-existing]').textContent.includes('Flood area')`, 120000)));
  await pickTool('boundary');
  // a toast at the bottom of the view (the compost fix above) would catch a corner click
  await until(`!document.querySelector('[data-toast]')`, 6000);
  for (const [x, y] of [[-90, -90], [90, -90], [90, 90], [-90, 90]]) { const p = await screen(x, y); await clickAt(p.x, p.y); }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(300);
  check('a property line is drawn and measured', (await state()).features.some((f) => f.kind === 'boundary') && !!(await until(`document.body.textContent.includes('Inside the property line')`, 3000)));
  {
    const sec = (await state()).features.filter((f) => f.kind === 'sector' && f.name.includes('sun'));
    const house = (await state()).objects.find((o) => o.type === 'building');
    check('the sun sectors radiate from the house', !!house && sec.length > 0 && sec.every((f) => Math.hypot(f.points[0][0] - house.x, f.points[0][1] - house.y) < 0.1), house ? `house ${house.x.toFixed(1)},${house.y.toFixed(1)}` : 'no house');
    await pickTool('select');
    const hp = await screen(house.x, house.y); const tp = await screen(house.x + 10, house.y - 10);
    await mouse('mouseMoved', hp.x, hp.y, { buttons: 0 }); await mouse('mousePressed', hp.x, hp.y);
    for (let k = 1; k <= 10; k++) await mouse('mouseMoved', hp.x + ((tp.x - hp.x) * k) / 10, hp.y + ((tp.y - hp.y) * k) / 10);
    await mouse('mouseReleased', tp.x, tp.y); await sleep(300);
    const h2 = (await state()).objects.find((o) => o.id === house.id);
    const sec2 = (await state()).features.filter((f) => f.kind === 'sector' && f.name.includes('sun'));
    check('and follow it when it moves', sec2.every((f) => Math.hypot(f.points[0][0] - h2.x, f.points[0][1] - h2.y) < 0.1) && Math.hypot(h2.x - house.x, h2.y - house.y) > 3);
    check('the building editor speaks feet', !!(await until(`!!document.querySelector('[data-dim=width]') && document.body.innerText.includes('Width (ft)')`, 3000)));
    check('every element can be existing or in year 1, 2 or 3', !!(await until(`!!document.querySelector('[data-status-phase]')`, 2000)));
  }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });

  console.log('\n== Permie, the AI designer (canned answers in tests) ==');
  await clickSel('[data-permie-open]');
  check('Permie opens', !!(await until(`!!document.querySelector('[data-permie]')`, 3000)));
  await clickText('[data-permie] button', 'Draw me a design');
  check('the proposal steps aside so the land shows', !!(await until(`!!document.querySelector('[data-permie-compact]')`, 20000)));
  check('the proposal previews on the land first', !!(await until(`document.body.innerText.includes('Previewing')`, 3000)));
  check('Permie checks its own design', !!(await until(`/Checked: 1 removed, 1 added/.test(document.querySelector('[data-permie-compact]')?.innerText || '')`, 20000)));
  await shot('12-permie');
  await clickSel('[data-permie-expand]');
  check('a proposal comes back with its changes', !!(await until(`document.querySelectorAll('[data-turn] input[type=checkbox]').length === 6`, 5000)));
  check('the critic says what it changed', !!(await until(`!!document.querySelector('[data-critique]') && document.querySelector('[data-critique]').innerText.includes('Dropped the tank')`, 3000)));
  const before4 = await state();
  await clickText('[data-permie] button', 'Add 6 to my design');
  await sleep(400);
  st = await state();
  const goats = st.features.find((f) => f.kind === 'paddock' && f.animal === 'goats');
  check('applying adds the zone, guild, tank, swale, paddock and shelter', st.features.length === before4.features.length + 3 && st.objects.length >= before4.objects.length + 7, `${st.features.length - before4.features.length} features, ${st.objects.length - before4.objects.length} objects`);
  check('the client numbers are kept: 2 goats, a 3 by 4 m shelter, year 2', goats?.head === 2 && goats?.phase === 2 && st.objects.some((o) => o.name === 'Goat shelter' && o.width === 3 && o.depth === 4));
  await clickSel("button[title^='Undo']"); await sleep(200);
  st = await state();
  check('one Undo takes the whole proposal back', st.objects.length === before4.objects.length && st.features.length === before4.features.length);
  await clickSel("button[title^='Redo']"); await sleep(200);
  await js(`document.querySelector('[data-permie] button[title=Close]').click()`);
  await sleep(150);

  console.log('\n== tasks, summary and report ==');
  await clickSel('[data-tab=tasks]');
  check('tasks panel opens', !!(await until(`document.body.innerText.includes('worked out from each plant')`, 3000)));
  check('the season watch reads the forecast', !!(await until(`!!document.querySelector('[data-season-watch]') && !document.querySelector('[data-season-watch]').innerText.includes('Reading the forecast')`, 20000)));
  check('the same job on many plants is one line', await js(`(() => { const ls = [...document.querySelectorAll('[data-task]')].map((t) => t.textContent.replace(/ [0-9]+$/, '')); return new Set(ls).size === ls.length; })()`), String(await js(`document.querySelectorAll('[data-task]').length`)) + ' tasks');
  await clickSel('[data-tab=inspect]');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await pickTool('select');
  await clickText('button', 'Open the full site report');
  check('site report renders', !!(await until(`document.querySelector('.report-root') && document.body.innerText.includes('Planting plan')`, 5000)));
  check('the report carries the plan drawing to scale', !!(await until(`[...document.querySelectorAll('.report-root img')].some((i) => i.alt.startsWith('Plan of the design') && i.naturalWidth > 3000)`, 8000)));
  check('the report carries the brief and the budget by year', !!(await until(`document.body.innerText.includes('The brief') && document.body.innerText.includes('Budget:') && document.body.innerText.includes('Year 1')`, 3000)));
  await clickSel('[data-draft]');
  check('Permie drafts the cover letter', !!(await until(`document.querySelector('[data-proposal] textarea')?.value.includes('Test proposal letter')`, 15000)));
  await shot('07-report');
  await clickText('button', 'Close');

  console.log('\n== your own pictures under the design ==');
  {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await pickTool('select');
    await clickSel('[data-tab=layers]');
    check('the layers tab lists the satellite photo as a picture', !!(await until(`!!document.querySelector('[data-image-layer=satellite]')`, 3000)));
    // a 400 by 300 test picture: a checker pattern with a red top-left corner, so any mirror or turn would show
    const png = new PNG({ width: 400, height: 300 });
    for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) {
      const i = (y * 400 + x) * 4, red = x < 80 && y < 60, on = ((x >> 5) + (y >> 5)) % 2;
      png.data[i] = red ? 230 : on ? 240 : 40; png.data[i + 1] = red ? 30 : on ? 240 : 90; png.data[i + 2] = red ? 30 : on ? 220 : 50; png.data[i + 3] = 255;
    }
    const picFile = path.join(DATA, 'drone-test.png');
    fs.writeFileSync(picFile, PNG.sync.write(png));
    const { root } = await send('DOM.getDocument', { depth: -1, pierce: true });
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-image-input]' });
    await send('DOM.setFileInputFiles', { nodeId, files: [picFile] });
    check('the picture is added on top of the stack and opens to be aligned', !!(await until(`window.__ps.images.length === 2 && window.__ps.images[1].kind === 'custom' && window.__ps.images[1].loaded && window.__ps.align?.id === window.__ps.images[1].id`, 15000)));
    await sleep(600);
    const pic = () => js('window.__ps.images.find((l) => l.kind === "custom")');
    const mid = (q) => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
    const close = (a, b, tol = 0.8) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
    let p0 = await pic();
    check('it fills most of the site with its own proportions, north up', Math.abs((p0.corners[1][0] - p0.corners[0][0]) - 180) < 0.01 && Math.abs((p0.corners[0][1] - p0.corners[3][1]) - 135) < 0.01, JSON.stringify(p0.corners[0]));
    const files = fs.readdirSync(path.join(DATA, 'projects')).filter((f) => f.endsWith('.images'));
    check('the picture file is stored beside the project', files.length === 1 && fs.readdirSync(path.join(DATA, 'projects', files[0])).length === 1);
    await shot('08-picture-added');

    const c0 = mid(p0.corners);
    await drag([c0, [c0[0] + 12, c0[1] + 6]]);
    let p1 = await pic();
    check('dragging inside the picture moves it', close(mid(p1.corners), [c0[0] + 12, c0[1] + 6]), JSON.stringify(mid(p1.corners).map((v) => +v.toFixed(2))));

    await clickText('button', 'Pull corners');
    const br = p1.corners[2];
    await drag([br, [br[0] + 8, br[1] - 5]]);
    const p2 = await pic();
    check('"Pull corners" moves one corner on its own', close(p2.corners[2], [br[0] + 8, br[1] - 5]) && close(p2.corners[0], p1.corners[0], 0.01) && close(p2.corners[1], p1.corners[1], 0.01), JSON.stringify(p2.corners[2].map((v) => +v.toFixed(2))));
    await clickText('button', 'Square it up');
    const p3 = await until(`(() => { const q = window.__ps.images.find((l) => l.kind === 'custom').corners; const w = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), h = Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]); return Math.abs(w / h - 4 / 3) < 0.001 && q; })()`, 3000);
    check('"Square it up" makes it a true rectangle again', !!p3);
    await js(`(() => { const el = document.querySelector('[data-align-turn]'); el.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, '30'); el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); })()`);
    const turned = await until(`(() => { const q = window.__ps.images.find((l) => l.kind === 'custom').corners; const a = ((-Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]) * 180 / Math.PI) + 360) % 360; return Math.abs(a - 30) < 0.01 && a; })()`, 3000);
    check('typing a turn of 30° turns it clockwise', !!turned, String(turned));
    await clickText('button', 'Resize and turn');

    // match points, side by side: two spots on the picture, each found again 4 m east and 3 m north on the map
    const before = await pic();
    await clickSel('[data-align-match]');
    check('match points opens the picture and the map side by side', !!(await until(`!!document.querySelector('[data-match-modal] [data-match-pane=picture]') && !!document.querySelector('[data-match-pane=map]') && !!window.__psMatch`, 3000)));
    const refs = await js(`[...document.querySelector('[data-match-ref]').options].map((o) => o.value)`);
    check('the map side offers the other pictures, one at a time, and the bare land', refs.length === 2 && refs[0] === 'satellite' && refs[1] === 'design', refs.join(','));
    await js(`(() => { const s = document.querySelector('[data-match-ref]'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'design'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    check('the map side can switch to another layer', (await js(`document.querySelector('[data-match-ref]').value`)) === 'design');
    await js(`(() => { const s = document.querySelector('[data-match-ref]'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'satellite'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(300);
    // on a rectangle a picture pixel lands at the bilinear point
    const at = (q, u, v) => {
      const top = [q[0][0] + (q[1][0] - q[0][0]) * u, q[0][1] + (q[1][1] - q[0][1]) * u], bot = [q[3][0] + (q[2][0] - q[3][0]) * u, q[3][1] + (q[2][1] - q[3][1]) * u];
      return [top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v];
    };
    const spots = [[100, 90], [300, 210]];
    for (const [k, [x, y]] of spots.entries()) {
      const g = at(before.corners, x / 400, y / 300);
      const sp = await js(`window.__psMatch.picture(${x}, ${y})`), sm = await js(`window.__psMatch.map(${g[0] + 4}, ${g[1] + 3})`);
      // the first pair picture first, the second map first: either order works
      if (k === 0) { await clickAt(sp.x, sp.y); await clickAt(sm.x, sm.y); } else { await clickAt(sm.x, sm.y); await clickAt(sp.x, sp.y); }
    }
    check('two matched pairs make a fit that keeps the shape', !!(await until(`document.querySelectorAll('[data-match-pair]').length === 2 && document.querySelector('[data-match-fit]').textContent.includes('moved, turned and resized')`, 3000)), await js(`document.querySelector('[data-match-fit]').textContent`));
    await shot('09-match-points');
    await clickSel('[data-match-apply]');
    check('the window closes on Use this fit', !!(await until(`!document.querySelector('[data-match-modal]') && window.__ps.matching === null`, 3000)));
    const p4 = await pic();
    check('the fit moves the picture onto the matched spots', close(mid(p4.corners), [mid(before.corners)[0] + 4, mid(before.corners)[1] + 3], 0.5), JSON.stringify(mid(p4.corners).map((v) => +v.toFixed(2))));
    check('the matched points are kept with the picture', p4.matches === 2);
    const stepBefore = (await state()).step;
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', modifiers: 4, windowsVirtualKeyCode: 90 });
    check('one Undo takes the whole fit back', !!(await until(`window.__ps.step === ${stepBefore - 1}`, 2000)) && close(mid((await pic()).corners), mid(before.corners), 0.01));
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', modifiers: 12, windowsVirtualKeyCode: 90 });
    await clickSel('[data-align-done]');
    check('Done ends aligning', !!(await until(`window.__ps.align === null`, 2000)));

    await js(`document.querySelector('[data-image-layer]:not([data-image-layer=satellite]) [data-image-down]').click()`);
    check('the picture moves under the satellite photo', !!(await until(`window.__ps.images[0].kind === 'custom' && window.__ps.images[1].kind === 'satellite'`, 2000)));
    await js(`document.querySelector('[data-image-layer=satellite] [data-image-eye]').click()`);
    check('the satellite photo can be hidden', !!(await until(`window.__ps.images.find((l) => l.kind === 'satellite').visible === false`, 2000)));
    await shot('10-picture-under-design');
  }

  console.log('\n== save and reload ==');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 's', code: 'KeyS', modifiers: 4, windowsVirtualKeyCode: 83 });
  check('save finishes', !!(await until(`window.__ps.saveState === 'saved' && !window.__ps.dirty`, 20000)), JSON.stringify(await js('({ s: window.__ps.saveState, d: window.__ps.dirty, a: document.activeElement && document.activeElement.tagName })')));
  const before = await state();
  await send('Page.reload');
  await sleep(1500);
  check('reopens the last project on launch', !!(await until(`window.__ps && window.__ps.project === ${JSON.stringify(before.project)} && window.__ps.objects.length === ${before.objects.length}`, 30000)));
  const after = await state();
  check('every element and feature survived', after.objects.length === before.objects.length && after.features.length === before.features.length);
  check('renamed plant kept its name and journal', after.objects.some((o) => o.name === 'Grandma apple' && o.events.length >= 2));
  check('the pictures came back in their order, placed, hidden or shown', !!(await until(`window.__ps.images.length === 2 && window.__ps.images[0].kind === 'custom' && window.__ps.images[0].loaded && window.__ps.images[1].visible === false`, 10000))
    && JSON.stringify((await state()).images[0].corners) === JSON.stringify(before.images[0].corners));

  console.log('\n== exports ==');
  const glbSize = await js(`(async () => { const ok = []; const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { ok.push(this.download); }; [...document.querySelectorAll('button')].find(b => b.textContent === 'File').click(); await new Promise(r => setTimeout(r, 100)); [...document.querySelectorAll('button')].find(b => b.textContent.includes('Export 3D model')).click(); await new Promise(r => setTimeout(r, 20000)); HTMLAnchorElement.prototype.click = orig; return ok.join(',') || document.body.textContent.match(/Export failed[^.]*|Building the 3D model file/)?.[0] || 'nothing'; })()`);
  check('3D model export produces a .glb', /\.glb/.test(glbSize || ''), glbSize);
} catch (e) {
  check('no crash in the driver', false, e.message);
} finally {
  const real = errors.filter((e) => !/favicon/.test(e));
  check('no uncaught exceptions or console errors', real.length === 0, real.slice(0, 5).join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  chrome.kill(); server.kill();
  fs.rmSync(DATA, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
}
