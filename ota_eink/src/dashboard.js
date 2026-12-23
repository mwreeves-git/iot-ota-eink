'use strict';

const sharp = require('sharp');
const { makeWidgetsSvg } = require('./widgets');
const { displayDimensions } = require('./display-models');

const WIDTH = 800;
const HEIGHT = 480;
const MAX_SENSORS = 64;

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  })[char]);
}

function selectTemperatures(states, config) {
  if (!Array.isArray(states)) throw new Error('Home Assistant states response is not an array');
  const include = new Set(config.include);
  const exclude = new Set(config.exclude);
  const selected = states.filter(state =>
    typeof state.entity_id === 'string' &&
    state.entity_id.startsWith('sensor.') &&
    state.attributes?.device_class === 'temperature' &&
    (!include.size || include.has(state.entity_id)) &&
    !exclude.has(state.entity_id)
  );
  return selected.sort((a, b) => include.size
    ? config.include.indexOf(a.entity_id) - config.include.indexOf(b.entity_id)
    : a.entity_id.localeCompare(b.entity_id, 'en'));
}

function makeSvg(states, config) {
  const sensors = selectTemperatures(states, config);
  const { width, height } = displayDimensions(config);
  if (sensors.length > MAX_SENSORS) {
    throw new Error(`Display has ${sensors.length} temperature sensors; maximum is ${MAX_SENSORS}. Use include/exclude to split them across displays.`);
  }
  if (width === 250 && height === 122) return makeSmallSvg(sensors, config);
  const columns = config.columns ?? (sensors.length > 36 ? 4 : sensors.length > 12 ? 3 : 2);
  const rows = Math.max(1, Math.ceil(sensors.length / columns));
  if (rows > 16) {
    throw new Error(`Display requires ${rows} rows; maximum is 16. Increase columns or split sensors across displays.`);
  }
  const rowHeight = Math.min(56, Math.floor(400 / rows));
  const colWidth = 752 / columns;
  const nameSize = Math.min(20, Math.max(10, Math.floor(rowHeight * 0.39)));
  const valueSize = Math.min(25, Math.max(11, Math.floor(rowHeight * 0.48)));
  const content = sensors.map((sensor, index) => {
    const column = Math.floor(index / rows);
    const row = index % rows;
    const x = 24 + column * colWidth;
    const y = 75 + row * rowHeight;
    const name = sensor.attributes.friendly_name || sensor.entity_id;
    const raw = String(sensor.state ?? 'unknown');
    const value = raw === 'unavailable' || raw === 'unknown'
      ? raw
      : `${raw}${sensor.attributes.unit_of_measurement ? ` ${sensor.attributes.unit_of_measurement}` : ''}`;
    return `<g><clipPath id="name-${index}"><rect x="${x}" y="${y}" width="${colWidth * 0.55}" height="${rowHeight}"/></clipPath><text x="${x}" y="${y + nameSize}" font-size="${nameSize}" clip-path="url(#name-${index})">${escapeXml(name)}</text><text x="${x + colWidth - 10}" y="${y + nameSize}" font-size="${valueSize}" text-anchor="end">${escapeXml(value)}</text><line x1="${x}" y1="${y + rowHeight - 4}" x2="${x + colWidth - 12}" y2="${y + rowHeight - 4}" stroke="#bbb"/></g>`;
  }).join('');
  const empty = sensors.length ? '' : '<text x="24" y="115" font-size="20">No temperature sensors found</text>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect width="100%" height="100%" fill="white"/><g fill="black" font-family="DejaVu Sans, sans-serif"><text x="24" y="42" font-size="30" font-weight="bold">${escapeXml(config.title)}</text><line x1="24" y1="55" x2="776" y2="55" stroke="black" stroke-width="2"/>${content}${empty}</g></svg>`;
}

function makeSmallSvg(sensors, config) {
  const columns = config.columns ?? (sensors.length > 6 ? 2 : 1);
  const rows = Math.max(1, Math.ceil(sensors.length / columns));
  if (columns > 2 || rows > 6) {
    throw new Error('The LilyGO display supports at most 2 columns and 6 rows. Split sensors across displays.');
  }
  const colWidth = 242 / columns;
  const content = sensors.map((sensor, index) => {
    const x = 4 + Math.floor(index / rows) * colWidth;
    const y = 31 + (index % rows) * 15;
    const name = sensor.attributes.friendly_name || sensor.entity_id;
    const raw = String(sensor.state ?? 'unknown');
    const value = raw === 'unavailable' || raw === 'unknown'
      ? raw
      : `${raw}${sensor.attributes.unit_of_measurement ? ` ${sensor.attributes.unit_of_measurement}` : ''}`;
    return `<g><clipPath id="name-${index}"><rect x="${x}" y="${y - 11}" width="${colWidth * 0.53}" height="15"/></clipPath><clipPath id="value-${index}"><rect x="${x + colWidth * 0.54}" y="${y - 11}" width="${colWidth * 0.46 - 3}" height="15"/></clipPath><text x="${x}" y="${y}" clip-path="url(#name-${index})">${escapeXml(name)}</text><text x="${x + colWidth - 4}" y="${y}" text-anchor="end" clip-path="url(#value-${index})">${escapeXml(value)}</text></g>`;
  }).join('');
  const empty = sensors.length ? '' : '<text x="4" y="33">No temperature sensors found</text>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="122"><rect width="100%" height="100%" fill="white"/><g fill="black" font-family="DejaVu Sans, sans-serif" font-size="${columns === 2 ? 9 : 10}"><clipPath id="title"><rect x="4" y="0" width="242" height="19"/></clipPath><text x="4" y="15" font-size="14" font-weight="bold" clip-path="url(#title)">${escapeXml(config.title)}</text><line x1="4" y1="19" x2="246" y2="19" stroke="black"/>${content}${empty}</g></svg>`;
}

async function render(states, config) {
  const svg = config.layout === 'widgets' ? makeWidgetsSvg(states, config) : makeSvg(states, config);
  return sharp(Buffer.from(svg)).greyscale().threshold(160).png().toBuffer();
}

module.exports = { makeSvg, render, selectTemperatures };
