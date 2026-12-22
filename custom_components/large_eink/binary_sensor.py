"""Pending-content binary sensor."""

from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import DisplayCoordinator


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up the pending-content sensor."""
    coordinator: DisplayCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities(
        [DisplayPendingSensor(coordinator, entry), FirmwarePendingSensor(coordinator, entry)]
    )


class DisplayPendingSensor(CoordinatorEntity[DisplayCoordinator], BinarySensorEntity):
    """Indicate whether the board has not yet received the latest image."""

    _attr_has_entity_name = True
    _attr_name = "Content update pending"
    _attr_icon = "mdi:image-refresh"

    def __init__(
        self, coordinator: DisplayCoordinator, entry: ConfigEntry
    ) -> None:
        super().__init__(coordinator)
        self._attr_unique_id = f"{entry.unique_id}_content_pending"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.unique_id)},
            name=entry.title,
            manufacturer="Large E-Ink Displays",
            model="ESPHome e-paper display",
        )

    @property
    def is_on(self) -> bool:
        """Return whether the latest image is still awaiting acknowledgement."""
        return self.coordinator.data["pending"]

    @property
    def extra_state_attributes(self) -> dict:
        """Expose the current and received image versions."""
        return {
            "display_id": self.coordinator.data["display_id"],
            "version": self.coordinator.data["version"],
            "received_version": self.coordinator.data.get("received_version"),
        }


class FirmwarePendingSensor(CoordinatorEntity[DisplayCoordinator], BinarySensorEntity):
    """Indicate whether firmware is queued for the board."""

    _attr_has_entity_name = True
    _attr_name = "Firmware update pending"
    _attr_icon = "mdi:update"

    def __init__(
        self, coordinator: DisplayCoordinator, entry: ConfigEntry
    ) -> None:
        super().__init__(coordinator)
        self._attr_unique_id = f"{entry.unique_id}_firmware_pending"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.unique_id)},
            name=entry.title,
            manufacturer="Large E-Ink Displays",
            model="ESPHome e-paper display",
        )

    @property
    def available(self) -> bool:
        """Do not report an unqueued update when the add-on is out of date."""
        return super().available and isinstance(
            self.coordinator.data.get("firmware_pending"), bool
        )

    @property
    def is_on(self) -> bool | None:
        """Return whether firmware is awaiting board confirmation."""
        return self.coordinator.data.get("firmware_pending")

    @property
    def extra_state_attributes(self) -> dict:
        """Expose the queued firmware version."""
        return {"version": self.coordinator.data.get("firmware_version")}
