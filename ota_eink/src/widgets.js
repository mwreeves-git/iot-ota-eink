'use strict';

const { displayDimensions } = require('./display-models');

const ENTITY = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const TYPES = new Set(['text', 'entity', 'icon', 'rectangle', 'line']);
const ICONS = {
  alert: 'M12 2 L23 22 H1 Z M12 8 V14 M12 18 V19',
  check: 'M3 12 L9 18 L21 5',
  cross: 'M4 4 L20 20 M20 4 L4 20',
  circle: 'M12 2 A10 10 0 1 1 11.99 2',
  home: 'M2 11 L12 2 L22 11 M5 10 V22 H19 V10 M10 22 V15 H14 V22',
  battery: 'M2 6 H20 V18 H2 Z M20 10 H23 V14 H20 M5 9 H16 V15 H5 Z'
};

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  })[char]);
}

function validateCondition(condition, depth = 0) {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition) || depth > 8) {
    throw new Error('Invalid screen or widget condition');
  }
  const keys = Object.keys(condition);
  if (keys.length === 1 && (keys[0] === 'all' || keys[0] === 'any')) {
    if (!Array.isArray(condition[keys[0]]) || !condition[keys[0]].length) throw new Error('Condition group must not be empty');
    condition[keys[0]].forEach(item => validateCondition(item, depth + 1));
    return;
  }
  if (keys.length === 1 && keys[0] === 'not') {
    validateCondition(condition.not, depth + 1);
    return;
  }
  const operators = ['equals', 'not_equals', 'above', 'below'];
  const selected = operators.filter(key => Object.hasOwn(condition, key));
  if (!ENTITY.test(condition.entity || '') || selected.length !== 1 ||
      keys.some(key => !['entity', 'attribute', ...operators].includes(key)) ||
      (condition.attribute !== undefined && !/^[a-zA-Z0-9_]+$/.test(condition.attribute)) ||
      !['string', 'number', 'boolean'].includes(typeof condition[selected[0]]) ||
      (['above', 'below'].includes(selected[0]) &&
        (typeof condition[selected[0]] !== 'number' || !Number.isFinite(condition[selected[0]])))) {
    throw new Error('Invalid entity condition');
  }
}

function validateWidgets(config) {
  const { width, height } = displayDimensions(config);
  if (!Array.isArray(config.screens) || !config.screens.length || config.screens.length > 32) {
    throw new Error('Widget layout requires 1 to 32 screens');
  }
  if (!config.screens[config.screens.length - 1] || config.screens[config.screens.length - 1].when !== undefined) {
    throw new Error('The last screen must be an unconditional fallback');
  }
  for (const screen of config.screens) {
    if (!screen || typeof screen !== 'object' || !Array.isArray(screen.widgets) || screen.widgets.length > 128) {
      throw new Error('Each screen must have at most 128 widgets');
    }
    if (screen.when !== undefined) validateCondition(screen.when);
    for (const widget of screen.widgets) {
      if (!widget || typeof widget !== 'object' || !TYPES.has(widget.type) ||
          !Number.isFinite(widget.x) || !Number.isFinite(widget.y) ||
          widget.x < 0 || widget.x > width || widget.y < 0 || widget.y > height) {
        throw new Error('Invalid widget type or position');
      }
      if (widget.when !== undefined) validateCondition(widget.when);
      for (const key of ['size', 'width', 'height', 'stroke_width']) {
        const minimum = widget.type === 'line' && ['width', 'height'].includes(key) ? 0 : Number.MIN_VALUE;
        if (widget[key] !== undefined && (!Number.isFinite(widget[key]) || widget[key] < minimum || widget[key] > 800)) {
          throw new Error(`Invalid widget ${key}`);
        }
      }
      if (widget.align !== undefined && !['start', 'middle', 'end'].includes(widget.align)) throw new Error('Invalid widget alignment');
      if (widget.color !== undefined && !['black', 'white'].includes(widget.color)) throw new Error('Invalid widget color');
      if (widget.fill !== undefined && !['black', 'white', 'none'].includes(widget.fill)) throw new Error('Invalid icon fill');
      if (widget.bold !== undefined && typeof widget.bold !== 'boolean') throw new Error('Invalid widget bold value');
      if (widget.type === 'text' && typeof widget.text !== 'string') throw new Error('Text widget requires text');
      if (widget.type === 'entity' && !ENTITY.test(widget.entity || '')) throw new Error('Entity widget requires an entity ID');
      if (widget.attribute !== undefined && !/^[a-zA-Z0-9_]+$/.test(widget.attribute)) throw new Error('Invalid entity attribute');
      for (const key of ['label', 'suffix']) {
        if (widget[key] !== undefined && typeof widget[key] !== 'string') throw new Error(`Invalid widget ${key}`);
      }
      if (widget.type === 'icon' && !(typeof widget.path === 'string' && /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/.test(widget.path)) &&
          !Object.hasOwn(ICONS, widget.icon)) throw new Error('Icon widget requires a supported icon or SVG path');
      if (['rectangle', 'line'].includes(widget.type) &&
          (!Number.isFinite(widget.width) || !Number.isFinite(widget.height))) {
        throw new Error(`${widget.type} widget requires width and height`);
      }
    }
  }
}

function entityValue(states, id, attribute) {
  const entity = states.get(id);
  const value = attribute ? entity?.attributes?.[attribute] : entity?.state;
  return value === undefined || value === null ? 'unavailable' : String(value);
}

function matches(condition, states) {
  if (!condition) return true;
  if (condition.all) return condition.all.every(item => matches(item, states));
  if (condition.any) return condition.any.some(item => matches(item, states));
  if (condition.not) return !matches(condition.not, states);
  if (!states.has(condition.entity)) return false;
  const value = entityValue(states, condition.entity, condition.attribute);
  if (Object.hasOwn(condition, 'equals')) return value === String(condition.equals);
  if (Object.hasOwn(condition, 'not_equals')) return value !== String(condition.not_equals);
  if (!value.trim() || !Number.isFinite(Number(value))) return false;
  if (Object.hasOwn(condition, 'above')) return Number(value) > condition.above;
  return Number(value) < condition.below;
}

function makeWidgetsSvg(stateList, config) {
  if (!Array.isArray(stateList)) throw new Error('Home Assistant states response is not an array');
  validateWidgets(config);
  const { width, height } = displayDimensions(config);
  const states = new Map(stateList.map(state => [state.entity_id, state]));
  const screen = config.screens.find(item => matches(item.when, states));
  const widgets = screen.widgets.filter(widget => matches(widget.when, states)).map(widget => {
    const color = widget.color || 'black';
    const size = widget.size || 24;
    if (widget.type === 'text' || widget.type === 'entity') {
      const value = widget.type === 'text' ? widget.text.replace(
        /\{\{\s*([a-z0-9_]+\.[a-z0-9_]+)(?:\.([a-zA-Z0-9_]+))?\s*\}\}/g,
        (_, entity, attribute) => entityValue(states, entity, attribute)
      ) : `${widget.label || ''}${entityValue(states, widget.entity, widget.attribute)}${widget.suffix || ''}`;
      return `<text x="${widget.x}" y="${widget.y}" fill="${color}" font-size="${size}" text-anchor="${widget.align || 'start'}"${widget.bold ? ' font-weight="bold"' : ''}>${escapeXml(value)}</text>`;
    }
    if (widget.type === 'icon') {
      return `<path d="${escapeXml(widget.path || ICONS[widget.icon])}" transform="translate(${widget.x} ${widget.y}) scale(${size / 24})" fill="${widget.fill || 'none'}" stroke="${color}" stroke-width="${widget.stroke_width || 2}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    if (widget.type === 'rectangle') {
      return `<rect x="${widget.x}" y="${widget.y}" width="${widget.width}" height="${widget.height}" fill="${color}"/>`;
    }
    return `<line x1="${widget.x}" y1="${widget.y}" x2="${widget.x + widget.width}" y2="${widget.y + widget.height}" stroke="${color}" stroke-width="${widget.stroke_width || 2}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="white"/><g font-family="DejaVu Sans, sans-serif">${widgets}</g></svg>`;
}

module.exports = { makeWidgetsSvg, validateWidgets };
