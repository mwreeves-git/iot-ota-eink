'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { render } = require('./dashboard');

const CONFIG_PATH = process.env.DISPLAYS_CONFIG || '/share/large-eink.json';
const HA_URL = process.env.HA_URL || 'http://supervisor/core/api/states';
const HA_TOKEN = process.env.SUPERVISOR_TOKEN || process.env.HA_TOKEN;
const PORT = Number(process.env.PORT || 8090);

function validateDisplay(id, display) {
  if (!display || typeof display !== 'object' || Array.isArray(display) ||
      typeof display.token !== 'string' || display.token.length < 24 ||
      typeof display.title !== 'string' || !display.title.trim() ||
      display.layout !== 'temperatures' ||
      (display.columns !== undefined && (!Number.isInteger(display.columns) || display.columns < 1 || display.columns > 4)) ||
      !Array.isArray(display.include) || !Array.isArray(display.exclude) ||
      ![...display.include, ...display.exclude].every(item => typeof item === 'string' && /^sensor\.[a-z0-9_]+$/.test(item))) {
    throw new Error(`Invalid configuration for display ${id}`);
  }
}

function authorized(provided, expected) {
  if (typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createServer({ configPath = CONFIG_PATH, haUrl = HA_URL, haToken = HA_TOKEN, fetchImpl = fetch } = {}) {
  const images = new Map();
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
        return;
      }
      const match = /^\/v1\/displays\/([a-z0-9-]+)\/(version|images\/([a-f0-9]{64})\.png)$/.exec(url.pathname);
      if (req.method !== 'GET' || !match) {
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
      if (!authorized(req.headers['x-display-token'], display.token)) {
        res.writeHead(401).end();
        return;
      }
      if (match[2] !== 'version') {
        const image = images.get(match[1])?.get(match[3]);
        if (!image) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': image.length, 'Cache-Control': 'no-store' }).end(image);
        return;
      }
      if (!haToken) throw new Error('Home Assistant API token is missing');
      const response = await fetchImpl(haUrl, {
        headers: { Authorization: `Bearer ${haToken}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error(`Home Assistant API returned ${response.status}`);
      const image = await render(await response.json(), display);
      const hash = crypto.createHash('sha256').update(image).digest('hex');
      if (!images.has(match[1])) images.set(match[1], new Map());
      const deviceImages = images.get(match[1]);
      deviceImages.set(hash, image);
      while (deviceImages.size > 8) deviceImages.delete(deviceImages.keys().next().value);
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(hash);
    } catch (error) {
      console.error('Display request failed:', error.message);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Display request failed; check add-on logs');
    }
  });
}

if (require.main === module) {
  createServer().listen(PORT, '0.0.0.0', () => console.log(`Display API listening on ${PORT}; configuration: ${CONFIG_PATH}`));
}

module.exports = { authorized, createServer, validateDisplay };
