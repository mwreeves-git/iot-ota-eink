# Large E-Ink Displays

Local Home Assistant add-on and ESPHome firmware for the Seeed TRMNL 7.5" (OG) DIY Kit (800 x 480). Each device has its own ID, secret and dashboard configuration. The first layout lists Home Assistant temperature sensors automatically.

The add-on renders an image; a device wakes, checks its image hash, downloads and refreshes only if it changed, then sleeps. Edit the server configuration to change a display's title or sensor selection without flashing it again. The initial layout is a configurable temperature list, not a general-purpose visual layout editor.

## Install the add-on

Home Assistant OS or Supervised is required. Install ESPHome Device Builder separately.

1. Copy the `large_eink` folder into your Home Assistant host's local add-on folder as `/addons/large_eink`. Reload the add-on store and install **Large E-Ink Displays** from Local add-ons. Alternatively, publish this repository to GitHub and add its URL under the add-on store's **Repositories** menu.
2. Copy `large_eink/displays.example.json` to `/share/large-eink.json`. Edit it using the Home Assistant file editor or another trusted local method. At minimum, replace the example tokens with **different random secrets of at least 24 characters** and remove or configure the second example device. For example, generate a secret with `openssl rand -hex 32`.
3. Start the add-on. Its API listens on host port 8090; use the Home Assistant host's LAN IP and the configured port in the firmware. Check the add-on logs if it cannot read the configuration or reach Home Assistant. The add-on accesses the Home Assistant Core API through the Supervisor and does not need a separate long-lived Home Assistant token.

## Set up each display

1. In ESPHome Device Builder, copy `firmware/display.yaml` into an ESPHome device configuration. Set `device_name` to the corresponding JSON key (lowercase letters, digits and hyphens; at most 31 characters), and set `server_url` to the add-on's reachable address.
2. Add the values from `firmware/secrets.example.yaml` to the ESPHome `secrets.yaml` in the same folder. Set the token to that device's JSON token. For multiple devices sharing a secrets file, give each token its own key, such as `living_room_token`, and change the corresponding `!secret` reference in each device YAML. Do not commit credentials.
3. Compile and flash through ESPHome Device Builder using USB. Use a 2.4 GHz Wi-Fi network. The hardware pin mapping and full-refresh model follow [Seeed's ESPHome guide](https://wiki.seeedstudio.com/ogdiy_kit_works_with_esphome/). The BUSY pin must remain inverted.
4. After the first successful refresh, edit `/share/large-eink.json` to select sensors or change the title; a firmware rebuild is not needed. Add another JSON entry and flash another device with its own ID and token for each additional unit.

The firmware uses ESPHome 2026.12.1 or later and the `waveshare_epaper` driver documented by Seeed. ESPHome marks this driver deprecated for removal in 2027.5; migration to `epaper_spi` requires verifying the matching panel and its refresh behavior first.

## Update entities and layout

1. In Home Assistant, open **Developer Tools > States** to find the entity IDs you want. The current layout only displays `sensor` entities with the `temperature` device class.
2. Open `/share/large-eink.json` in a Home Assistant file editor. Find the entry under `displays` whose key matches the device's `device_name`, and edit its fields. For example:

   ```json
   {
     "displays": {
       "living-room": {
         "token": "keep-your-existing-device-token",
         "title": "House temperatures",
         "layout": "temperatures",
         "columns": 2,
         "include": [
           "sensor.kitchen_temperature",
           "sensor.bedroom_temperature"
         ],
         "exclude": []
       }
     }
   }
   ```

   Keep the existing token and any other display entries when editing your file; the example shows one display only.
3. Save the JSON. The add-on reads it on each request, so the change appears on the next successful wake without restarting the add-on or reflashing the device.

- Set `include` to entity IDs in the desired order, or use `[]` to include all temperature sensors. Use `exclude` to remove specific IDs, even if they are included.
- Change `title` and set `columns` to 1 through 4, or omit `columns` for automatic sizing. Sensors fill each column from top to bottom. Arbitrary positioning and other widget types require add-on code changes; this is not a visual layout editor.
- Unavailable and unknown readings are shown as such, using their Home Assistant units. Long names are clipped and dense layouts use smaller text.
- A layout supports up to 16 rows and 64 sensors. If the selection does not fit, the add-on returns an error rather than dropping sensors. Increase the column count or split sensors across displays.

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

- The default is **60 seconds asleep**, plus Wi-Fi connection and processing time; it is not an exact one-minute polling period. A 90-second active timeout sends a device back to sleep if it cannot connect. Increase `sleep_duration` for better battery life. Seeed's published three-month estimate assumes a six-hour refresh interval, not one minute; measure actual runtime.
- The displayed image is retained during sleep and network errors. There is no last-updated indicator, so an old reading can remain visible during an outage. Check device/add-on logs when freshness matters.
- If image pixels are unchanged, the display is not refreshed. Changed images use a **full refresh**, which can flash. The kit supports partial refresh, but this implementation intentionally does not enable it: correct previous-frame handling across deep sleep, ghosting limits and panel compatibility need testing on the actual device.
- Image hashes are kept in RTC memory, avoiding a flash write every update. Loss of power clears this memory and causes a full refresh on the next successful wake.
- There is no OTA update or battery monitoring configured. A sleeping device cannot receive an OTA update; use USB to change firmware. Layout changes supported by the add-on do not need firmware changes.
- This project does not use openHASP. It targets low-power, periodically refreshed e-paper rather than a continuously connected touchscreen.

## Security

The example connection is **unencrypted HTTP**. Device tokens and displayed sensor data can be observed by other devices on the network. Use only a trusted, isolated LAN; do not expose port 8090 to the internet. For encryption, place a TLS reverse proxy with a certificate trusted by ESPHome in front of the add-on and use its HTTPS URL. Restrict access to `/share/large-eink.json` and ESPHome secrets: both contain display credentials. The add-on's Supervisor token has administrative Home Assistant API access and stays inside the add-on; it is never sent to the displays.

## Development

In `large_eink`, run `npm ci` and `npm test`. The tests use simulated Home Assistant data; they do not replace testing against Home Assistant and the physical panel.
