'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server');

test('authorizes each device and serves immutable, content-addressed frames', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'eink-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'displays.json');
  const token = 'this-is-a-long-test-token';
  await fs.writeFile(configPath, JSON.stringify({ displays: {
    room: { token, title: 'Rooms', layout: 'temperatures', include: [], exclude: [] },
    bedroom: { token: 'another-long-test-token-123', title: 'Bedroom', layout: 'temperatures', include: [], exclude: [] }
  } }));
  let state = '20';
  const server = createServer({ configPath, haToken: 'test', fetchImpl: async () => ({
    ok: true, json: async () => [{ entity_id: 'sensor.room', state, attributes: { device_class: 'temperature' } }]
  }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/v1/displays/room`;
  assert.equal((await fetch(`${base}/version`)).status, 401);
  const options = { headers: { 'X-Display-Token': token } };
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/v1/displays/bedroom/version`, options)).status, 401);
  const first = await (await fetch(`${base}/version`, options)).text();
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(await (await fetch(`${base}/version`, options)).text(), first);
  const frame = await fetch(`${base}/images/${first}.png`, options);
  assert.equal(frame.status, 200);
  assert.equal(frame.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${base}/images/${'0'.repeat(64)}.png`, options)).status, 404);
  state = '21';
  const second = await (await fetch(`${base}/version`, options)).text();
  assert.notEqual(first, second);
  assert.equal((await fetch(`${base}/images/${first}.png`, options)).status, 200);
  await fs.writeFile(configPath, JSON.stringify({ displays: {
    room: { token, title: 'Updated layout', layout: 'temperatures', columns: 1, include: [], exclude: [] }
  } }));
  assert.notEqual(await (await fetch(`${base}/version`, options)).text(), second);
});

test('returns an error when Home Assistant is unavailable', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'eink-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'displays.json');
  await fs.writeFile(configPath, JSON.stringify({ displays: {
    room: { token: 'this-is-a-long-test-token', title: 'Rooms', layout: 'temperatures', include: [], exclude: [] }
  } }));
  const server = createServer({ configPath, haToken: 'test', fetchImpl: async () => ({ ok: false, status: 503 }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/displays/room/version`, {
    headers: { 'X-Display-Token': 'this-is-a-long-test-token' }
  });
  assert.equal(response.status, 500);
});
