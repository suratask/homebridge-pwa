# Homebridge PWA

An installable web app for your iPhone (or any phone) that manages your Homebridge server: accessories, plugins, logs and server status, with a dedicated control card for garage doors. It talks to the Homebridge UI (Config UI X) that already ships with Homebridge, so you don't need to change anything on the Homebridge side.

**Screens**
- **Home:** status summary, server CPU, memory and uptime, favorite accessories (in your order and with your names), Restart / Sign out, and a control card for each garage door if you have one (open/close, light, remote lock, obstruction warning, how long it has been open).
- **Accessories:** every accessory grouped by **room** or by **type** (Lights, Power, Climate, Doors & Locks, Sensors, Media), with collapsible sections, search, and a status summary ("3 lights on", "Front Door unlocked", "Inside 70°") that filters when tapped. Tap a tile to switch it.
  - **Long-press** (or right-click) a tile for full controls: brightness, fan speed, blinds position, thermostat target, lock, plus every reading.
  - **Edit** to organize: rename accessories, move them to other rooms (or new ones), hide the ones you never use, add favorites, drag tiles into order (arrow keys work on the grip too), and rename or reorder rooms. Your arrangement is the same on every device you sign in on.
  - **Asks first** before sounding a siren, unlocking, opening a garage door or changing the alarm.
  - **Remote** for TVs that offer one (including Echo Shows through a plugin), and arm/disarm for security systems. Anyone signed in to the app can use these.
- **Add to Apple Home:** the QR button on Accessories lists every bridge, TV and camera that isn't in Apple Home yet, with its QR code and setup code. On an iPhone or iPad, a button opens the Home app directly. Needs a Homebridge administrator account.
- **Activity:** doors, locks, motion, alarms, low batteries and stopped plugins, for up to 30 days. Sensors are read every 15 seconds, so very short events can be missed.
- **Echo Shows:** with the homebridge-echo-show plugin, a remote with mute and your shortcuts, and a notification when the Amazon sign-in ends.
- **One garage door:** an opener and a separate contact sensor with matching names ("Garage Door Opener" and "Garage Door") show as one door. It counts as open if either says so, and you are warned if they disagree for 3 minutes.
- **Trends:** temperature, humidity, fine dust and CO₂ charts for a day, week or month (under Activity). Recorded every 5 minutes on the server and kept for 31 days.
- **Light and dark:** follows your device, or pick one. Text follows your device's text size.
- **Room pages:** tap a room name to see just that room, with its temperature, humidity and an All off button. All off asks first and never touches garage doors, locks, blinds, alarms or TVs.
- **One thermometer:** temperature and humidity from the same device share a tile.
- **One air purifier:** its light, Night Mode, air quality and filter are inside one tile instead of five. Touch and hold the tile to reach them.
- **Night check:** one line on Home for everything that is still open, unlocked or on, with a button to settle each one. Choose what counts, and get a reminder at bedtime if you like. Accessories that Homebridge publishes on their own, such as a camera's light, show in the app but not in the reminder.
- **Cameras:** a recent still picture on Home, the same one Apple Home shows. Nothing is stored.
- **Notifications:** garage left open, low battery, plugin stopped, updates available, and the night check at bedtime. Turn them on per device under *Home → ⋯ → Notifications*. On iPhone this needs the app on your Home Screen and opened over HTTPS. They are not a replacement for your smoke, CO or burglar alarm.
- **iPhone app notifications:** a native app signed by your own Apple developer account can get the same messages through Apple, and show an open garage door on its Lock Screen. An administrator gives the server an APNs key, which stays in the data folder and is never sent back.
- **Backup:** saves Homebridge's own backup file to your device. It contains the passwords your plugins use.
- **Plugins:** installed plugins, updates with live output that save a backup first and check afterwards that every device came back, simple settings (the gear; passwords stay on the Homebridge website), status and restart for plugins that run on their own bridge, and a search for new plugins.
- **Logs:** live log stream, filtered by plugin, Warnings or Errors, with search, pause, download and share.
- **Demo mode:** "Try the demo" on the sign-in screen runs the whole app on sample data.

While a garage door is open, the installed app's Home Screen icon shows a badge. A contact sensor with "garage" in its name counts too.

## Requirements

- Homebridge with the Homebridge UI (Config UI X), which is included by default.
- **Insecure mode** turned on, so accessories can be controlled. In the Homebridge UI: *Settings → Homebridge Settings → Insecure mode (-I)*. It is on by default in most installs.
- Node.js 18 or newer on the machine that runs the app (your Homebridge machine already has it).

## Put it online at your own address

To use the app at home and away, at an address on your own domain, run `./scripts/setup-cloudflare.sh bridge.example.com` (with your address) on your Homebridge machine and follow **[docs/CLOUDFLARE.md](docs/CLOUDFLARE.md)**. That sets up a Cloudflare Tunnel (no router changes) and Cloudflare Access (an email code before anyone sees the page). The app already handles an expired Access sign-in.

The rest of this section covers running it on your home network only.

## Set up on your home network only

On the Raspberry Pi that runs Homebridge, from the project folder (or the unpacked pre-built bundle):

```bash
./scripts/setup-local.sh
```

The script:
- finds Homebridge's `config.json` and reads the Homebridge UI's port and HTTPS certificate;
- installs the app to `/opt/homebridge-pwa`;
- runs it on port **8582** as a background service that starts on boot;
- if the Homebridge UI uses HTTPS, serves the app with the **same certificate**.

It prints the address to open on your phone, for example `https://192.168.1.20:8582`. Running it again updates the app.

To run it by hand instead:

```bash
npm install
npm run build
npm start                       # serves on http://<homebridge-ip>:8582
```

The included server hosts the app and passes API calls to the Homebridge UI, so your phone only talks to one address. Settings:

| Variable | Default | What it does |
|---|---|---|
| `HOMEBRIDGE_URL` | `http://localhost:8581` | Where the Homebridge UI is |
| `PORT` | `8582` | Port for this app |
| `HB_STORAGE` | – | Folder with Homebridge's `config.json`. Needed for activity and notifications; used for bridge names and ports, which plugin versions are installed, and a camera's setup code when you ask for its picture |
| `DATA_DIR` | `./data` | Where layouts, activity, trends and notification settings are kept |
| `TLS_CERT`, `TLS_KEY` | – | Certificate and key files, to serve over HTTPS |
| `TLS_PFX`, `TLS_PASSPHRASE` | – | Or a .pfx/.p12 certificate bundle |

### Keep it running by hand (systemd)

`setup-local.sh` does this for you. To do it yourself:

```ini
# /etc/systemd/system/homebridge-pwa.service
[Unit]
Description=Homebridge PWA
After=network.target

[Service]
WorkingDirectory=/home/pi/homebridge-pwa
ExecStart=/usr/bin/node server/server.mjs
Environment=PORT=8582
Restart=on-failure
User=pi

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now homebridge-pwa
```

## Install on your iPhone

1. Open `http://<homebridge-ip>:8582` in **Safari**.
2. Sign in with your Homebridge UI username and password.
3. Tap **Share → Add to Home Screen**.

It then opens full screen, like a native app.

### HTTPS on your home network

Over plain `http://` on your home network the app works from the Home Screen, but iOS turns off offline loading and the icon badge. For those, serve it over HTTPS with a certificate your phone trusts:

- **Tailscale:** run `tailscale cert <machine>.<tailnet>.ts.net`, then start with
  `TLS_CERT=<machine>.crt TLS_KEY=<machine>.key npm start`. This also gives you secure access when you're away from home.
- **mkcert:** create a local certificate, then install mkcert's root certificate on the iPhone (*Settings → General → About → Certificate Trust Settings*).

Don't expose the app to the open internet without HTTPS. Every request still needs your Homebridge UI login.

## Develop

```bash
HOMEBRIDGE_URL=http://192.168.1.20:8581 npm run dev
```

Vite serves the app with hot reload and passes `/api` and `/socket.io` to your Homebridge UI. Run `npm run icons` to re-render the PNG icons from `public/icons/icon.svg` (needs Playwright).

`npm test` runs the tests (after `npm run build`). `npm run release` builds, tests and packs the bundle that `install.sh` downloads; it stops if a test fails.

## How it works

| File | Purpose |
|---|---|
| `src/api.ts` | Homebridge UI API client: sign-in (including two-factor), status, accessories, plugins, restart, live logs over socket.io |
| `src/demo.ts` | Pretend server for demo mode |
| `src/accessory.ts` | How each accessory type is described, shown and switched |
| `src/organizer.ts` | Rooms, types, custom names, order, hidden items, favorites and the status summary |
| `src/useAccessories.ts` | Live changes from Homebridge, with polling as a fallback |
| `src/screens/*` | Home, Accessories, Plugins, Logs, sign-in |
| `src/sync.ts` | Keeps the arrangement the same on every device |
| `src/push.ts`, `public/push-sw.js` | Notifications on the device |
| `server/server.mjs` | Dependency-free static server with an API and WebSocket proxy |
| `server/app-api.mjs` | Layout, activity and notification settings. Every request is checked against your Homebridge sign-in |
| `server/apns.mjs`, `server/live.mjs` | Notifications through Apple for a native app, and the open garage door on its Lock Screen |
| `server/watch.mjs`, `server/hap.mjs` | Reads sensors from Homebridge on the same machine, for activity and notifications |
| `server/night.mjs`, `server/updates.mjs` | The bedtime reminder, and notices about new versions (asks registry.npmjs.org) |
| `server/settings.mjs`, `server/camera.mjs` | Simple plugin settings, and camera pictures |
| `server/push.mjs` | Web Push encryption and signing |

## What a web app can't do (compared with a native app)

- **No widgets, Live Activities or Dynamic Island.** iOS only allows these for native apps.
- **No Stop button.** HomeKit has no stop command for garage doors. Pressing the button while the door moves reverses it instead.
- **New plugins are installed from the Homebridge UI.** This app updates the ones you have.
