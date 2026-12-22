"""Coordinator for display update status."""

from __future__ import annotations

import logging
import re
from datetime import timedelta

from homeassistant.core import HomeAssistant
from homeassistant.helpers.update_coordinator import (
    DataUpdateCoordinator,
    UpdateFailed,
)

from .client import DisplayApiError, DisplayClient
from .const import DOMAIN, UPDATE_INTERVAL_SECONDS


class DisplayCoordinator(DataUpdateCoordinator[dict]):
    """Poll the add-on for the display's pending content state."""

    def __init__(
        self, hass: HomeAssistant, client: DisplayClient, display_id: str
    ) -> None:
        self.client = client
        self.display_id = display_id
        super().__init__(
            hass,
            logger=logging.getLogger(__name__),
            name=f"{DOMAIN}_{display_id}",
            update_interval=timedelta(seconds=UPDATE_INTERVAL_SECONDS),
        )

    async def _async_update_data(self) -> dict:
        """Fetch current content and its board acknowledgement state."""
        try:
            status = await self.client.get_status()
        except DisplayApiError as err:
            raise UpdateFailed(str(err)) from err
        if (
            status.get("display_id") != self.display_id
            or not isinstance(status.get("pending"), bool)
            or not isinstance(status.get("version"), str)
            or not re.fullmatch(r"[a-f0-9]{64}", status["version"])
        ):
            raise UpdateFailed("Add-on returned invalid display status")
        return status
