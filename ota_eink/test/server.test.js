'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createServer, validateDisplay } = require('../src/server');
const sharp = require('sharp');

test('serves a LilyGO-sized frame while retaining its model after content updates', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'eink-lilygo-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'displays.json');
  const token = 'this-is-a-long-test-token';
  const display = { token, title: 'Room', layout: 'temperatures', model: 'lilygo-t5-213-b74', include: [], exclude: [] };
  assert.throws(() => validateDisplay('room', { ...display, model: 'unknown' }), /Unknown display model/);
  await fs.writeFile(configPath, JSON.stringify({ displays: { room: display } }));
  const server = createServer({ configPath, haToken: 'test', fetchImpl: async () => ({
    ok: true, json: async () => []
  }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/v1/displays/room`;
  const headers = { 'X-Display-Token': token };
  const version = await (await fetch(`${base}/version`, { headers })).text();
  const image = Buffer.from(await (await fetch(`${base}/images/${version}.png`, { headers })).arrayBuffer());
  assert.deepEqual(await sharp(image).metadata().then(({ width, height }) => [width, height]), [250, 122]);
  assert.equal((await fetch(`${base}/config`, {
    method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Updated' })
  })).status, 200);
  assert.equal(JSON.parse(await fs.readFile(configPath, 'utf8')).displays.room.model, display.model);
});

test('serves widget screens based on live Home Assistant entity states', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'eink-widgets-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'displays.json');
  const token = 'this-is-a-long-test-token';
  await fs.writeFile(configPath, JSON.stringify({ displays: {
    room: { token, title: 'Room', layout: 'widgets', include: [], exclude: [], screens: [
      { when: { entity: 'binary_sensor.door', equals: 'on' }, widgets: [
        { type: 'text', x: 10, y: 30, text: 'Door open' }
      ] },
      { widgets: [{ type: 'entity', entity: 'sensor.humidity', x: 10, y: 30 }] }
    ] }
  } }));
  const states = [
    { entity_id: 'binary_sensor.door', state: 'off' },
    { entity_id: 'sensor.humidity', state: '55' }
  ];
  const server = createServer({ configPath, haToken: 'test', fetchImpl: async () => ({
    ok: true, json: async () => states
  }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/v1/displays/room/version`;
  const options = { headers: { 'X-Display-Token': token } };
  const first = await (await fetch(url, options)).text();
  assert.match(first, /^[a-f0-9]{64}$/);
  states[0].state = 'on';
  assert.notEqual(await (await fetch(url, options)).text(), first);
});

test('persists authenticated battery reports per display and rejects invalid values', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'eink-battery-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'displays.json');
  const token = 'this-is-a-long-test-token';
  await fs.writeFile(configPath, JSON.stringify({ displays: {
    room: { token, title: 'Room', layout: 'temperatures', include: [], exclude: [] },
    other: { token: 'another-long-test-token-123', title: 'Other', layout: 'temperatures', include: [], exclude: [] }
  } }));
  const options = { configPath, haToken: 'test', fetchImpl: async () => ({ ok: true, json: async () => [] }) };
  let server = createServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = () => `http://127.0.0.1:${server.address().port}/v1/displays`;
  const headers = { 'X-Display-Token': token, 'Content-Type': 'application/json' };
  const post = (id, value, customHeaders = headers) => fetch(`${base()}/${id}/battery`, {
    method: 'POST', headers: customHeaders, body: JSON.stringify({ voltage: value })
  });
  assert.equal((await post('other', 4.1)).status, 401);
  assert.equal((await post('room', '4.1')).status, 400);
  assert.equal((await post('room', 7)).status, 400);
  assert.equal((await post('room', 4.1)).status, 204);
  assert.equal((await post('room', 3.9)).status, 204);
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'ota_eink_battery', 'room.json'), 'utf8')).voltage, 3.9);
  let status = await (await fetch(`${base()}/room/status`, { headers })).json();
  assert.equal(status.battery.voltage, 3.9);
  assert.ok(!Number.isNaN(Date.parse(status.battery.measured_at)));
  await new Promise(resolve => server.close(resolve));
  server = createServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  status = await (await fetch(`${base()}/room/status`, { headers })).json();
  assert.equal(status.battery.voltage, 3.9);
  status = await (await fetch(`${base()}/other/status`, {
    headers: { 'X-Display-Token': 'another-long-test-token-123' }
  })).json();
  assert.equal(status.battery, null);
});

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
  let status = await (await fetch(`${base}/status`, options)).json();
  assert.equal(status.pending, true);
  assert.equal(status.version, first);
  const frame = await fetch(`${base}/images/${first}.png`, options);
  assert.equal(frame.status, 200);
  assert.equal(frame.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${base}/images/${'0'.repeat(64)}.png`, options)).status, 404);
  assert.equal((await fetch(`${base}/ack`, {
    ...options,
    method: 'POST',
    headers: { ...options.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: first })
  })).status, 200);
  status = await (await fetch(`${base}/status`, options)).json();
  assert.equal(status.pending, false);
  assert.equal(status.received_version, first);
  state = '21';
  const second = await (await fetch(`${base}/version`, options)).text();
  assert.notEqual(first, second);
  status = await (await fetch(`${base}/status`, options)).json();
  assert.equal(status.pending, true);
  assert.equal(status.version, second);
  assert.equal((await fetch(`${base}/ack`, {
    ...options,
    method: 'POST',
    headers: { ...options.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: first })
  })).status, 200);
  status = await (await fetch(`${base}/status`, options)).json();
  assert.equal(status.pending, true, 'acknowledging a stale frame does not clear a newer update');
  assert.equal((await fetch(`${base}/ack`, {
    ...options,
    method: 'POST',
    headers: { ...options.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: '0'.repeat(64) })
  })).status, 409);

  const patchResponse = await fetch(`${base}/config`, {
    ...options,
    method: 'PATCH',
    headers: { ...options.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Updated layout',
      include: ['sensor.room'],
      exclude: [],
      columns: 1
    })
  });
  assert.equal(patchResponse.status, 200);
  const savedConfig = JSON.parse(await fs.readFile(configPath, 'utf8'));
  assert.deepEqual(savedConfig.displays.room, {
    token,
    title: 'Updated layout',
    layout: 'temperatures',
    include: ['sensor.room'],
    exclude: [],
    columns: 1
  });
  status = await (await fetch(`${base}/status`, options)).json();
  assert.equal(status.pending, true, 'changing display settings creates a new pending image');
  assert.equal((await fetch(`${base}/config`, {
    ...options,
    method: 'PATCH',
    headers: { ...options.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ columns: 5 })
  })).status, 400);
  assert.equal((await fetch(`${base}/config`, {
    ...options,
    method: 'PATCH',
    headers: { ...options.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ columns: null })
  })).status, 200);
  const automaticConfig = JSON.parse(await fs.readFile(configPath, 'utf8'));
  assert.equal(Object.hasOwn(automaticConfig.displays.room, 'columns'), false);

  assert.equal((await fetch(`${base}/images/${first}.png`, options)).status, 200);
  await fs.writeFile(configPath, JSON.stringify({ displays: {
    room: { token, title: 'Updated layout', layout: 'temperatures', columns: 1, include: [], exclude: [] }
  } }));
  assert.notEqual(await (await fetch(`${base}/version`, options)).text(), second);
});

test('acknowledgements are isolated between displays and require each display token', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'eink-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'displays.json');
  const roomToken = 'room-token-with-at-least-24-characters';
  const bedroomToken = 'bedroom-token-with-at-least-24-chars';
  await fs.writeFile(configPath, JSON.stringify({ displays: {
    room: { token: roomToken, title: 'Room', layout: 'temperatures', include: [], exclude: [] },
    bedroom: { token: bedroomToken, title: 'Bedroom', layout: 'temperatures', include: [], exclude: [] }
  } }));
  const server = createServer({ configPath, haToken: 'test', fetchImpl: async () => ({
    ok: true, json: async () => []
  }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));

  const root = `http://127.0.0.1:${server.address().port}/v1/displays`;
  const roomHeaders = { 'X-Display-Token': roomToken };
  const bedroomHeaders = { 'X-Display-Token': bedroomToken };
  const roomVersion = await (await fetch(`${root}/room/version`, { headers: roomHeaders })).text();
  const bedroomVersion = await (await fetch(`${root}/bedroom/version`, { headers: bedroomHeaders })).text();
  await fetch(`${root}/room/ack`, {
    method: 'POST',
    headers: { ...roomHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: roomVersion })
  });

  assert.equal((await (await fetch(`${root}/room/status`, { headers: roomHeaders })).json()).pending, false);
  assert.equal((await (await fetch(`${root}/bedroom/status`, { headers: bedroomHeaders })).json()).pending, true);
  assert.equal((await fetch(`${root}/bedroom/ack`, {
    method: 'POST',
    headers: { ...roomHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: bedroomVersion })
  })).status, 401);

  const bedroomPatch = await fetch(`${root}/bedroom/config`, {
    method: 'PATCH',
    headers: { ...bedroomHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Private bedroom view', include: ['sensor.bedroom'] })
  });
  assert.equal(bedroomPatch.status, 200);
  const savedConfig = JSON.parse(await fs.readFile(configPath, 'utf8'));
  assert.equal(savedConfig.displays.room.title, 'Room');
  assert.equal(savedConfig.displays.bedroom.title, 'Private bedroom view');
  assert.deepEqual(savedConfig.displays.bedroom.include, ['sensor.bedroom']);
  assert.equal((await (await fetch(`${root}/room/status`, { headers: roomHeaders })).json()).pending, false);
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

test('returns each display helper sleep duration and defaults invalid values to ten minutes', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'eink-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'displays.json');
  const roomToken = 'room-token-with-at-least-24-characters';
  const bedroomToken = 'bedroom-token-with-at-least-24-chars';
  await fs.writeFile(configPath, JSON.stringify({ displays: {
    room: { token: roomToken, title: 'Room', layout: 'temperatures', include: [], exclude: [],
      sleep_minutes_entity: 'input_number.room_sleep' },
    bedroom: { token: bedroomToken, title: 'Bedroom', layout: 'temperatures', include: [], exclude: [],
      sleep_minutes_entity: 'input_number.bedroom_sleep' }
  } }));
  const states = [
    { entity_id: 'input_number.room_sleep', state: '1.5' },
    { entity_id: 'input_number.bedroom_sleep', state: '1440.0' }
  ];
  const server = createServer({ configPath, haToken: 'test', fetchImpl: async () => ({
    ok: true, json: async () => states
  }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = `http://127.0.0.1:${server.address().port}/v1/displays`;
  const getVersion = (id, token) => fetch(`${root}/${id}/version`, {
    headers: { 'X-Display-Token': token }
  });
  let response = await getVersion('room', roomToken);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-sleep-duration-ms'), '90000');
  assert.match(await response.text(), /^[a-f0-9]{64}$/);
  assert.equal((await getVersion('room', bedroomToken)).status, 401);
  response = await getVersion('bedroom', bedroomToken);
  assert.equal(response.headers.get('x-sleep-duration-ms'), '86400000');
  for (const invalid of ['unknown', 'unavailable', '', '0', '1440.1', 'Infinity', '0x10', '1x']) {
    states[0].state = invalid;
    response = await getVersion('room', roomToken);
    assert.equal(response.headers.get('x-sleep-duration-ms'), '600000', `invalid state ${invalid}`);
  }
  states[0].state = '1';
  assert.equal((await getVersion('room', roomToken)).headers.get('x-sleep-duration-ms'), '60000');
  states.shift();
  assert.equal((await getVersion('room', roomToken)).headers.get('x-sleep-duration-ms'), '600000');

  const patch = body => fetch(`${root}/room/config`, {
    method: 'PATCH',
    headers: { 'X-Display-Token': roomToken, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  assert.equal((await patch({ sleep_minutes_entity: 'input_number.bedroom_sleep' })).status, 200);
  assert.equal((await getVersion('room', roomToken)).headers.get('x-sleep-duration-ms'), '86400000');
  let saved = JSON.parse(await fs.readFile(configPath, 'utf8'));
  assert.equal(saved.displays.room.token, roomToken);
  assert.equal(saved.displays.room.title, 'Room');
  assert.equal(saved.displays.bedroom.sleep_minutes_entity, 'input_number.bedroom_sleep');
  assert.equal((await patch({ sleep_minutes_entity: 'sensor.room_sleep' })).status, 400);
  assert.equal((await patch({ sleep_minutes_entity: null })).status, 200);
  assert.equal((await getVersion('room', roomToken)).headers.get('x-sleep-duration-ms'), '600000');
  saved = JSON.parse(await fs.readFile(configPath, 'utf8'));
  assert.equal(Object.hasOwn(saved.displays.room, 'sleep_minutes_entity'), false);
});

test('rejects invalid configured sleep helpers', () => {
  const display = { token: 'this-is-a-long-test-token', title: 'Room',
    layout: 'temperatures', include: [], exclude: [] };
  assert.doesNotThrow(() => validateDisplay('room', { ...display, sleep_minutes_entity: 'input_number.room_sleep' }));
  for (const invalid of [null, 10, 'sensor.room_sleep', 'input_number.']) {
    assert.throws(() => validateDisplay('room', { ...display, sleep_minutes_entity: invalid }));
  }
});

test('queues, serves and acknowledges each display firmware without losing newer updates', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'eink-firmware-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const firmwareDir = path.join(dir, 'ota_eink_firmware');
  await fs.mkdir(firmwareDir);
  const configPath = path.join(dir, 'displays.json');
  const token = 'this+is/a-long-test-token=';
  const otherToken = 'another-long-test-token-123';
  await fs.writeFile(configPath, JSON.stringify({ displays: {
    room: { token, title: 'Room', layout: 'temperatures', include: [], exclude: [] },
    bedroom: { token: otherToken, title: 'Bedroom', layout: 'temperatures', include: [], exclude: [] }
  } }));
  const server = createServer({ configPath, haToken: 'test',
    fetchImpl: async () => ({ ok: true, json: async () => [] }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = `http://127.0.0.1:${server.address().port}/v1/displays`;
  const headers = { 'X-Display-Token': token, 'Content-Type': 'application/json' };
  const queue = () => fetch(`${root}/room/firmware`, { method: 'POST', headers });
  assert.equal((await queue()).status, 400);
  await fs.writeFile(path.join(firmwareDir, 'room.ota.bin'), 'not firmware');
  assert.equal((await queue()).status, 400);
  const image = Buffer.alloc(512, 7);
  image[0] = 0xe9;
  await fs.writeFile(path.join(firmwareDir, 'room.ota.bin'), image);
  assert.equal((await queue()).status, 200);
  const version = crypto.createHash('sha256').update(image).digest('hex');
  const md5 = crypto.createHash('md5').update(image).digest('hex');
  let response = await fetch(`${root}/room/version`, { headers });
  assert.equal(response.headers.get('x-firmware-version'), version);
  assert.equal(response.headers.get('x-firmware-md5'), md5);
  assert.equal(response.headers.get('x-firmware-size'), String(image.length));
  assert.equal((await response.text()).length, 64);
  assert.equal((await (await fetch(`${root}/room/status`, { headers })).json()).firmware_pending, true);
  assert.equal((await (await fetch(`${root}/bedroom/status`, {
    headers: { 'X-Display-Token': otherToken }
  })).json()).firmware_pending, false);
  const download = `${root}/room/firmware/${version}.bin`;
  assert.equal((await fetch(download, { headers })).status, 401);
  const auth = { Authorization: `Basic ${Buffer.from(`room:${token}`).toString('base64')}` };
  response = await fetch(download, { headers: auth });
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);
  const encodedAuth = { Authorization: `Basic ${Buffer.from(`room:${encodeURIComponent(token)}`).toString('base64')}` };
  assert.equal((await fetch(download, { headers: encodedAuth })).status, 200);
  assert.equal((await fetch(download, {
    headers: { Authorization: `Basic ${Buffer.from('room:wrong-token').toString('base64')}` }
  })).status, 401);
  await fs.writeFile(path.join(firmwareDir, `room-${version}.bin`), Buffer.alloc(image.length));
  assert.equal((await fetch(download, { headers: auth })).status, 500);
  assert.equal((await (await fetch(`${root}/room/status`, { headers })).json()).firmware_pending, true);
  assert.equal((await queue()).status, 200);
  const newer = Buffer.from(image);
  newer[1] = 8;
  await fs.writeFile(path.join(firmwareDir, 'room.ota.bin'), newer);
  assert.equal((await queue()).status, 200);
  const newerVersion = crypto.createHash('sha256').update(newer).digest('hex');
  const ack = value => fetch(`${root}/room/firmware/ack`, {
    method: 'POST', headers, body: JSON.stringify({ version: value })
  });
  assert.equal((await ack(version)).status, 409);
  assert.equal((await fetch(download, { headers: auth })).status, 404);
  assert.equal((await (await fetch(`${root}/room/status`, { headers })).json()).firmware_version, newerVersion);
  assert.equal((await ack(newerVersion)).status, 200);
  assert.equal((await (await fetch(`${root}/room/status`, { headers })).json()).firmware_pending, false);
  assert.equal((await queue()).status, 200);
  const restarted = createServer({ configPath, haToken: 'test',
    fetchImpl: async () => ({ ok: true, json: async () => [] }) });
  await new Promise(resolve => restarted.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => restarted.close(resolve)));
  const restartedStatus = await (await fetch(
    `http://127.0.0.1:${restarted.address().port}/v1/displays/room/status`, { headers }
  )).json();
  assert.equal(restartedStatus.firmware_version, newerVersion);
  assert.equal(restartedStatus.firmware_pending, true);
  assert.equal((await fetch(`${root}/room/firmware`, { method: 'DELETE', headers })).status, 200);
  assert.equal((await (await fetch(`${root}/room/status`, { headers })).json()).firmware_pending, false);
});
