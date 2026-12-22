"""Battery voltage reported by a display."""

from __future__ import annotations

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfElectricPotential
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
    """Set up the battery voltage sensor."""
    coordinator: DisplayCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([BatteryVoltageSensor(coordinator, entry)])


class BatteryVoltageSensor(CoordinatorEntity[DisplayCoordinator], SensorEntity):
    """Expose the latest board-measured battery voltage."""

    _attr_has_entity_name = True
    _attr_name = "Battery voltage"
    _attr_device_class = SensorDeviceClass.VOLTAGE
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_native_unit_of_measurement = UnitOfElectricPotential.VOLT

    def __init__(self, coordinator: DisplayCoordinator, entry: ConfigEntry) -> None:
        super().__init__(coordinator)
        self._attr_unique_id = f"{entry.unique_id}_battery_voltage"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.unique_id)},
            name=entry.title,
            manufacturer="Large E-Ink Displays",
            model="ESPHome e-paper display",
        )

    @property
    def native_value(self) -> float | None:
        """Return the most recently reported voltage, if any."""
        battery = self.coordinator.data.get("battery")
        if not isinstance(battery, dict):
            return None
        voltage = battery.get("voltage")
        if isinstance(voltage, bool) or not isinstance(voltage, (int, float)):
            return None
        return float(voltage)

    @property
    def extra_state_attributes(self) -> dict:
        """Expose when the add-on received the measurement."""
        battery = self.coordinator.data.get("battery")
        return {"measured_at": battery.get("measured_at") if isinstance(battery, dict) else None}
