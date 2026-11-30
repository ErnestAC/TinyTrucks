# Tiny Trucks

3D radio-controlled car racing in the browser. Three.js, no build step, no asset files: every model, texture and sound is generated in code.

## Run

```bash
npm start          # or: node server.js
# open http://localhost:8080
```

ES modules need to be served over HTTP; opening `index.html` directly from disk won't work. Three.js loads from the jsDelivr CDN, so the first load needs internet access.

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

Best laps are saved per track and vehicle in localStorage.

## Code map

| File | What it does |
|---|---|
| `src/main.js` | Game flow, menus (mouse and gamepad), race and lap logic, cameras, HUD and minimap |
| `src/physics.js` | Arcade vehicle model (fixed 120 Hz) and car-to-car collisions |
| `src/tracks.js` | Track definitions and spline sampling, projecting a point onto the track, mesh and scenery generation |
| `src/vehicles.js` | Vehicle specs and procedural models |
| `src/ai.js` | AI drivers |
| `src/input.js` | Keyboard, Gamepad API and touch, merged into one control state plus menu events |
| `src/effects.js` | Dust and smoke particles; WebAudio motor and impact sounds |
| `src/textures.js` | Canvas-generated textures |

### Physics model

- **Grip and drifting:** each car's sideways velocity decays at its `grip` rate. A low rate, or the handbrake, lets the car slide.
- **Steering:** yaw rate follows a bicycle model, capped by a tyre limit `(12 + grip) × surface`. Asking for more than the limit makes the car understeer.
- **Surfaces:** grass, sand and dirt reduce grip and top speed according to the car's `offroad` rating.
- **Jumps:** cars ride the track's height profile. They leave the ground only when they are moving upward relative to the surface faster than 3.5 m/s, which happens at kicker lips.
- **Multi-level tracks:** each car searches for its nearest track point only around its previous position. That is what lets the figure-8 pass under its own bridge.

### Adding a track

Append an entry to `TRACKS` in [src/tracks.js](src/tracks.js) with:

- **Control points:** `[x, z, height?]`, listed in driving order. The first point is the start line.
- **Width and surfaces:** road width plus `road`, `vergeTex` and `ground` textures.
- **Look:** a barrier type, a scenery set and lighting.
- **Features:** optional `features` (`kicker`, `tabletop`, `whoops`).

To check a new layout, run `new Track(def).selfCheck()` in the console. It reports whether any two parts of the track at the same height are closer than the track's width.
