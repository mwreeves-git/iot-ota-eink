# Large E-Ink Displays

Local Home Assistant add-on and ESPHome firmware for the Seeed TRMNL 7.5" (OG) DIY Kit (800 x 480). Each device has its own ID, secret and dashboard configuration. Use the temperature list or configure positioned widgets and conditional screens.

The add-on renders a separate image for each display; a device wakes, checks its image hash, downloads and refreshes only if it changed, then sleeps. Configure each display's title and temperature sensors from Home Assistant without reflashing. A Home Assistant binary sensor reports whether the latest image is still awaiting acknowledgement from that board.

## Install the add-on

Home Assistant OS or Supervised is required. Install ESPHome Device Builder separately.

1. Copy the `large_eink` folder into your Home Assistant host's local add-on folder as `/addons/large_eink`. Reload the add-on store and install **Large E-Ink Displays** from Local add-ons. Alternatively, publish this repository to GitHub and add its URL under the add-on store's **Repositories** menu.
2. Copy `large_eink/displays.example.json` to `/share/large-eink.json`. Edit it using the Home Assistant file editor or another trusted local method. At minimum, replace the example tokens with **different random secrets of at least 24 characters** and remove or configure the second example device. For example, generate a secret with `openssl rand -hex 32`.
3. Start the add-on. Its API listens on host port 8090; use the Home Assistant host's LAN IP and the configured port in the firmware. Check the add-on logs if it cannot read the configuration or reach Home Assistant. The add-on accesses the Home Assistant Core API through the Supervisor and does not need a separate long-lived Home Assistant token.
   When updating an existing installation, rebuild and restart the add-on so the new content API and read/write `/share` access take effect.

## Set up each display

1. Install the Home Assistant integration by copying `custom_components/large_eink` into `/config/custom_components/large_eink`, then restart Home Assistant. In **Settings > Devices & services**, add **Large E-Ink Displays** once for each board. For each entry, provide the add-on URL, the display ID from `/share/large-eink.json`, and that display's matching token. Use an address that Home Assistant and the boards can reach, such as `http://HOME_ASSISTANT_IP:8090`.
2. In ESPHome Device Builder, copy `firmware/display.yaml` into an ESPHome device configuration and copy `firmware/ota_helpers.h` alongside it. Set `device_name` to the corresponding JSON key (lowercase letters, digits and hyphens; at most 31 characters), and set `server_url` to the reachable add-on address.
3. Add the values from `firmware/secrets.example.yaml` to the ESPHome `secrets.yaml` in the same folder. Set the configured token secret to that device's JSON token. For multiple devices sharing a secrets file, give each token its own key, such as `living_room_token`, and change every display-token `!secret api_encryption_key` reference in that device's YAML. Do not commit credentials.
4. Compile and flash through ESPHome Device Builder using USB. Use a 2.4 GHz Wi-Fi network. The hardware pin mapping and full-refresh model follow [Seeed's ESPHome guide](https://wiki.seeedstudio.com/ogdiy_kit_works_with_esphome/). The BUSY pin must remain inverted.
5. Add another JSON entry, Home Assistant integration entry, and flashed ESPHome device for each additional board.

After installing this update, rebuild and restart the add-on, update the integration and restart Home Assistant, then update each board's firmware to enable battery reporting. Use the existing automatic firmware update process if already configured, or reflash by USB.

On Windows, run `move.bat` to copy `firmware/display.yaml` and `firmware/ota_helpers.h` into `%USERPROFILE%\esphome`. It asks before replacing existing files and leaves the repository files in place.

The firmware uses ESPHome 2026.12.1 or later and the `waveshare_epaper` driver documented by Seeed. ESPHome marks this driver deprecated for removal in 2027.5; migration to `epaper_spi` requires verifying the matching panel and its refresh behavior first.

### Standalone display test

The separate `firmware/hello-world` PlatformIO project uses Seeed's driver and does not require Wi-Fi or the add-on. Uploading it **replaces the ESPHome firmware**; reflash ESPHome to restore normal operation. It uses PlatformIO's XIAO ESP32-S3 board definition for the kit's ESP32-S3 Plus.

With PlatformIO installed and the kit connected over USB, run:

```powershell
Set-Location firmware\hello-world
& "$env:USERPROFILE\.platformio\penv\Scripts\platformio.exe" run -t upload
& "$env:USERPROFILE\.platformio\penv\Scripts\platformio.exe" device monitor -b 115200
```

Press reset after opening the monitor to see the startup messages. The test refreshes once and then waits. If a message stops before initialization or refresh finishes, the driver may be waiting for the panel's BUSY signal. See [Seeed's Arduino guide](https://wiki.seeedstudio.com/ogdiy_kit_works_with_arduino/) for cable and jumper setup.

## Update entities and layout

1. In Home Assistant, open **Developer Tools > States** to find the temperature sensor entities you want on each board.
2. In **Developer Tools > Actions**, run `large_eink.set_display_content`. Select the integration entry for the target display, then set its title and include/exclude sensors. Each action affects only the selected board. Enable **Show all temperature sensors** to clear the include list; exclusions still apply. Enable **Clear exclusions** to remove exclusions. Set a column count from 1 through 4, or select automatic columns.
3. The add-on saves the selection to `/share/large-eink.json`. The change is rendered on the board's next successful check/download; no firmware rebuild or add-on restart is needed.

- Set `include` to entity IDs in the desired order, or use `[]` to include all temperature sensors. Use `exclude` to remove specific IDs, even if they are included.
- Change `title` and set `columns` to 1 through 4, or select automatic sizing. Sensors fill each column from top to bottom.
- Unavailable and unknown readings are shown as such, using their Home Assistant units. Long names are clipped and dense layouts use smaller text.
- A layout supports up to 16 rows and 64 sensors. If the selection does not fit, the add-on returns an error rather than dropping sensors. Increase the column count or split sensors across displays.
- Each integration entry creates a binary sensor named **Content update pending**. It turns on when the rendered image differs from the last image acknowledged by that board. ESPHome acknowledges the image after downloading and updating the display; Home Assistant polls the status every 30 seconds, then turns the sensor off. If the board is asleep, offline, or cannot download the image, the sensor stays on.

### Widget screens

For arbitrary Home Assistant entities and positioned content, edit that board's entry in `/share/large-eink.json` and change `layout` to `widgets`. Keep its existing `token`, `title`, `include`, and `exclude` fields; the temperature-list settings are ignored by this layout. Add `screens`, for example:

```json
{
  "token": "replace-with-a-long-random-secret",
  "title": "Living room",
  "layout": "widgets",
  "include": [],
  "exclude": [],
  "screens": [
    {
      "when": {"entity": "binary_sensor.front_door", "equals": "on"},
      "widgets": [
        {"type": "icon", "icon": "alert", "x": 30, "y": 30, "size": 64},
        {"type": "text", "x": 110, "y": 75, "size": 40, "bold": true, "text": "Front door open"},
        {"type": "entity", "x": 30, "y": 150, "size": 28, "entity": "sensor.outdoor_temperature", "label": "Outside: ", "suffix": " °C"}
      ]
    },
    {
      "when": {"entity": "input_select.display_mode", "equals": "Weather"},
      "widgets": [
        {"type": "text", "x": 30, "y": 55, "size": 36, "text": "Weather"},
        {"type": "text", "x": 30, "y": 110, "text": "Humidity: {{ sensor.humidity }}%"},
        {"type": "entity", "x": 30, "y": 160, "entity": "weather.home", "attribute": "temperature", "label": "Temperature: "}
      ]
    },
    {
      "widgets": [
        {"type": "icon", "icon": "home", "x": 30, "y": 25, "size": 48},
        {"type": "text", "x": 100, "y": 60, "size": 32, "text": "Home"},
        {"type": "entity", "x": 30, "y": 130, "size": 28, "entity": "sensor.living_room_temperature", "label": "Living room: ", "suffix": " °C"},
        {"type": "text", "x": 30, "y": 180, "text": "Motion detected", "when": {"entity": "binary_sensor.motion", "equals": "on"}}
      ]
    }
  ]
}
```

Replace the example IDs with your own. The first matching screen wins; the last screen must be unconditional. For instance, an automation can change the input-select helper to switch screens, while the door alert takes priority. Screens and widgets are evaluated from current HA states whenever an image is requested. The board sees changes on its next wake. Saving the JSON requires no restart. This is a configuration-based renderer, not a visual editor or a Lovelace renderer.

- Conditions use `{"entity":"domain.id","equals":"on"}`, `not_equals`, `above`, or `below`; numeric thresholds must be numbers. Add `"attribute":"name"` to compare an attribute instead of state. Combine conditions with `{"all":[...]}`, `{"any":[...]}`, or `{"not":{...}}`. Missing entities do not match entity conditions; `unknown` and `unavailable` can be matched explicitly with `equals`.
- Coordinates are pixels on the 800×480 screen, with `(0,0)` at the top left. Text `y` is the baseline. A screen supports up to 128 widgets; a display supports up to 32 screens.
- `text` displays literal text; `{{ domain.entity }}` inserts a state and `{{ domain.entity.attribute }}` inserts an attribute. Missing values appear as `unavailable`. `entity` displays one entity or attribute with optional `label` and `suffix`; units are not appended automatically. Text and entity widgets accept `size`, `bold`, `align` (`start`, `middle`, `end`), and `color` (`black`, `white`).
- `icon` accepts `icon` (`alert`, `check`, `cross`, `circle`, `home`, `battery`) or a custom SVG path in `path` using a 24×24 view box. It accepts `size`, `color`, `fill` (`none`, `black`, `white`) and `stroke_width`. Use a filled path for solid SVG icons. `rectangle` accepts `width`, `height`, and `color`; `line` accepts `width`, `height`, `color`, and `stroke_width`. Widgets draw in order, so later widgets can overlay earlier ones. Every widget can have a `when` condition.
- `large_eink.set_display_content` still changes the legacy temperature settings and sleep helper; it does not edit widget definitions. Edit the JSON to change the widgets, or use HA entities and automations to change their values, visibility, and selected screen.

### Battery voltage

The integration creates a **Battery voltage** sensor for each display. On each connected wake, the board enables GPIO6, samples GPIO1, disables the measurement circuit, and reports the measured voltage. The sensor is unknown until the first successful report; its `measured_at` attribute shows when the add-on received it. The last report survives an add-on restart and can be stale while a device is offline. No battery percentage is inferred.

The firmware uses ESPHome's calibrated ADC reading with the board's 2:1 voltage divider. Verify the reading with a multimeter if accuracy matters; the divider multiplier in the firmware may require board-specific calibration. Battery reporting requires the updated add-on, integration, and firmware. Display refresh still proceeds if reporting fails.

### Set each board's sleep interval

1. In Home Assistant, create a **Number** helper for each board under **Settings > Devices & services > Helpers**. Use minutes, a minimum of 1, a maximum of 1440, and an initial value of 10; a step of 1 makes whole-minute changes convenient.
2. Run `large_eink.set_display_content`, select a board's integration entry, and select its helper under **Sleep duration helper**. Repeat for the other boards. Alternatively, set `sleep_minutes_entity` to the helper's entity ID in that board's JSON configuration.
3. Change the helper value whenever needed. The board reads it at its next successful version check and uses it for the ensuing sleep, without a separate request. To remove the helper, run the action with **Clear sleep duration helper** enabled.

Values from 1 to 1440 minutes, including fractional minutes, are accepted. A missing, unavailable, invalid, or out-of-range helper falls back to **10 minutes**, as does a failed version check or Wi-Fi connection. The add-on logs invalid helper values. A board already asleep won't see a changed helper value until it next wakes.

### Automatic firmware updates

1. Put a TLS reverse proxy in front of the add-on and set each board's `server_url` to its **HTTPS** address. The certificate must be trusted by ESPHome and match that hostname. For a private CA, configure `http_request.ca_certificate_path` in the board's ESPHome configuration. Keep certificate verification enabled and configure the proxy to forward requests without redirects. The board uses SNTP for certificate validation; configure its `time.sntp` servers if a local time server is required. Reflash each board by USB after changing its URL or CA.
2. In ESPHome Device Builder, compile the specific board's configuration and download the binary in **OTA format**, not factory format. Create `/share/large-eink-firmware` on the Home Assistant host if needed and copy the binary there as `<display-id>.ota.bin`, for example `/share/large-eink-firmware/living-room.ota.bin`. Select the correct binary for each board: it contains that board's configuration and credentials.
3. In **Developer Tools > Actions**, run `large_eink.queue_firmware` and select the display. The add-on snapshots the file and the integration's **Firmware update pending** binary sensor turns on. Queueing another file for the same board replaces its pending update.
4. On its next successful wake, the board checks the queued version, downloads it via HTTPS and restarts. It verifies the running firmware against the queued version, then acknowledges it; the indicator turns off on the next integration poll. If it cannot update or confirm, the indicator remains on and the board retries on later wakes. Check board and add-on logs for errors.

Use `large_eink.cancel_firmware` to cancel a pending update. Cancellation or replacement cannot stop a download already in progress, but an acknowledgement for an old version cannot clear a newer queued update. Updates are limited to the configured 1,835,008-byte OTA partition size. The indicator shows queued status, not whether the new firmware is healthy after confirmation. Keep USB access available for recovery.

### Preview a layout

With the add-on running, use PowerShell on a Windows computer to fetch the current image without refreshing the physical display. Replace the host address, display ID and token with your own:

```powershell
$base = "http://HOME_ASSISTANT_IP:8090/v1/displays/living-room"
$headers = @{ "X-Display-Token" = "YOUR_DISPLAY_TOKEN" }
$version = Invoke-RestMethod "$base/version" -Headers $headers
$image = Join-Path $env:TEMP "eink-preview.png"
Invoke-WebRequest "$base/images/$version.png" -Headers $headers -OutFile $image
Start-Process $image
```

Save changes to the JSON and rerun these commands to preview them. Use the same trusted network precautions described below.

## Refresh, power and limitations

- The default is **10 minutes asleep**, plus Wi-Fi connection and processing time; it is not an exact polling period. Each board can use a separate Home Assistant helper as described above. If Wi-Fi has not connected after 60 seconds, the device shows an error and goes back to sleep; a 90-second active timeout is a fallback. Longer sleep intervals generally improve battery life. Seeed's published three-month estimate assumes a six-hour refresh interval; measure actual runtime.
- A Wi-Fi connection timeout, failed version request, invalid version response, or failed image download replaces the dashboard with a network error screen. It remains through repeated failures without refreshing each wake; after recovery, the dashboard is downloaded again even if unchanged. A failed acknowledgement is logged but does not replace a successfully refreshed image. Check the per-display **Content update pending** binary sensor and device/add-on logs when freshness matters.
- Unchanged images are not downloaded or refreshed. Changed images use a **full refresh**, which can flash. The kit supports partial refresh, but this implementation intentionally does not enable it: correct previous-frame handling across deep sleep, ghosting limits and panel compatibility need testing on the actual device.
- Image hashes are kept in RTC memory, avoiding a flash write every update. Loss of power clears this memory and causes a full refresh on the next successful wake.
- A sleeping device checks for queued firmware only on its next wake. Layout changes supported by the add-on do not need firmware changes.
- This project does not use openHASP. It targets low-power, periodically refreshed e-paper rather than a continuously connected touchscreen.

## Security

The example connection is **unencrypted HTTP**. Device tokens and displayed sensor data can be observed by other devices on the network. Use only a trusted, isolated LAN; do not expose port 8090 to the internet. Automatic firmware updates require HTTPS with certificate verification; see the setup above. Restrict access to `/share/large-eink.json`, `/share/large-eink-firmware`, and ESPHome secrets: firmware binaries and configuration contain credentials. The add-on's Supervisor token has administrative Home Assistant API access and stays inside the add-on; it is never sent to the displays.

## Development

In `large_eink`, run `npm ci` and `npm test`. The tests use simulated Home Assistant data; they do not replace testing against Home Assistant and the physical panel.
