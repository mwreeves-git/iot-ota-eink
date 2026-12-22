'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { makeSvg, render, selectTemperatures } = require('../src/dashboard');
const { makeWidgetsSvg, validateWidgets } = require('../src/widgets');
const config = { title: 'Rooms & more', include: [], exclude: [] };
const sensor = (id, value, name = id) => ({
  entity_id: id, state: value,
  attributes: { device_class: 'temperature', friendly_name: name, unit_of_measurement: '°C' }
});

test('selects and sorts temperature sensors, including unavailable values', () => {
  const states = [sensor('sensor.z', 'unavailable'), sensor('sensor.a', '21'),
    { entity_id: 'sensor.humidity', attributes: { device_class: 'humidity' } }];
  assert.deepEqual(selectTemperatures(states, config).map(s => s.entity_id), ['sensor.a', 'sensor.z']);
  assert.deepEqual(selectTemperatures(states, { ...config, include: ['sensor.z'], exclude: [] }).map(s => s.entity_id), ['sensor.z']);
  assert.deepEqual(selectTemperatures(states, { ...config, include: ['sensor.z', 'sensor.a'] }).map(s => s.entity_id), ['sensor.z', 'sensor.a']);
  assert.deepEqual(selectTemperatures(states, { ...config, include: ['sensor.z'], exclude: ['sensor.z'] }), []);
  assert.match(makeSvg(states, config), /unavailable/);
});

test('escapes labels, renders an 800x480 image, and is stable for unchanged values', async () => {
  const states = [sensor('sensor.room', '21.5', '<Room & kitchen>')];
  assert.match(makeSvg(states, config), /&lt;Room &amp; kitchen&gt;/);
  const image = await render(states, config);
  assert.deepEqual(await sharp(image).metadata().then(({ width, height }) => [width, height]), [800, 480]);
  assert.deepEqual(image, await render(states, config));
  assert.notDeepEqual(image, await render([sensor('sensor.room', '22', '<Room & kitchen>')], config));
  assert.deepEqual(image, await render([...states, { entity_id: 'sensor.humidity', state: '45', attributes: { device_class: 'humidity' } }], config));
});

test('fails explicitly instead of dropping sensors when the layout is full', () => {
  assert.throws(() => makeSvg(Array.from({ length: 65 }, (_, i) => sensor(`sensor.t${i}`, '20')), config), /maximum is 64/);
  assert.throws(() => makeSvg(Array.from({ length: 17 }, (_, i) => sensor(`sensor.t${i}`, '20')), { ...config, columns: 1 }), /maximum is 16/);
});

test('renders conditional screens and widgets from arbitrary entity states and attributes', async () => {
  const display = { layout: 'widgets', screens: [
    { when: { entity: 'binary_sensor.door', equals: 'on' }, widgets: [
      { type: 'icon', icon: 'alert', x: 10, y: 10, size: 48 },
      { type: 'text', x: 70, y: 40, text: 'Door open: {{ sensor.room.friendly_name }}' },
      { type: 'entity', x: 10, y: 100, entity: 'sensor.humidity', suffix: '%' }
    ] },
    { widgets: [
      { type: 'text', x: 10, y: 30, text: 'All clear' },
      { type: 'text', x: 10, y: 70, text: 'Cold', when: { entity: 'sensor.room', below: 10 } },
      { type: 'line', x: 0, y: 80, width: 300, height: 0 }
    ] }
  ] };
  const states = [
    { entity_id: 'binary_sensor.door', state: 'on' },
    { entity_id: 'sensor.room', state: '8', attributes: { friendly_name: '<Room>' } },
    { entity_id: 'sensor.humidity', state: '45' }
  ];
  assert.match(makeWidgetsSvg(states, display), /Door open: &lt;Room&gt;/);
  assert.match(makeWidgetsSvg(states, display), /45%/);
  const first = await render(states, display);
  states[0].state = 'off';
  const secondSvg = makeWidgetsSvg(states, display);
  assert.match(secondSvg, /All clear/);
  assert.match(secondSvg, /Cold/);
  assert.doesNotMatch(secondSvg, /Door open/);
  assert.notDeepEqual(await render(states, display), first);
  states[1].state = 'unknown';
  assert.doesNotMatch(makeWidgetsSvg(states, display), /Cold/);
});

test('rejects invalid widget layouts and can match unavailable entities explicitly', () => {
  const config = { screens: [
    { when: { entity: 'sensor.room', equals: 'unavailable' }, widgets: [{ type: 'text', x: 0, y: 20, text: 'Offline' }] },
    { widgets: [] }
  ] };
  assert.match(makeWidgetsSvg([{ entity_id: 'sensor.room', state: 'unavailable' }], config), /Offline/);
  assert.doesNotMatch(makeWidgetsSvg([], config), /Offline/);
  assert.throws(() => validateWidgets({ screens: [config.screens[0]] }), /fallback/);
  assert.throws(() => validateWidgets({ screens: [{ widgets: [{ type: 'icon', x: 0, y: 0, path: '<script>' }] }] }), /icon/i);
  assert.throws(() => validateWidgets({ screens: [{ widgets: [{ type: 'text', x: 0, y: 0, text: 'x', when: { entity: 'x', above: 3 } }] }] }), /condition/);
});

test('combines state, attribute, and numeric conditions', () => {
  const config = { screens: [{ widgets: [
    { type: 'text', x: 10, y: 20, text: 'Alert', when: { all: [
      { entity: 'weather.home', attribute: 'temperature', above: 30 },
      { any: [{ entity: 'binary_sensor.door', equals: 'on' }, { not: { entity: 'input_boolean.silenced', equals: 'on' } }] }
    ] } }
  ] }] };
  const states = [
    { entity_id: 'weather.home', state: 'sunny', attributes: { temperature: 31 } },
    { entity_id: 'binary_sensor.door', state: 'off' },
    { entity_id: 'input_boolean.silenced', state: 'off' }
  ];
  assert.match(makeWidgetsSvg(states, config), /Alert/);
  states[2].state = 'on';
  assert.doesNotMatch(makeWidgetsSvg(states, config), /Alert/);
  states[1].state = 'on';
  assert.match(makeWidgetsSvg(states, config), /Alert/);
  states[0].attributes.temperature = 'unknown';
  assert.doesNotMatch(makeWidgetsSvg(states, config), /Alert/);
});
