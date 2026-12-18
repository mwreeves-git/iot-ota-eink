'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { makeSvg, render, selectTemperatures } = require('../src/dashboard');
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
