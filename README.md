# Tiny Trucks

3D radio-controlled car racing, in the browser and as an Android app. Three.js, no build step, no asset files: every model, texture and sound is generated in code. Three.js is vendored in `vendor/`, so the game makes no network requests.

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

Best laps are saved per track and vehicle in localStorage.

## Code map

| File | What it does |
|---|---|
| `src/main.js` | Game flow, menus (mouse and gamepad), race and lap logic, cameras, HUD and minimap |
| `src/physics.js` | Arcade vehicle model (fixed 120 Hz) and car-to-car collisions |
| `src/tracks.js` | Track definitions and spline sampling, projecting a point onto the track, track meshes, outdoor scenery |
| `src/scenery.js` | Indoor scenery: room shell, furniture, plush toys, plants and props |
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
- **Surfaces:** sealed roads have fixed grip (`ROAD_GRIP` in `physics.js`; linoleum is slippery). Loose surfaces (dirt, mud) and the verges reduce grip and top speed according to the car's `offroad` rating. Puddles cut grip further.
- **Jumps:** cars ride the track's height profile. They leave the ground only when they are moving upward relative to the surface faster than 3.5 m/s, which happens at kicker lips.
- **Multi-level tracks:** each car searches for its nearest track point only around its previous position. That is what lets the figure-8 pass under its own bridge.

### Adding a track

Append an entry to `TRACKS` in [src/tracks.js](src/tracks.js) with:

- **Control points:** `[x, z, height?]`, listed in driving order. The first point is the start line.
- **Width and surfaces:** road width plus `road`, `vergeTex` and `ground` textures.
- **Look:** a barrier type, a scenery set and lighting.
- **Features:** optional `features` (`kicker`, `tabletop`, `whoops`, `puddle`).
- **Optional:** `indoor: true` (closer fog), `weather: 'storm'`, `skirt` (texture for ramp sides), `pillarColors` (bridge pillars).

For a new indoor theme, add a function to `SCENERY` in [src/scenery.js](src/scenery.js) and name it in the track's `scenery` field.

To check a new layout, run `new Track(def).selfCheck()` in the console. It reports whether any two parts of the track at the same height are closer than the track's width.
