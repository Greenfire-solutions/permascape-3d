// Starts its own server on 8142 against a throwaway data folder and proves it is talking to
// THAT process (pid from /api/whoami) before touching anything. Never uses the live data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PERMASCAPE_TEST_PORT || 8142);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'permascape-test-'));
let child;

test.before(async () => {
  child = spawn(process.execPath, [path.join(ROOT, 'server/server.mjs')], { env: { ...process.env, PERMASCAPE_PORT: String(PORT), PERMASCAPE_DATA: DATA }, stdio: 'pipe' });
  let exited = null;
  child.on('exit', (c) => { exited = c; });
  for (let i = 0; i < 50; i++) {
    if (exited !== null) throw new Error(`test server exited with ${exited}; is ${PORT} taken?`);
    try {
      const w = await (await fetch(`${B}/api/whoami`)).json();
      if (w.app === 'permascape-3d' && w.pid === child.pid) return;
      throw new Error(`port ${PORT} answered as someone else (${w.app} pid ${w.pid})`);
    } catch (e) { if (String(e.message).includes('answered')) throw e; }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('test server did not start');
});

test.after(() => { child?.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

test('whoami names the app, folder and data dir', async () => {
  const w = await (await fetch(`${B}/api/whoami`)).json();
  assert.equal(w.app, 'permascape-3d');
  assert.equal(w.project, ROOT);
  assert.equal(w.data, DATA);
});

test('projects: save, list, load, delete', async () => {
  const p = { id: 'test-site-1', name: 'Test site', version: 1, created: new Date().toISOString(), site: { address: 'Nowhere', size: 100 }, objects: [{ id: 'a' }], features: [], heights: '', originalHeights: '' };
  const put = await fetch(`${B}/api/projects/${p.id}`, { method: 'PUT', body: JSON.stringify(p) });
  assert.equal(put.status, 200);
  const list = (await (await fetch(`${B}/api/projects`)).json()).projects;
  assert.equal(list.length, 1);
  assert.equal(list[0].objects, 1);
  const got = await (await fetch(`${B}/api/projects/${p.id}`)).json();
  assert.equal(got.name, 'Test site');
  assert.ok(got.updated);
  assert.equal((await fetch(`${B}/api/projects/${p.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await (await fetch(`${B}/api/projects`)).json()).projects.length, 0);
  assert.equal((await fetch(`${B}/api/projects/${p.id}`)).status, 404);
});

test('project pictures: store, serve, refuse, prune, and go with the project', async () => {
  const id = 'test-site-images';
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]);
  const img = (name) => `${B}/api/projects/${id}/images/${name}`;
  assert.equal((await fetch(img('a-1.png'), { method: 'PUT', body: png })).status, 200);
  assert.equal((await fetch(img('b-2.jpg'), { method: 'PUT', body: jpg })).status, 200);
  const got = await fetch(img('a-1.png'));
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(png));
  assert.equal((await fetch(img('c-3.png'), { method: 'PUT', body: jpg })).status, 400, 'a JPEG sent as PNG is refused');
  assert.equal((await fetch(img('x.gif'), { method: 'PUT', body: png })).status, 400, 'only jpg and png names');
  assert.equal((await fetch(`${B}/api/projects/${id}/images/..%2F..%2Fprofile.json`)).status, 400, 'no way out of the folder');
  assert.equal((await fetch(`${B}/api/projects/..%2Fx/images/a-1.png`)).status, 400);
  assert.equal((await fetch(img('zzz.png'))).status, 404);
  // the pictures do not show up as projects
  assert.equal((await (await fetch(`${B}/api/projects`)).json()).projects.length, 0);
  const pr = await (await fetch(img('prune'), { method: 'POST', body: JSON.stringify({ keep: ['b-2.jpg'] }) })).json();
  assert.equal(pr.removed, 1);
  assert.equal((await fetch(img('a-1.png'))).status, 404, 'pruned');
  assert.equal((await fetch(img('b-2.jpg'))).status, 200, 'kept');
  // deleting the project moves its pictures aside with it
  await fetch(`${B}/api/projects/${id}`, { method: 'PUT', body: JSON.stringify({ id, name: 'Pictures', site: {}, objects: [], features: [] }) });
  assert.equal((await fetch(`${B}/api/projects/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(img('b-2.jpg'))).status, 404);
  assert.ok(fs.readdirSync(path.join(DATA, 'projects')).some((f) => f.startsWith(`${id}.images.deleted-`)));
});

test('refuses bad ids, mismatched ids and bad numbers', async () => {
  assert.equal((await fetch(`${B}/api/projects/..%2Fetc`)).status, 400);
  assert.equal((await fetch(`${B}/api/projects/abc`, { method: 'PUT', body: JSON.stringify({ id: 'xyz' }) })).status, 400);
  assert.equal((await fetch(`${B}/api/terrain?lat=999&lon=0&size=100&n=128`)).status, 400);
  assert.equal((await fetch(`${B}/api/terrain?lat=40&lon=0&size=100&n=100`)).status, 400);
  assert.equal((await fetch(`${B}/api/tile/3/99/1`)).status, 400);
  assert.equal((await fetch(`${B}/api/geocode?q=`)).status, 400);
});

test('serves the app shell', async () => {
  const r = await fetch(`${B}/`);
  if (!fs.existsSync(path.join(ROOT, 'dist/index.html'))) return assert.equal(r.status, 503);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Permascape 3D/);
  assert.equal((await fetch(`${B}/some/deep/link`)).status, 200, 'unknown paths fall back to the app');
});
