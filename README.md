# OTA E-Ink Displays

Local Home Assistant app and ESPHome firmware for the Seeed TRMNL 7.5" (OG) DIY Kit (800 x 480) and LilyGO T5 2.13 V2.4 with GDEY0213B74 panel (250 x 122 landscape). Each device has its own ID, secret and dashboard configuration. Use the temperature list or configure positioned widgets and conditional screens.

The app renders a separate image for each display; a device wakes, checks its image hash, downloads and refreshes only if it changed, then sleeps. Configure each display's title and temperature sensors from Home Assistant without reflashing. A Home Assistant binary sensor reports whether the latest image is still awaiting acknowledgement from that board.

## Quick setup overview

Follow these steps in order. The workstation is where you keep this repository; HAOS is the Home Assistant host; ESPHome Device Builder compiles and flashes the board.

1. **Workstation — upload the app and integration files.** Copy `ota_eink` to HAOS `/local_apps/ota_eink`, and `custom_components/ota_eink` to `/config/custom_components/ota_eink`.
2. **HAOS — configure and start the app.** Create `/share/ota_eink.json` with one entry per board, then install or rebuild and start the app.
3. **Home Assistant — add each display.** Add the **OTA E-Ink Displays** integration once per board, using the HAOS app URL, that board's JSON key, and its matching token.
4. **ESPHome — prepare, compile, and flash each board.** Put the correct device YAML, shared `display.yaml` package (LilyGO only), `ota_helpers.h`, and `secrets.yaml` in the ESPHome configuration folder. Compile and flash over USB.
5. **Home Assistant — operate the displays.** Use the integration action to select sensors and optionally set a sleep helper. Battery voltage appears automatically after the updated firmware reports it.

## Detailed setup

### 1. Workstation — upload files to HAOS

Use your preferred SFTP client or another trusted file-transfer method from the workstation. If using VS Code SFTP, configure **separate contexts** for the source folders `ota_eink` and `custom_components/ota_eink`, mapped to `/local_apps/ota_eink` and `/config/custom_components/ota_eink` on HAOS. Run **SFTP: Upload Project** once for each context; uploading one does not upload the other. Set `uploadOnSave` to `false` if you want manual uploads.

Before uploading the app folder, check its contents. Do not upload local-only files such as `ota_eink/displays.json` or `node_modules`. The live display configuration is a separate file at `/share/ota_eink.json`.

Home Assistant OS or Supervised is required for the local app. Install ESPHome Device Builder separately.

### 2. HAOS — configure and start the app

1. Using the HAOS File editor or SFTP, copy `ota_eink/displays.example.json` from the workstation to `/share/ota_eink.json`.
2. Edit `/share/ota_eink.json` on HAOS. Keep one `displays` entry per board. The entry key is the display ID; use lowercase letters, digits, and hyphens, up to 31 characters. Give each board a **different random token of at least 24 characters** and keep it private. For example, on the workstation terminal, `openssl rand -hex 32` generates a token.
3. For a LilyGO T5 V2.4 with GDEY0213B74, set `"model": "lilygo-t5-213-b74"` in its entry. For Seeed, omit `model`. Configure or remove the sample entries so the file contains only the displays you intend to use.
4. In the HAOS app store, reload Local apps if needed, install **OTA E-Ink Displays**, then start it. When updating an existing app, use **Rebuild** and restart it so updated code and `/share` access take effect. Check the app logs if it does not start.

The app listens on port `8090`. Its URL uses the **HAOS host's LAN IP**, not the board's IP; for example, `http://192.168.1.20:8090`. Use an address reachable from both Home Assistant and the boards. The app uses the Supervisor to call Home Assistant and does not need a separate long-lived Home Assistant token.

### 3. Home Assistant — install the integration and add displays

1. Confirm `custom_components/ota_eink` is in `/config/custom_components/ota_eink` on HAOS. Restart Home Assistant from **Settings > System > Restart** after installing or updating the integration.
2. In Home Assistant, open **Settings > Devices & services > Add integration**, search for **OTA E-Ink Displays**, and fill in:
   - **OTA E-Ink add-on URL:** `http://HAOS_LAN_IP:8090` (replace `HAOS_LAN_IP` with the app host address, not the board address).
   - **Display ID:** the exact key for that board in `/share/ota_eink.json`.
   - **Token:** the `token` value from that same JSON entry. Do not include JSON quotation marks or extra spaces.
3. Repeat the integration setup for each board. The ID and token must come from the *same* JSON entry.

To check app reachability from a workstation terminal, request `http://HAOS_LAN_IP:8090/health` (replace `HAOS_LAN_IP` with the app host address); a working app responds `ok`. If integration setup reports an authentication error, check the app logs and verify the ID and token against the current `/share/ota_eink.json`.

### 4. ESPHome — prepare, compile, and flash firmware

#### Put the configuration files in the ESPHome folder

Use the configuration folder that ESPHome Device Builder actually uses. On Windows, if that is `%USERPROFILE%\esphome`, run `move.bat` from the repository in a terminal to copy the shared `firmware/display.yaml` and `firmware/ota_helpers.h`; it asks before replacing either file. Otherwise, copy those files into the ESPHome configuration folder manually. Keep `ota_helpers.h` beside the YAML that includes it.

- **Seeed TRMNL 7.5" (OG):** Copy `firmware/display.yaml` as a device YAML (for example, `large-screen-green.yaml`) and keep `firmware/ota_helpers.h` beside it. For multiple boards, make a separate copy for each board and set that file's substitutions as described below.
- **LilyGO T5 V2.4 / GDEY0213B74:** Copy `firmware/lilygo-t5-213-b74.yaml`, `firmware/display.yaml`, and `firmware/ota_helpers.h` into the ESPHome configuration folder. Use `lilygo-t5-213-b74.yaml` as the device configuration; it includes `display.yaml` as a shared package. Do not flash `display.yaml` for this LilyGO board.

#### Set the device ID, server URL, and secrets

For each device YAML, set `device_name` to the matching display ID from `/share/ota_eink.json`, and set `server_url` to the HAOS app URL, such as `http://192.168.1.20:8090`. The ID must match exactly: the firmware uses it to form the API paths.

In the ESPHome configuration folder's `secrets.yaml`, add the Wi-Fi values from `firmware/secrets.example.yaml` and a token secret for each board. Set `display_token` to `!secret <your_token_key>` in that board's YAML; the secret value must be the token from the matching JSON entry. If boards share `secrets.yaml`, use a different secret key for each token. LilyGO's device YAML overrides the shared package's token substitution. **Do not commit `secrets.yaml` or tokens.**

For LilyGO, retain `"model": "lilygo-t5-213-b74"` in the corresponding app JSON entry. This LilyGO configuration is for V2.4 with the GDEY0213B74 panel.

#### Compile and flash

In ESPHome Device Builder, validate and compile the **device YAML** (not the shared package by itself for LilyGO). Connect the board by USB and use **Install** to flash it. Use a 2.4 GHz Wi-Fi network.

ESPHome 2026.12.1 or later is required.

### 5. Home Assistant — choose content and check status

In **Developer Tools > Actions**, run `ota_eink.set_display_content`, select the integration entry for the board, and choose its title and temperature sensors. Each action affects only the selected display. See [Update entities and layout](#update-entities-and-layout) for helper and layout details.

The integration creates **Battery voltage** and **Content update pending** entities for each display. Battery reporting needs the updated app, integration, and firmware; it begins after the board's next successful wake. No battery helper is required. Use the device and app logs to diagnose failed requests.

### Updating an existing installation

**Workstation:** upload the changed app and integration folders as described in step 1. **HAOS:** rebuild and restart the app. **Home Assistant:** update the integration files and restart Home Assistant. **ESPHome:** compile and flash each board with its updated device YAML, by USB or by the configured automatic firmware update process.

## Update entities and layout

1. In Home Assistant, open **Developer Tools > States** to find the temperature sensor entities you want on each board.
2. In **Developer Tools > Actions**, run `ota_eink.set_display_content`. Select the integration entry for the target display, then set its title and include/exclude sensors. Each action affects only the selected board. Enable **Show all temperature sensors** to clear the include list; exclusions still apply. Enable **Clear exclusions** to remove exclusions. Set a column count from 1 through 4, or select automatic columns.
3. The app saves the selection to `/share/ota_eink.json`. The change is rendered on the board's next successful check/download; no firmware rebuild or app restart is needed.

- Set `include` to entity IDs in the desired order, or use `[]` to include all temperature sensors. Use `exclude` to remove specific IDs, even if they are included.
- Change `title` and set `columns` to 1 through 4, or select automatic sizing. Sensors fill each column from top to bottom.
- Unavailable and unknown readings are shown as such, using their Home Assistant units. Long names are clipped and dense layouts use smaller text.
- A layout supports up to 16 rows and 64 sensors. If the selection does not fit, the app returns an error rather than dropping sensors. Increase the column count or split sensors across displays.
- The LilyGO temperature layout supports up to 6 rows and 2 columns (12 sensors), automatically selecting one or two columns. Set `include` or `exclude` to fit; configured column counts above 2 fail for this model.
- Each integration entry creates a binary sensor named **Content update pending**. It turns on when the rendered image differs from the last image acknowledged by that board. ESPHome acknowledges the image after downloading and updating the display; Home Assistant polls the status every 30 seconds, then turns the sensor off. If the board is asleep, offline, or cannot download the image, the sensor stays on. The app keeps acknowledgements in memory, so a restart makes the sensor pending until the board acknowledges again.

### Widget screens

For arbitrary Home Assistant entities and positioned content, use the HAOS File editor or SFTP to edit that board's entry in `/share/ota_eink.json` and change `layout` to `widgets`. Keep its existing `token`, `title`, `include`, and `exclude` fields; the temperature-list settings are ignored by this layout. Add `screens`, for example:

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
- Coordinates are pixels on the 800×480 Seeed or 250×122 landscape LilyGO screen, with `(0,0)` at the top left. Text `y` is the baseline. Widget sizes and coordinates must be chosen for the target screen; the example above is sized for Seeed. A screen supports up to 128 widgets; a display supports up to 32 screens.
- `text` displays literal text; `{{ domain.entity }}` inserts a state and `{{ domain.entity.attribute }}` inserts an attribute. Missing values appear as `unavailable`. `entity` displays one entity or attribute with optional `label` and `suffix`; units are not appended automatically. Text and entity widgets accept `size`, `bold`, `align` (`start`, `middle`, `end`), and `color` (`black`, `white`).
- `icon` accepts `icon` (`alert`, `check`, `cross`, `circle`, `home`, `battery`) or a custom SVG path in `path` using a 24×24 view box. It accepts `size`, `color`, `fill` (`none`, `black`, `white`) and `stroke_width`. Use a filled path for solid SVG icons. `rectangle` accepts `width`, `height`, and `color`; `line` accepts `width`, `height`, `color`, and `stroke_width`. Widgets draw in order, so later widgets can overlay earlier ones. Every widget can have a `when` condition.
- `ota_eink.set_display_content` still changes the legacy temperature settings and sleep helper; it does not edit widget definitions. Edit the JSON to change the widgets, or use HA entities and automations to change their values, visibility, and selected screen.

### Battery voltage

The integration creates a **Battery voltage** sensor for each display. The sensor is unknown until the first successful report; its `measured_at` attribute shows when the app received it. The last report can be stale while a device is offline. It reports voltage, not a battery percentage.

No manually named battery helper is required. Home Assistant assigns the sensor an entity ID, typically `sensor.large_screen_green_battery_voltage` for display ID `large-screen-green`; check the device's entities for the actual ID, which can differ or be renamed. Battery reports use the display ID and matching token, not the sensor entity ID.

Battery reporting requires the updated app, integration, and firmware. Display refresh still proceeds if reporting fails.

### Set each board's sleep interval

1. **Home Assistant UI:** Create a **Number** helper for each board under **Settings > Devices & services > Helpers**. Use minutes, a minimum of 1, a maximum of 1440, and an initial value of 10; a step of 1 makes whole-minute changes convenient.
2. **Home Assistant UI:** Run `ota_eink.set_display_content`, select a board's integration entry, and select its helper under **Sleep duration helper**. Repeat for the other boards. Alternatively, use the HAOS File editor or SFTP to set `sleep_minutes_entity` to the helper's entity ID in that board's `/share/ota_eink.json` entry.
3. Change the helper value in Home Assistant whenever needed. The board reads it at its next successful version check and uses it for the ensuing sleep, without a separate request. To remove the helper, run the action with **Clear sleep duration helper** enabled.

The helper entity ID must have the form `input_number.<name>`, where `<name>` contains lowercase letters, digits, or underscores. There is no required board-specific name: for example, use `input_number.large_screen_green_display_sleep_minutes` for `large-screen-green` and select that helper or set `"sleep_minutes_entity": "input_number.large_screen_green_display_sleep_minutes"` in that display's JSON entry. Use the actual entity ID shown by Home Assistant.

Values from 1 to 1440 minutes, including fractional minutes, are accepted. A missing, unavailable, invalid, or out-of-range helper falls back to **10 minutes**, as does a failed version check or Wi-Fi connection. The app logs invalid helper values. A board already asleep won't see a changed helper value until it next wakes.

### Automatic firmware updates

1. **HAOS / network:** Put a TLS reverse proxy in front of the app and set each board's `server_url` in its ESPHome YAML to the proxy's **HTTPS** address. The certificate must be trusted by ESPHome and match that hostname. For a private CA, configure `http_request.ca_certificate_path` in the board's ESPHome configuration. Keep certificate verification enabled and configure the proxy to forward requests without redirects. The board uses SNTP for certificate validation; configure its `time.sntp` servers if a local time server is required. Reflash each board by USB after changing its URL or CA.
2. **ESPHome Device Builder:** Compile the specific board's configuration and download the binary in **OTA format**, not factory format. **HAOS File editor, SSH, or SFTP:** create `/share/ota_eink_firmware` on the Home Assistant host if needed, then copy the downloaded binary there as `<display-id>.ota.bin` (for example, `/share/ota_eink_firmware/living-room.ota.bin`). Select the correct binary for each board; it contains that board's configuration and credentials.
3. **Home Assistant UI:** In **Developer Tools > Actions**, run `ota_eink.queue_firmware` and select the display. The app snapshots the file and the integration's **Firmware update pending** binary sensor turns on. Queueing another file for the same board replaces its pending update.
4. On its next successful wake, the board checks the queued version, downloads it via HTTPS and restarts. It verifies the running firmware against the queued version, then acknowledges it; the indicator turns off on the next integration poll. If it cannot update or confirm, the indicator remains on and the board retries on later wakes. Check board and app logs for errors.

Use `ota_eink.cancel_firmware` to cancel a pending update. Cancellation or replacement cannot stop a download already in progress, but an acknowledgement for an old version cannot clear a newer queued update. Updates are limited to the configured 1,835,008-byte OTA partition size. The indicator shows queued status, not whether the new firmware is healthy after confirmation. Keep USB access available for recovery.

### Preview a layout

With the app running, use PowerShell in a workstation terminal to fetch the current image without refreshing the physical display. Replace the host address, display ID and token with your own:

```powershell
$base = "http://HOME_ASSISTANT_IP:8090/v1/displays/living-room"
$headers = @{ "X-Display-Token" = "YOUR_DISPLAY_TOKEN" }
$version = Invoke-RestMethod "$base/version" -Headers $headers
$image = Join-Path $env:TEMP "eink-preview.png"
Invoke-WebRequest "$base/images/$version.png" -Headers $headers -OutFile $image
Start-Process $image
```

Save changes to the JSON and rerun these commands to preview them. Use the same trusted network precautions described below.

## Security

The default connection is **unencrypted HTTP**. Use a trusted LAN and do not expose port 8090 to the internet. Automatic firmware updates require HTTPS with certificate verification. Restrict access to `/share/ota_eink.json`, `/share/ota_eink_firmware`, and ESPHome secrets; they contain credentials.
