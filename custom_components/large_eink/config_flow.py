"""Config flow for Large E-Ink Displays."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .client import DisplayApiError, DisplayClient
from .const import CONF_DISPLAY_ID, CONF_SERVER_URL, CONF_TOKEN, DOMAIN

DISPLAY_ID_PATTERN = re.compile(r"^[a-z0-9-]{1,31}$")


class LargeEinkConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Set up one display."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Collect the add-on URL and this display's credentials."""
        errors: dict[str, str] = {}
        if user_input is not None:
            server_url = user_input[CONF_SERVER_URL].rstrip("/")
            display_id = user_input[CONF_DISPLAY_ID]
            token = user_input[CONF_TOKEN]
            try:
                parsed_url = urlsplit(server_url)
                valid_url = (
                    parsed_url.scheme in ("http", "https")
                    and bool(parsed_url.netloc)
                    and parsed_url.username is None
                    and parsed_url.password is None
                    and parsed_url.path in ("", "/")
                    and not parsed_url.query
                    and not parsed_url.fragment
                )
            except ValueError:
                valid_url = False

            if not valid_url:
                errors["base"] = "invalid_server_url"
            elif not DISPLAY_ID_PATTERN.fullmatch(display_id):
                errors["base"] = "invalid_display_id"
            elif len(token) < 24:
                errors["base"] = "invalid_token"
            else:
                client = DisplayClient(
                    server_url,
                    display_id,
                    token,
                    async_get_clientsession(self.hass),
                )
                try:
                    status = await client.get_status()
                except DisplayApiError:
                    errors["base"] = "cannot_connect"
                else:
                    if status.get("display_id") != display_id:
                        errors["base"] = "invalid_response"
                    else:
                        await self.async_set_unique_id(f"{server_url}:{display_id}")
                        self._abort_if_unique_id_configured()
                        return self.async_create_entry(
                            title=display_id,
                            data={
                                CONF_SERVER_URL: server_url,
                                CONF_DISPLAY_ID: display_id,
                                CONF_TOKEN: token,
                            },
                        )

        schema = vol.Schema(
            {
                vol.Required(CONF_SERVER_URL): TextSelector(
                    TextSelectorConfig(type=TextSelectorType.URL)
                ),
                vol.Required(CONF_DISPLAY_ID): TextSelector(),
                vol.Required(CONF_TOKEN): TextSelector(
                    TextSelectorConfig(type=TextSelectorType.PASSWORD)
                ),
            }
        )
        return self.async_show_form(
            step_id="user", data_schema=schema, errors=errors
        )
