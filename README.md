# Tiny Trucks

3D radio-controlled car racing, in the browser and as an Android app, solo against AI or online with friends. Three.js, no build step, no asset files: every model, texture and sound is generated in code. Libraries are vendored in `vendor/`, so single-player makes no network requests. Multiplayer connects only when you open it (see below).

## Web

```bash
npm start          # or: node server.js
# open http://localhost:8080
```

ES modules need to be served over HTTP; opening `index.html` directly from disk won't work. The page includes a web app manifest (fullscreen, landscape), so "Add to Home screen" on a phone behaves like an app.

## Android app

The Android app is the same game packaged with [Capacitor](https://capacitorjs.com) 8. It runs offline in the system WebView, locked to landscape and fully immersive (no status or navigation bars). The screen stays awake during play, and the Android back button pauses and resumes races.

Requirements: Node 22+, JDK 21, and the Android SDK (platform 36).

```bash
npm install
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ANDROID_HOME=$HOME/Android/Sdk
npm run android:build      # copies the game into www/, syncs it, builds a debug APK
npm run android:install    # installs on a USB-connected phone (adb) and launches it
```

Run `npm run android:build` after any change to the game; Android Studio can open `android/` too.

**Internal test builds:** `npm run android:dist` builds the APK and packages it in `dist/android/` for a local app store:

- `tiny-trucks-<version>-debug.apk` and its `.sha256` checksum
- `metadata.json`: package name, version, SDK levels, size and hash, read from the APK itself
- `icon-512.png` for the store listing

The app version comes from `package.json` (`1.2.3` becomes versionName `1.2.3` and versionCode `10203`). Bump it before publishing an update so devices see the new build as newer. `dist/` is gitignored. The debug APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. A Play Store release needs a signing key, which isn't set up yet.

## Icon

One design is used for the web version and the app. `tools/make-icon-svgs.js` writes the SVG sources to `assets/icon/`: the full icon, a round variant, and the Android adaptive-icon foreground and background layers (the foreground keeps the truck inside the 66% safe zone). The PNGs in `icons/` (favicon, apple-touch, PWA 192/512 and maskable) and in `android/app/src/main/res/mipmap-*` are rendered from those SVGs.

## Multiplayer

Up to 8 players race each other peer-to-peer, with no game server to run:

1. One player chooses **Multiplayer → Create lobby** and shares the 5-character room code. On the web, **Copy invite link** gives a link that opens the game with the code filled in.
2. The others enter the code and **Join**.
3. In the lobby, the host picks a **preset race**: any track at 3, 4 or 5 laps.
4. Everyone picks a ride. If two players pick the same ride, the later one gets a different paint job automatically.
5. Players chat and press **Ready**; the host presses **Start race**.

After the race everyone returns to the lobby for the next one.

**How it works:**

- **Host as server:** the host's game runs the lobby: the player list, ride colours, chat relay and race start. Every player simulates their own car and sends its state about 20 times a second; the host relays it to everyone.
- **What you see of other cars:** they're drawn ~100 ms in the past and interpolated, so they move smoothly. You bump into them, but only your own car reacts to the hit.
- **Results:** finish times are shared, so every player sees the same results table.
- **Pause:** pausing in a multiplayer race only covers your screen; the race keeps going.

**Network and privacy:**

- **What connects, and when:** opening Multiplayer loads `vendor/peerjs` and contacts the free [PeerJS](https://peerjs.com) broker (`0.peerjs.com`), which only introduces players to each other. Game data then goes directly between browsers over WebRTC. On networks where a direct path isn't possible, it goes through PeerJS's public TURN relay.
- **What other players see:** your chosen name and your WebRTC connection details (including your IP address), as with any peer-to-peer connection.
- **Self-hosted broker:** add `?peerhost=your.host[:port]` to the URL to use your own PeerJS server instead.
- **Limits:** chat is plain text only (no HTML is ever rendered from other players), up to 200 characters, rate-limited to 5 messages per 3 seconds.

## Controls

| Action | Keyboard | Gamepad (standard) | Generic joystick |
|---|---|---|---|
| Throttle / brake & reverse | W / S, ↑ / ↓ | RT / LT (or left/right stick Y) | Stick Y (forward = go) |
| Steer | A / D, ← / → | Left stick X | Stick X |
| Handbrake (drift) | Space | A or RB | Button 1 |
| Camera | C | Y | Button 3 |
| Reset to track | R | B | Button 4 |
| Pause | Esc / P | Start | — |
| Menus | Arrows + Enter | D-pad / left stick + A, B = back | Stick + button 1 |

Gamepad rumble is used for crashes and landings where the browser supports it. On touch devices an on-screen stick and gas/brake buttons appear during races.

**Graphics** (menu option, saved per device): *High* (default) or *Performance*. Performance mode renders at up to 1.25× pixel density instead of 2×, uses 1024 px shadows with cheaper filtering, and halves the rain. It's worth it on GPU-heavy tracks on weaker phones; on a Galaxy A13, Playroom Jungle went from 71 to 87 fps.

Race details: start lights on the gantry count down with the race (red one by one, green at GO); tyres leave skid marks tinted to the surface; every car carries a race number (you're #7).

Cameras: chase, far chase, bumper, and **driver's stand**, a fixed spot beside the track that zooms in on your car the way you'd watch a real RC car.

## Content

**Vehicles:** each has its own handling profile

| Name | Type | Character |
|---|---|---|
| Sand Viper | 1/10 buggy | All-rounder, good off-road |
| Volt GT | Touring car | Fastest on tarmac and carpet, struggles on dirt |
| Sideways S | Drift car | Low grip, loves the handbrake |
| Gravel King | Rally car | Balanced, decent on dirt |
| Dust Hauler | Short course truck | Planted on dirt, bouncy |
| Big Stomp | Monster truck | Slowest, but ignores rough ground and shoves other cars around |
| Apex F1 | Formula pan car | Fastest on smooth surfaces; bottoms out and bogs down on loose ground |
| Rattler ST | Stadium truck | Big-wheel all-rounder, within a few percent of the best on dirt, sand and snow |
| Trail Goat | Rock crawler | Slow on tarmac, but sure-footed and near the front in mud, snow and sand |
| Quarter Miler | Pro-mod drag car | Highest top speed and acceleration, but corners like a barge; big rear slicks, skinny fronts |
| Pocket Rocket | Mini hatch | Modest top speed, tightest steering and lots of grip; fastest on tight, slippery tracks |
| Baja King | Trophy truck | Long-travel desert truck, fastest of all over dirt and rough ground |
| Kart Attack | Go-kart | Lightest car: quick, darty and easily shoved |
| Siren | Police interceptor | Fast sedan with a push bar and flashing light bar |
| Big Red | Fire engine | Heaviest car, with a roof ladder and beacons; slow to turn but hard to push around |

**Tracks**

| Name | Surface | Features |
|---|---|---|
| Backyard GP | Asphalt | Tyre walls and kerbs, in a fenced garden |
| Dust Bowl | Dirt | Two kickers, a table-top and a whoops section; hay bales |
| Overpass Eight | Asphalt | Figure-8 with a bridge crossing over itself, city at dusk |
| Living Room Rally | Carpet | Foam blocks; giant sofa, books and soda cans |
| Bedroom Savannah | Carpet path through a golden shag rug | Plush lion and giraffes, toy acacia trees, slippers, a book-ramp jump, rug-ripple whoops; pillow barriers |
| Playroom Jungle | Foam mats on puzzle tiles | Crosses over itself on a toy-block bridge; potted jungle plants, palms, plush elephant; toy-brick barriers |
| Planter Mud Storm | Mud inside a giant planter | Rain, lightning and thunder; puddles that cut grip and throw spray; seedlings, tomato plants, watering can; pebble barriers |
| Kitchen Tile Sprint | Slippery linoleum | Fast and drifty, through table and chair legs past fallen fruit; soup-can barriers |
| Garage Workshop | Epoxy floor | Oil-drum barriers, workbench, red tool chests, giant tyre stacks, cones and oil stains; a plank jump |
| Winter Patio | Packed snow | Falling snow, snowmen, snowy pines, a frozen pond; snow-bank barriers; slippery for everyone |
| Sandcastle Beach | Packed sand | The sea and surf, sandcastles, umbrellas, palms and beach balls; dune jumps and ripples; buoy barriers |
| Neon Rooftop | Asphalt, at night | Skyscraper roof under the stars: glowing neon barriers, the lit city below, water tower, helipad, neon billboard |
| Construction Zone | Dirt and gravel | Giant excavator and dump truck, pipe stacks, sand piles, striped barricades; kickers, a table-top and whoops |
| Bathroom Splash | Slippery tiles | Clear-water puddles, bathtub, toilet, rubber ducks, shampoo bottles; soap-bar barriers |
| Salt Flats Speedway | Salt road | Two huge straights on a wide salt pan; timing tower, team trailers, distant mountains; cone barriers |
| Toy Store Aisles | Shop floor | Weaves between shelves stacked with toy boxes; a kicker; toy-brick barriers |
| Autumn Park | Asphalt through fallen leaves | Falling leaves, golden and red trees, a pond; whoops; hay-bale barriers |

Best laps are saved per track and vehicle in localStorage.

## Tests

```bash
npm install
npx playwright-core install chromium   # once
npm test                               # everything (about 30–60 min with software rendering)
npm test -- menu                       # only spec files whose name contains "menu"
```

The runner (`tests/run.js`) starts the game server and a local PeerJS broker on free ports, then drives headless Chromium. Specs in `tests/specs/`:

| Spec | Checks |
|---|---|
| `vehicles` | Every spec is complete; each model has 4 wheels; at full steering lock, roll, pitch and compression no wheel passes through the body |
| `tracks` | Layouts don't overlap themselves; barriers never sit inside the driving line (including tight corners); scenery stays off the road; the view ahead of the start grid isn't blocked |
| `menu` | One screen with no scrolling from 1920×1080 down to phones in both orientations; mouse, keyboard and controller navigation; settings persist |
| `physics` | AI races two laps on every track without NaNs, falling through or getting stuck; walls hold; kickers launch; surface balance; collisions settle |
| `input` | Keyboard, gamepad dead zones, generic joysticks, multi-touch; typing in text fields doesn't drive the car |
| `ui` | Start lights, pause, results, cameras, touch layout, graphics modes |
| `multiplayer` | Three players lobby, choose rides, chat, race and get identical results; bad codes; single player never touches the network |
| `build` | `www/` matches the sources (`npm run build:web`) and every module loads |

## Code map

| File | What it does |
|---|---|
| `src/main.js` | Game flow, menus (mouse and gamepad), race and lap logic, multiplayer races (remote-car interpolation), cameras, HUD and minimap |
| `src/multiplayer.js` | Lobby: protocol, host-authoritative state, ride colours, chat, preset races, and the lobby screen |
| `src/net.js` | Peer-to-peer transport (PeerJS): room codes, host/join, send/broadcast |
| `src/physics.js` | Arcade vehicle model (fixed 120 Hz) and car-to-car collisions |
| `src/tracks.js` | Track definitions and spline sampling, projecting a point onto the track, track meshes, outdoor scenery |
| `src/scenery.js` | Themed scenery: room shell, furniture, plush toys, plants, workshop, winter and beach props |
| `src/vehicles.js` | Vehicle specs and procedural models: rounded lathe tyres, spoked rims, exposed suspension with coil springs, race-number decals. Parts are merged per material with vertex colours, so a car is about 15 draw calls |
| `src/ai.js` | AI drivers |
| `src/input.js` | Keyboard, Gamepad API and touch, merged into one control state plus menu events |
| `src/effects.js` | Dust and smoke particles, skid marks (one instanced ring buffer), rain; WebAudio motor, impact, rain and thunder sounds |
| `src/textures.js` | Canvas-generated textures |
| `tools/` | `build-web.js` (copies the game into `www/` for the app), `make-icon-svgs.js` |
| `android/` | Capacitor Android project (`MainActivity.java`: immersive mode and keeping the screen awake) |

### Physics model

- **Grip and drifting:** each car's sideways velocity decays at its `grip` rate. A low rate, or the handbrake, lets the car slide.
- **Steering:** yaw rate follows a bicycle model, capped by a tyre limit `(12 + grip) × surface`. Asking for more than the limit makes the car understeer.
- **Surfaces:** sealed roads have fixed grip (`ROAD_GRIP` in `physics.js`; linoleum is slippery). Loose surfaces (`LOOSE`: dirt, mud, snow, packed sand) and the verges reduce grip and top speed according to the car's `offroad` rating. Very low cars (pan cars) take an extra penalty on loose ground. Puddles cut grip further.
- **Jumps:** cars ride the track's height profile. They leave the ground only when they are moving upward relative to the surface faster than 3.5 m/s, which happens at kicker lips.
- **Multi-level tracks:** each car searches for its nearest track point only around its previous position. That is what lets the figure-8 pass under its own bridge.

### Adding a track

Append an entry to `TRACKS` in [src/tracks.js](src/tracks.js) with:

- **Control points:** `[x, z, height?]`, listed in driving order. The first point is the start line.
- **Width and surfaces:** road width plus `road`, `vergeTex` and `ground` textures.
- **Look:** a barrier type, a scenery set and lighting.
- **Features:** optional `features` (`kicker`, `tabletop`, `whoops`, `puddle`).
- **Optional:** `indoor: true` (closer fog), `night: true` (stars instead of clouds), `groundless: true` (the scenery provides the floor, e.g. a rooftop), `weather: 'storm' | 'snow' | 'leaves'`, `skirt` (texture for ramp sides), `pillarColors` (bridge pillars), `puddleColor`.

A vehicle spec can set `frontScale` to give it smaller front wheels (the drag car uses 0.6) and `mass` (default 1; the kart is 0.7, the fire engine 2.2). Closed bodies get wheel wells cut into their side profile, sized from the wheel radius. A well that would run past the end of the body throws an error, so lengthen the body if you enlarge the wheels. How far the body may pitch, roll and compress, and how far the wheels steer, is set by `VISUAL` in `physics.js`; the tests use the same limits to check that wheels never pass through the body.

New tracks appear in the multiplayer preset list automatically. For a new theme, add a function to `SCENERY` in [src/scenery.js](src/scenery.js) and name it in the track's `scenery` field.

To check a new layout, run `new Track(def).selfCheck()` in the console. It reports whether any two parts of the track at the same height are closer than the track's width.
