'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const path = require('node:path');
const { render } = require('./dashboard');
const { validateWidgets } = require('./widgets');
const { displayDimensions } = require('./display-models');

const CONFIG_PATH = process.env.DISPLAYS_CONFIG || '/share/ota_eink.json';
const HA_URL = process.env.HA_URL || 'http://supervisor/core/api/states';
const HA_TOKEN = process.env.SUPERVISOR_TOKEN || process.env.HA_TOKEN;
const PORT = Number(process.env.PORT || 8090);
const MAX_BODY_BYTES = 16 * 1024;
const DEFAULT_SLEEP_MS = 10 * 60 * 1000;
const INPUT_NUMBER_ID = /^input_number\.[a-z0-9_]+$/;
const MAX_FIRMWARE_BYTES = 1835008;

function validateDisplay(id, display) {
  if (!display || typeof display !== 'object' || Array.isArray(display) ||
      typeof display.token !== 'string' || display.token.length < 24 ||
      typeof display.title !== 'string' || !display.title.trim() ||
      !['temperatures', 'widgets'].includes(display.layout) ||
      (display.sleep_minutes_entity !== undefined &&
        (typeof display.sleep_minutes_entity !== 'string' || !INPUT_NUMBER_ID.test(display.sleep_minutes_entity))) ||
      (display.columns !== undefined && (!Number.isInteger(display.columns) || display.columns < 1 || display.columns > 4)) ||
      !Array.isArray(display.include) || !Array.isArray(display.exclude) ||
      ![...display.include, ...display.exclude].every(item => typeof item === 'string' && /^sensor\.[a-z0-9_]+$/.test(item))) {
    throw new Error(`Invalid configuration for display ${id}`);
  }
  displayDimensions(display);
  if (display.layout === 'widgets') validateWidgets(display);
}

function validateDisplaysConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      !config.displays || typeof config.displays !== 'object' || Array.isArray(config.displays)) {
    throw new Error('Display configuration must contain a displays object');
  }
  for (const [id, display] of Object.entries(config.displays)) {
    if (!/^[a-z0-9-]{1,31}$/.test(id)) throw new Error(`Invalid display ID ${id}`);
    validateDisplay(id, display);
  }
}

function validateDisplayPatch(patch) {
  const allowed = new Set(['title', 'include', 'exclude', 'columns', 'sleep_minutes_entity']);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
      Object.keys(patch).length === 0 || Object.keys(patch).some(key => !allowed.has(key))) {
    throw new HttpError(400, 'Display update must contain supported content settings');
  }
  if (patch.title !== undefined && (typeof patch.title !== 'string' || !patch.title.trim())) {
    throw new HttpError(400, 'Display title must be a non-empty string');
  }
  for (const key of ['include', 'exclude']) {
    if (patch[key] !== undefined &&
        (!Array.isArray(patch[key]) || !patch[key].every(item => typeof item === 'string' && /^sensor\.[a-z0-9_]+$/.test(item)))) {
      throw new HttpError(400, `Display ${key} must contain sensor entity IDs`);
    }
  }
  if (patch.columns !== undefined && patch.columns !== null &&
      (!Number.isInteger(patch.columns) || patch.columns < 1 || patch.columns > 4)) {
    throw new HttpError(400, 'Display columns must be an integer from 1 to 4, or null for automatic sizing');
  }
  if (patch.sleep_minutes_entity !== undefined && patch.sleep_minutes_entity !== null &&
      (typeof patch.sleep_minutes_entity !== 'string' || !INPUT_NUMBER_ID.test(patch.sleep_minutes_entity))) {
    throw new HttpError(400, 'Sleep duration helper must be an input_number entity ID, or null to clear it');
  }
}

function sleepDurationMs(states, display, id) {
  if (!display.sleep_minutes_entity) return DEFAULT_SLEEP_MS;
  const state = states.find(item => item.entity_id === display.sleep_minutes_entity)?.state;
  const validNumber = typeof state === 'string' && /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(state);
  const minutes = validNumber ? Number(state) : NaN;
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
    console.warn(`Invalid or unavailable sleep helper ${display.sleep_minutes_entity} for display ${id}; using 10 minutes`);
    return DEFAULT_SLEEP_MS;
  }
  return Math.round(minutes * 60 * 1000);
}

function authorized(provided, expected) {
  if (typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request body is too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
}

async function updateDisplayConfig(configPath, id, patch) {
  validateDisplayPatch(patch);
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  validateDisplaysConfig(config);
  const current = config.displays[id];
  if (!current) throw new HttpError(404, 'Display not found');
  const updated = { ...current, ...patch };
  if (patch.columns === null) delete updated.columns;
  if (patch.sleep_minutes_entity === null) delete updated.sleep_minutes_entity;
  validateDisplay(id, updated);
  config.displays[id] = updated;

  const temporaryPath = `${configPath}.${process.pid}.tmp`;
  try {
    await fs.writeFile(temporaryPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temporaryPath, configPath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true });
    throw error;
  }
}

function firmwarePaths(firmwareDir, id, version) {
  return {
    staged: path.join(firmwareDir, `${id}.ota.bin`),
    pending: path.join(firmwareDir, `${id}.pending.json`),
    image: version ? path.join(firmwareDir, `${id}-${version}.bin`) : undefined
  };
}

async function readPendingFirmware(firmwareDir, id) {
  let contents;
  try {
    contents = await fs.readFile(firmwarePaths(firmwareDir, id).pending, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const pending = JSON.parse(contents);
  if (!pending || typeof pending.version !== 'string' || !/^[a-f0-9]{64}$/.test(pending.version) ||
      typeof pending.md5 !== 'string' || !/^[a-f0-9]{32}$/.test(pending.md5) ||
      !Number.isInteger(pending.size) || pending.size < 32 || pending.size > MAX_FIRMWARE_BYTES) {
    throw new Error(`Invalid pending firmware metadata for display ${id}`);
  }
  return pending;
}

async function queueFirmware(firmwareDir, id) {
  const paths = firmwarePaths(firmwareDir, id);
  let image;
  try {
    const stat = await fs.stat(paths.staged);
    if (!stat.isFile() || stat.size < 32 || stat.size > MAX_FIRMWARE_BYTES) {
      throw new HttpError(400, 'Staged firmware is not a valid-sized ESP32 OTA image');
    }
    image = await fs.readFile(paths.staged);
  } catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(400, `No staged OTA firmware found for display ${id}`);
    throw error;
  }
  if (image.length < 32 || image.length > MAX_FIRMWARE_BYTES || image[0] !== 0xe9) {
    throw new HttpError(400, 'Staged firmware is not a valid-sized ESP32 OTA image');
  }
  const pending = {
    version: crypto.createHash('sha256').update(image).digest('hex'),
    md5: crypto.createHash('md5').update(image).digest('hex'),
    size: image.length
  };
  const previous = await readPendingFirmware(firmwareDir, id);
  const snapshot = firmwarePaths(firmwareDir, id, pending.version).image;
  const temporary = `${paths.pending}.${process.pid}.tmp`;
  const temporaryImage = `${snapshot}.${process.pid}.tmp`;
  try {
    await fs.writeFile(temporaryImage, image, { mode: 0o600 });
    await fs.rename(temporaryImage, snapshot);
    await fs.writeFile(temporary, `${JSON.stringify(pending)}\n`, { mode: 0o600 });
    await fs.rename(temporary, paths.pending);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    await fs.rm(temporaryImage, { force: true });
    throw error;
  }
  if (previous && previous.version !== pending.version) {
    await fs.rm(firmwarePaths(firmwareDir, id, previous.version).image, { force: true });
  }
  return pending;
}

async function clearPendingFirmware(firmwareDir, id, expectedVersion) {
  const pending = await readPendingFirmware(firmwareDir, id);
  if (!pending || (expectedVersion && pending.version !== expectedVersion)) {
    throw new HttpError(409, 'Firmware update is no longer pending');
  }
  await fs.unlink(firmwarePaths(firmwareDir, id).pending);
  await fs.rm(firmwarePaths(firmwareDir, id, pending.version).image, { force: true });
}

function basicAuthorized(header, id, token) {
  if (typeof header !== 'string' || !header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0 || decoded.slice(0, colon) !== id) return false;
  const password = decoded.slice(colon + 1);
  if (authorized(password, token)) return true;
  try {
    return authorized(decodeURIComponent(password), token);
  } catch (error) {
    if (error instanceof URIError) return false;
    throw error;
  }
}

function createServer({ configPath = CONFIG_PATH, firmwareDir = path.join(path.dirname(configPath), 'ota_eink_firmware'),
  batteryDir = path.join(path.dirname(configPath), 'ota_eink_battery'),
  haUrl = HA_URL, haToken = HA_TOKEN, fetchImpl = fetch } = {}) {
  const images = new Map();
  const statuses = new Map();
  let configUpdateQueue = Promise.resolve();

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
        return;
      }
      const match = /^\/v1\/displays\/([a-z0-9-]+)\/(version|status|ack|config|battery|firmware|firmware\/ack|firmware\/([a-f0-9]{64})\.bin|images\/([a-f0-9]{64})\.png)$/.exec(url.pathname);
      if (!match) {
        res.writeHead(404).end();
        return;
      }
      const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
      const display = config.displays?.[match[1]];
      if (!display) {
        res.writeHead(404).end();
        return;
      }
      validateDisplay(match[1], display);
      const firmwareDownload = req.method === 'GET' && !!match[3];
      if (!(firmwareDownload ? basicAuthorized(req.headers.authorization, match[1], display.token) :
        authorized(req.headers['x-display-token'], display.token))) {
        res.writeHead(401).end();
        return;
      }
      const id = match[1];
      const action = match[2];
      if (req.method === 'POST' && action === 'battery') {
        const body = await readJsonBody(req);
        if (!body || typeof body.voltage !== 'number' || !Number.isFinite(body.voltage) ||
            body.voltage < 0 || body.voltage > 6) {
          throw new HttpError(400, 'Battery voltage must be a number from 0 to 6 volts');
        }
        const update = configUpdateQueue.then(async () => {
          await fs.mkdir(batteryDir, { recursive: true });
          const file = path.join(batteryDir, `${id}.json`);
          const temporary = `${file}.${process.pid}.tmp`;
          try {
            await fs.writeFile(temporary, JSON.stringify({ voltage: body.voltage, measured_at: new Date().toISOString() }), { mode: 0o600 });
            await fs.rename(temporary, file);
          } catch (error) {
            await fs.rm(temporary, { force: true });
            throw error;
          }
        });
        configUpdateQueue = update.catch(() => {});
        await update;
        res.writeHead(204).end();
        return;
      }
      if (req.method === 'GET' && action.startsWith('images/')) {
        const image = images.get(match[1])?.get(match[4]);
        if (!image) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': image.length, 'Cache-Control': 'no-store' }).end(image);
        return;
      }
      if (firmwareDownload) {
        const pending = await readPendingFirmware(firmwareDir, id);
        if (!pending || pending.version !== match[3]) throw new HttpError(404, 'Firmware is no longer pending');
        const image = await fs.readFile(firmwarePaths(firmwareDir, id, pending.version).image);
        if (image.length !== pending.size ||
            crypto.createHash('sha256').update(image).digest('hex') !== pending.version) {
          throw new Error(`Queued firmware for display ${id} is corrupt`);
        }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream',
          'Content-Length': image.length, 'Cache-Control': 'no-store' }).end(image);
        return;
      }
      if (action === 'firmware' && (req.method === 'POST' || req.method === 'DELETE')) {
        const update = configUpdateQueue.then(() => req.method === 'POST' ?
          queueFirmware(firmwareDir, id) : clearPendingFirmware(firmwareDir, id));
        configUpdateQueue = update.catch(() => {});
        await update;
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ display_id: id, pending: req.method === 'POST' }));
        return;
      }
      if (action === 'firmware/ack' && req.method === 'POST') {
        const body = await readJsonBody(req);
        if (!body || typeof body.version !== 'string' || !/^[a-f0-9]{64}$/.test(body.version)) {
          throw new HttpError(400, 'Firmware acknowledgement requires a version');
        }
        const update = configUpdateQueue.then(() => clearPendingFirmware(firmwareDir, id, body.version));
        configUpdateQueue = update.catch(() => {});
        await update;
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ display_id: id, pending: false }));
        return;
      }
      if (req.method === 'POST' && action === 'ack') {
        const body = await readJsonBody(req);
        if (!body || typeof body.version !== 'string' || !/^[a-f0-9]{64}$/.test(body.version) ||
            !images.get(id)?.has(body.version)) {
          throw new HttpError(409, 'Acknowledged image is not available for this display');
        }
        const status = statuses.get(id);
        status.receivedVersion = body.version;
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ display_id: id, pending: status.latestVersion !== status.receivedVersion }));
        return;
      }
      if (req.method === 'PATCH' && action === 'config') {
        const patch = await readJsonBody(req);
        const update = configUpdateQueue.then(() => updateDisplayConfig(configPath, id, patch));
        configUpdateQueue = update.catch(() => {});
        await update;
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ display_id: id, updated: true }));
        return;
      }
      if (req.method !== 'GET' || (action !== 'version' && action !== 'status')) {
        res.writeHead(404).end();
        return;
      }
      if (!haToken) throw new Error('Home Assistant API token is missing');
      const response = await fetchImpl(haUrl, {
        headers: { Authorization: `Bearer ${haToken}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error(`Home Assistant API returned ${response.status}`);
      const states = await response.json();
      const image = await render(states, display);
      const hash = crypto.createHash('sha256').update(image).digest('hex');
      if (!images.has(id)) images.set(id, new Map());
      const deviceImages = images.get(id);
      deviceImages.set(hash, image);
      while (deviceImages.size > 8) deviceImages.delete(deviceImages.keys().next().value);
      const status = statuses.get(id) ?? { receivedVersion: null };
      status.latestVersion = hash;
      statuses.set(id, status);
      const firmware = await readPendingFirmware(firmwareDir, id);
      if (action === 'version') {
        const headers = {
          'Content-Type': 'text/plain',
          'Cache-Control': 'no-store',
          'X-Sleep-Duration-Ms': String(sleepDurationMs(states, display, id))
        };
        if (firmware) {
          headers['X-Firmware-Version'] = firmware.version;
          headers['X-Firmware-Md5'] = firmware.md5;
          headers['X-Firmware-Size'] = String(firmware.size);
        }
        res.writeHead(200, headers).end(hash);
      } else {
        let battery = null;
        try {
          battery = JSON.parse(await fs.readFile(path.join(batteryDir, `${id}.json`), 'utf8'));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({
          display_id: id,
          version: hash,
          received_version: status.receivedVersion,
          pending: hash !== status.receivedVersion,
          firmware_pending: firmware !== null,
          firmware_version: firmware?.version ?? null,
          battery
        }));
      }
    } catch (error) {
      console.error('Display request failed:', error.message);
      if (!res.headersSent) res.writeHead(error.status || 500, { 'Content-Type': 'text/plain' });
      res.end('Display request failed; check add-on logs');
    }
  });
}

if (require.main === module) {
  createServer().listen(PORT, '0.0.0.0', () => console.log(`Display API listening on ${PORT}; configuration: ${CONFIG_PATH}`));
}

module.exports = {
  authorized, createServer, updateDisplayConfig, validateDisplay,
  validateDisplayPatch, validateDisplaysConfig
};
