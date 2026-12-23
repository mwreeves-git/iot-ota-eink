'use strict';

function displayDimensions(config) {
  if (config.model === undefined || config.model === 'seeed-trmnl-75') {
    return { width: 800, height: 480 };
  }
  if (config.model === 'lilygo-t5-213-b74') {
    return { width: 250, height: 122 };
  }
  throw new Error(`Unknown display model: ${config.model}`);
}

module.exports = { displayDimensions };
