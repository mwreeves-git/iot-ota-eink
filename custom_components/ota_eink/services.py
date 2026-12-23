"""Home Assistant actions for display content."""

from __future__ import annotations

import re

import voluptuous as vol

from homeassistant.const import ATTR_CONFIG_ENTRY_ID
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.service import async_get_config_entry
from homeassistant.helpers.update_coordinator import UpdateFailed

from .client import DisplayApiError
from .const import DOMAIN
from .coordinator import DisplayCoordinator


def _sensor_entity_ids(value: list[str]) -> list[str]:
    """Validate a list of sensor entity IDs."""
    entity_ids = cv.ensure_list(value)
    if not all(
        isinstance(entity_id, str)
        and entity_id.startswith("sensor.")
        and re.fullmatch(r"sensor\.[a-z0-9_]+", entity_id)
        for entity_id in entity_ids
    ):
        raise vol.Invalid("Only sensor entity IDs can be selected")
    return entity_ids


SET_DISPLAY_CONTENT_SCHEMA = vol.Schema(
    {
        vol.Required(ATTR_CONFIG_ENTRY_ID): cv.string,
        vol.Optional("title"): cv.string,
        vol.Optional("include"): _sensor_entity_ids,
        vol.Optional("exclude"): _sensor_entity_ids,
        vol.Optional("all_temperature_sensors"): cv.boolean,
        vol.Optional("clear_exclusions"): cv.boolean,
        vol.Optional("sleep_minutes_entity"): vol.Match(
            r"^input_number\.[a-z0-9_]+$"
        ),
        vol.Optional("clear_sleep_helper"): cv.boolean,
        vol.Optional("columns"): vol.Any(
            None, vol.All(vol.Coerce(int), vol.Range(min=1, max=4))
        ),
        vol.Optional("automatic_columns"): cv.boolean,
    },
    extra=vol.PREVENT_EXTRA,
)
FIRMWARE_SCHEMA = vol.Schema(
    {vol.Required(ATTR_CONFIG_ENTRY_ID): cv.string}, extra=vol.PREVENT_EXTRA
)


@callback
def async_setup_services(hass: HomeAssistant) -> None:
    """Register display content actions."""

    async def async_set_display_content(call: ServiceCall) -> None:
        """Set the title and selected sensors for one display."""
        patch = {
            key: call.data[key]
            for key in ("title", "include", "exclude", "columns", "sleep_minutes_entity")
            if key in call.data
        }
        for flag, setting in (
            ("all_temperature_sensors", "include"),
            ("clear_exclusions", "exclude"),
        ):
            if call.data.get(flag):
                if setting in patch and patch[setting]:
                    raise HomeAssistantError(
                        f"Set {setting} or {flag}, not both"
                    )
                patch[setting] = []
        if call.data.get("automatic_columns"):
            if patch.get("columns") is not None:
                raise HomeAssistantError(
                    "Set columns or automatic_columns, not both"
                )
            patch["columns"] = None
        if call.data.get("clear_sleep_helper"):
            if patch.get("sleep_minutes_entity"):
                raise HomeAssistantError(
                    "Set a sleep helper or clear it, not both"
                )
            patch["sleep_minutes_entity"] = None
        if not patch:
            raise HomeAssistantError(
                "Set at least one display content setting"
            )

        entry = async_get_config_entry(
            hass, DOMAIN, call.data[ATTR_CONFIG_ENTRY_ID]
        )
        coordinator: DisplayCoordinator = hass.data[DOMAIN][entry.entry_id]
        try:
            await coordinator.client.update_content(patch)
            await coordinator.async_request_refresh()
        except (DisplayApiError, UpdateFailed) as err:
            raise HomeAssistantError(
                f"Could not update display {coordinator.display_id}: {err}"
            ) from err

    async def async_set_firmware_pending(call: ServiceCall, pending: bool) -> None:
        entry = async_get_config_entry(
            hass, DOMAIN, call.data[ATTR_CONFIG_ENTRY_ID]
        )
        coordinator: DisplayCoordinator = hass.data[DOMAIN][entry.entry_id]
        try:
            await coordinator.client.set_firmware_pending(pending)
            await coordinator.async_request_refresh()
        except (DisplayApiError, UpdateFailed) as err:
            raise HomeAssistantError(
                f"Could not update firmware queue for {coordinator.display_id}: {err}"
            ) from err

    async def async_queue_firmware(call: ServiceCall) -> None:
        await async_set_firmware_pending(call, True)

    async def async_cancel_firmware(call: ServiceCall) -> None:
        await async_set_firmware_pending(call, False)

    hass.services.async_register(
        DOMAIN,
        "set_display_content",
        async_set_display_content,
        schema=SET_DISPLAY_CONTENT_SCHEMA,
    )
    hass.services.async_register(
        DOMAIN, "queue_firmware", async_queue_firmware, schema=FIRMWARE_SCHEMA
    )
    hass.services.async_register(
        DOMAIN, "cancel_firmware", async_cancel_firmware, schema=FIRMWARE_SCHEMA
    )
