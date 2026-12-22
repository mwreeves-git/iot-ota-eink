"""Constants for the Large E-Ink integration."""

from homeassistant.const import Platform

DOMAIN = "large_eink"
PLATFORMS = [Platform.BINARY_SENSOR, Platform.SENSOR]
CONF_SERVER_URL = "server_url"
CONF_DISPLAY_ID = "display_id"
CONF_TOKEN = "token"
UPDATE_INTERVAL_SECONDS = 30
