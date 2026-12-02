// Tiny Trucks model editor (dev machine only; never copied into www/ or the app).
// Builds a model with one mesh per part (MODEL_EDIT.editMode), lets you move / rotate / reshape /
// recolor / hide parts and add primitives, and saves the edits to src/model-overrides.js, which
// the game applies when it builds the models.
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { TransformControls } from './vendor/TransformControls.js';
import { VEHICLES, buildVehicle, MODEL_EDIT } from '/src/vehicles.js';
import { CRAWLERS, buildCrawler } from '/src/crawlers.js';
import SAVED from '/src/model-overrides.js';

const $ = (id) => document.getElementById(id);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

// ---- gate: only on the dev machine, and only with the words ----
function openGate() {
  if (!local) { $('gate-msg').textContent = 'The model editor only runs on the dev machine.'; $('gate-word').remove(); return false; }
  if (sessionStorage.getItem('tt-edit') === 'ok') { $('gate').remove(); return true; }
  $('gate-word').focus();
  $('gate-word').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.value.trim().toLowerCase().replace(/[’`]/g, "'") === "let's edit") { sessionStorage.setItem('tt-edit', 'ok'); $('gate').remove(); start(); }
    else { $('gate-msg').textContent = 'Not quite. Try again.'; e.target.value = ''; }
  });
  return false;
}

// ---- state ----
const clone = (o) => JSON.parse(JSON.stringify(o));
let edits = clone(SAVED || {});          // all models' overrides (what gets saved)
const undo = [], redo = [];
let model = null, modelId = null, root = null;
let sel = [];                              // selected part meshes; the last one is the primary
const primary = () => sel[sel.length - 1] || null;
const ALL = [...VEHICLES.map((v) => ({ v, crawl: false })), ...CRAWLERS.map((v) => ({ v, crawl: true }))];

const scene = new THREE.Scene(), renderer = new THREE.WebGLRenderer({ antialias: true });
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
let orbit, gizmo;
const boxes = new THREE.Group();           // one outline per selected part
const pivot = new THREE.Object3D();        // the gizmo handle when several parts are selected
let dragStart = null;

function start() {
  const view = $('view');
  view.prepend(renderer.domElement);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  scene.background = new THREE.Color(0x2a3142);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556070, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(4, 8, 5); sun.castShadow = true; scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbcd3ff, 0.8); fill.position.set(-5, 3, -4); scene.add(fill);
  const grid = new THREE.GridHelper(10, 40, 0x56627a, 0x3a4458); scene.add(grid);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({ opacity: 0.25 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  camera.position.set(4, 2.6, 4.5);
  orbit = new OrbitControls(camera, renderer.domElement);
  orbit.target.set(0, 0.6, 0);
  gizmo = new TransformControls(camera, renderer.domElement);
  gizmo.setSpace('local');
  gizmo.addEventListener('dragging-changed', (e) => {
    orbit.enabled = !e.value;
    if (e.value) {
      snapshot();
      if (sel.length > 1) { pivot.updateMatrixWorld(); dragStart = { inv: pivot.matrixWorld.clone().invert(), w: sel.map((m) => m.matrixWorld.clone()) }; }
    } else { dragStart = null; commit(sel); }
  });
  gizmo.addEventListener('objectChange', () => {
    if (sel.length > 1 && dragStart) {
      // move every selected part the way the pivot moved
      pivot.updateMatrixWorld();
      const delta = pivot.matrixWorld.clone().multiply(dragStart.inv);
      sel.forEach((m, i) => {
        const w = delta.clone().multiply(dragStart.w[i]);
        w.premultiply(m.parent.matrixWorld.clone().invert()).decompose(m.position, m.quaternion, m.scale);
        m.updateMatrixWorld();
      });
    }
    for (const b of boxes.children) b.update();
    showTRS();
  });
  scene.add(gizmo, boxes, pivot);

  // model list
  const pick = $('model');
  for (const [label, crawl] of [['Racing', false], ['Crawlers', true]]) {
    const g = document.createElement('optgroup'); g.label = label;
    ALL.filter((a) => a.crawl === crawl).forEach((a) => { const o = document.createElement('option'); o.value = a.v.id; o.textContent = a.v.name; g.appendChild(o); });
    pick.appendChild(g);
  }
  pick.value = sessionStorage.getItem('tt-edit-model') || ALL[0].v.id;
  pick.onchange = () => { sessionStorage.setItem('tt-edit-model', pick.value); load(pick.value); };
  wireUI();
  load(pick.value);
  addEventListener('resize', resize); resize();
  renderer.setAnimationLoop(() => { orbit.update(); renderer.render(scene, camera); });
}

function resize() {
  const v = $('view'), w = v.clientWidth, h = v.clientHeight;
  renderer.setSize(w, h); renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  camera.aspect = w / h; camera.updateProjectionMatrix();
}

// ---- building ----
const ghostMat = new THREE.MeshStandardMaterial({ color: 0x9aa8c0, transparent: true, opacity: 0.18, depthWrite: false });
const selIds = () => sel.map((m) => m.userData.part.id);
function load(id, keep = null) {
  modelId = id;
  const entry = ALL.find((a) => a.v.id === id);
  if (root) { gizmo.detach(); scene.remove(root); }
  MODEL_EDIT.editMode = true;
  MODEL_EDIT.overrides = edits;
  model = entry.crawl ? buildCrawler(entry.v) : buildVehicle(entry.v);
  MODEL_EDIT.editMode = false;
  root = model.root;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    if (o.userData.part?.hidden) o.material = ghostMat;
  });
  scene.add(root);
  root.updateMatrixWorld(true);
  // the groups parts can be added to
  const lists = [...new Set(parts().map((m) => m.userData.part.list))];
  $('add-list').replaceChildren(...lists.map((l) => { const o = document.createElement('option'); o.textContent = l; return o; }));
  const all = parts();
  tidyGroups();
  sel = [].concat(keep ?? []).map((k) => all.find((m) => m.userData.part.id === k)).filter(Boolean);
  listParts();
  setSel(sel);
}
const parts = () => { const out = []; root.traverse((o) => { if (o.isMesh && o.userData.part) out.push(o); }); return out; };
const ov = () => (edits[modelId] ||= { parts: {}, added: [] });
const isAdded = (p) => p.added !== undefined && p.added !== null && p.added !== false;

// ---- groups: named sets of parts that are picked and edited together (editor-only; the game ignores them) ----
const groups = () => (ov().groups ||= []);
const groupOf = (m) => groups().find((g) => g.ids.includes(m.userData.part.id)) || null;
const membersOf = (g) => parts().filter((m) => g.ids.includes(m.userData.part.id));
/** Drop ids that no longer exist and groups left with fewer than two parts. */
function tidyGroups() {
  const ids = new Set(parts().map((m) => m.userData.part.id));
  ov().groups = groups().map((g) => ({ ...g, ids: g.ids.filter((i) => ids.has(i)) })).filter((g) => g.ids.length > 1);
}
function groupSelected() {
  if (sel.length < 2) { status('Pick two or more parts (Ctrl+click) to group them.', 'err'); return; }
  snapshot();
  const ids = selIds();
  // a part belongs to one group at most: the new group takes it from any old one
  for (const g of groups()) g.ids = g.ids.filter((i) => !ids.includes(i));
  let n = groups().length + 1; while (groups().some((g) => g.name === `Group ${n}`)) n++;
  groups().push({ name: `Group ${n}`, ids });
  tidyGroups();
  status(`Grouped ${ids.length} parts as "Group ${n}".`, 'ok');
  listParts(); setSel(sel);
}
function ungroupSelected() {
  const gs = [...new Set(sel.map(groupOf).filter(Boolean))];
  if (!gs.length) return;
  snapshot();
  ov().groups = groups().filter((g) => !gs.includes(g));
  status(`Ungrouped ${gs.length === 1 ? `"${gs[0].name}"` : gs.length + ' groups'}.`, 'ok');
  listParts(); setSel(sel);
}
function listGroups() {
  const rows = groups().map((g) => {
    const d = document.createElement('div'), mem = membersOf(g);
    d.className = mem.length && mem.every((m) => sel.includes(m)) ? 'sel' : '';
    const name = document.createElement('span'); name.textContent = `${g.name}  · ${g.ids.length} parts`;
    const x = document.createElement('button'); x.textContent = '✕'; x.title = 'Ungroup';
    x.onclick = (e) => { e.stopPropagation(); snapshot(); ov().groups = groups().filter((o) => o !== g); listParts(); setSel(sel); };
    d.append(name, x);
    d.title = 'Click: select · Ctrl+click: add/remove · double-click: rename';
    d.onclick = (e) => { if (mem.length) pick(mem[0], e.ctrlKey || e.metaKey); };
    d.ondblclick = () => {
      const n = prompt('Group name', g.name)?.trim();
      if (!n || n === g.name) return;
      snapshot(); g.name = n; listParts(); setSel(sel);
    };
    return d;
  });
  $('groups').replaceChildren(...rows);
  $('groups-box').style.display = rows.length ? '' : 'none';
}

function listParts() {
  const box = $('parts'), rows = [];
  let grp = null;
  for (const m of parts()) {
    const p = m.userData.part;
    if (p.list !== grp) { grp = p.list; const g = document.createElement('div'); g.className = 'grp'; g.textContent = grp; rows.push(g); }
    const d = document.createElement('div');
    const modified = isAdded(p) || ov().parts?.[p.id];
    d.className = (p.hidden ? 'hid ' : '') + (modified ? 'mod' : '');
    d._mesh = m;
    const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = '#' + new THREE.Color(p.color).getHexString();
    d.append(sw, `${p.id}  ${m.geometry.type.replace('Geometry', '')} · ${p.kind}`);
    const g = groupOf(m);
    if (g) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = g.name; d.append(t); }
    d.onclick = (e) => pick(m, e.ctrlKey || e.metaKey, e.altKey);
    rows.push(d);
  }
  box.replaceChildren(...rows);
}

/**
 * Click on a part: Ctrl/Cmd adds it to the selection; clicking a selected part deselects it.
 * A grouped part brings its whole group along, unless Alt is held (to work on one part of a group).
 */
function pick(m, add, single = false) {
  if (!m) { if (!add) setSel([]); return; }
  const g = !single && groupOf(m), unit = g ? membersOf(g) : [m];
  if (sel.includes(m)) setSel(sel.filter((x) => !unit.includes(x)));
  else {
    const rest = unit.filter((x) => x !== m);   // the clicked part goes last, so it's the primary
    setSel(add ? [...sel.filter((x) => !unit.includes(x)), ...rest, m] : [...rest, m]);
  }
}

function setSel(list) {
  sel = list;
  const m = primary();
  boxes.clear();
  for (const s of sel) boxes.add(new THREE.BoxHelper(s, s === m ? 0xffb300 : 0x4fc3f7));
  if (!sel.length) gizmo.detach();
  else if (sel.length === 1) gizmo.attach(m);
  else {
    const b = new THREE.Box3(); for (const s of sel) b.expandByObject(s);
    b.getCenter(pivot.position); pivot.quaternion.identity(); pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld();
    gizmo.attach(pivot);
  }
  $('sel-panel').style.opacity = m ? 1 : 0.45;
  const whole = groups().find((g) => g.ids.length === sel.length && sel.every((s) => g.ids.includes(s.userData.part.id)));
  $('sel-name').textContent = !m ? '— none' : whole ? `${whole.name} (${sel.length} parts)` : sel.length > 1 ? `${sel.length} parts (last: ${m.userData.part.id})` : m.userData.part.id;
  $('group').disabled = sel.length < 2;
  $('ungroup').disabled = !sel.some(groupOf);
  listGroups();
  if (m) { $('color').value = '#' + new THREE.Color(m.userData.part.color).getHexString(); $('hide').checked = !!m.userData.part.hidden; }
  showTRS();
  for (const d of $('parts').children) {
    const on = sel.includes(d._mesh);
    d.classList.toggle('sel', on);
    if (d._mesh === m) d.scrollIntoView({ block: 'nearest' });
  }
}

function showTRS() {
  const m = primary();
  for (const inp of $('trs').querySelectorAll('input')) {
    if (!m) { inp.value = ''; continue; }
    const [k, i] = [inp.dataset.k[0], +inp.dataset.k[1]], ax = 'xyz'[i];
    inp.value = k === 'p' ? m.position[ax].toFixed(3) : k === 'r' ? THREE.MathUtils.radToDeg(m.rotation[ax]).toFixed(1) : m.scale[ax].toFixed(3);
  }
}

// ---- edits ----
function snapshot() { undo.push(clone(edits)); if (undo.length > 100) undo.shift(); redo.length = 0; }
/** Store one mesh's current transform / color / visibility as its part's edit. */
function store(m) {
  const p = m.userData.part, o = ov();
  m.updateMatrix();
  if (isAdded(p)) Object.assign(o.added[p.added], { m: m.matrix.toArray(), color: p.color });
  else {
    const e = (o.parts[p.id] ||= {});
    const moved = !p.origM || m.matrix.toArray().some((v, i) => Math.abs(v - p.origM[i]) > 1e-6);
    if (moved) e.m = m.matrix.toArray().map((v) => Math.round(v * 1e5) / 1e5); else delete e.m;
    if (p.color !== p.origColor) e.c = p.color; else delete e.c;
    if (p.hidden) e.hide = true; else delete e.hide;
    if (!Object.keys(e).length) delete o.parts[p.id];
  }
}
function commit(list) {
  if (!list.length) return;
  for (const m of list) store(m);
  status('');
  listParts(); setSel(sel);
}
function setColor(m, hex) {
  const c = new THREE.Color(hex), col = m.geometry.attributes.color;
  for (let i = 0; i < col.count; i++) col.setXYZ(i, c.r, c.g, c.b);
  col.needsUpdate = true;
  m.userData.part.color = c.getHex();
}
function status(text, cls = '') { const s = $('status'); s.textContent = text; s.className = cls; }

function wireUI() {
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => setMode(b.dataset.mode);
  $('space').onclick = () => { const l = gizmo.space === 'local'; gizmo.setSpace(l ? 'world' : 'local'); $('space').textContent = l ? 'Parent' : 'Local'; };
  // numbers edit the last-picked part; the rest of the selection moves / turns / scales by the same amount
  for (const inp of $('trs').querySelectorAll('input')) inp.addEventListener('change', () => {
    const m0 = primary(); if (!m0) return;
    snapshot();
    const [k, i] = [inp.dataset.k[0], +inp.dataset.k[1]], ax = 'xyz'[i], v = +inp.value;
    if (k === 'p') { const d = v - m0.position[ax]; for (const m of sel) m.position[ax] += d; }
    else if (k === 'r') { const d = THREE.MathUtils.degToRad(v) - m0.rotation[ax]; for (const m of sel) m.rotation[ax] += d; }
    else { const f = (v || 0.001) / m0.scale[ax]; for (const m of sel) m.scale[ax] *= f; }
    commit(sel);
  });
  $('color').addEventListener('input', (e) => { for (const m of sel) setColor(m, e.target.value); });
  $('color').addEventListener('change', () => { if (sel.length) { snapshot(); commit(sel); } });
  $('hide').onchange = (e) => {
    if (!sel.length) return;
    snapshot();
    for (const m of sel) m.userData.part.hidden = e.target.checked;
    commit(sel); load(modelId, selIds());
  };
  $('reset').onclick = () => {
    const ids = sel.filter((m) => !isAdded(m.userData.part)).map((m) => m.userData.part.id);
    if (!ids.length) return;
    snapshot(); for (const id of ids) delete ov().parts[id];
    load(modelId, selIds());
  };
  $('del').onclick = () => deleteSelected();
  $('group').onclick = groupSelected;
  $('ungroup').onclick = ungroupSelected;
  $('dup').onclick = () => duplicate();
  $('copy').onclick = () => copySelected();
  $('paste').onclick = () => paste();
  $('mirror-copy').onclick = () => mirrorSelected(true);
  $('mirror-flip').onclick = () => mirrorSelected(false);
  $('add').onclick = () => {
    snapshot();
    const list = $('add-list').value, g = parts().find((m) => m.userData.part.list === list)?.parent || root;
    const target = g.worldToLocal(orbit.target.clone());
    const m = new THREE.Matrix4().compose(target, new THREE.Quaternion(), new THREE.Vector3(0.3, 0.3, 0.3));
    ov().added.push({ list, kind: $('add-kind').value, shape: $('add-shape').value, color: 0xff7043, m: m.toArray() });
    load(modelId, `${list}+${ov().added.length - 1}`);
  };
  $('undo').onclick = () => { if (!undo.length) return; redo.push(clone(edits)); edits = undo.pop(); load(modelId, selIds()); };
  $('redo').onclick = () => { if (!redo.length) return; undo.push(clone(edits)); edits = redo.pop(); load(modelId, selIds()); };
  $('revert').onclick = () => { if (!confirm('Drop every edit of this model?')) return; snapshot(); delete edits[modelId]; load(modelId); };
  $('save').onclick = save;
  $('export').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(edits, null, 1)], { type: 'application/json' }));
    a.download = 'model-overrides.json'; a.click();
  };
  // picking
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (e.button !== 0 || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || gizmo.dragging || gizmo.axis) return;
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects(parts().filter((m) => !m.userData.part.hidden), false)[0];
    pick(hit ? hit.object : null, e.ctrlKey || e.metaKey, e.altKey);
  });
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); $(e.shiftKey ? 'redo' : 'undo').click(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); $('redo').click(); }
    else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); save(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'g') { e.preventDefault(); if (e.shiftKey) ungroupSelected(); else groupSelected(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'c') { e.preventDefault(); copySelected(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'x') { e.preventDefault(); const n = sel.length; if (copySelected()) { deleteSelected(); status(`Cut ${n} part${n > 1 ? 's' : ''}. Ctrl+V pastes them back.`, 'ok'); } }
    else if ((e.ctrlKey || e.metaKey) && k === 'v') { e.preventDefault(); paste(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); duplicate(); }
    else if (e.ctrlKey || e.metaKey) return;
    else if (k === 'w') setMode('translate'); else if (k === 'e') setMode('rotate'); else if (k === 'r') setMode('scale');
    else if (k === 'q') $('space').click();
    else if (k === 'f' && sel.length) { const s = new THREE.Box3(); for (const m of sel) s.expandByObject(m); orbit.target.copy(s.getCenter(new THREE.Vector3())); }
    else if (k === 'm') mirrorSelected(!e.shiftKey);
    else if (k === 'delete' || k === 'backspace') deleteSelected();
    else if (k === 'escape') setSel([]);
  });
}
// ---- copy / paste / mirror ----
// Parts travel as "added" part specs with their matrix in model space (relative to the model's
// root), so a paste lands in the same place on the car even when its group sits elsewhere, and
// works across models. Boxes, cylinders and spheres become unit primitives scaled to size; any
// other shape is copied as `shape: 'part'`, which reuses one of its own list's parts (so it can
// only be pasted into the model and group it came from).
const PRIMS = { BoxGeometry: 'box', CylinderGeometry: 'cyl', SphereGeometry: 'sphere' };
const toRoot = (obj) => { root.updateMatrixWorld(true); return root.matrixWorld.clone().invert().multiply(obj.matrixWorld); };
const listParent = (list) => parts().find((m) => m.userData.part.list === list)?.parent || null;
let clip = (() => { try { return JSON.parse(sessionStorage.getItem('tt-edit-clip')); } catch { return null; } })();

/** A selected mesh as a copyable spec: { list, kind, color, shape, src?, m (model space) }. */
function specOf(mesh) {
  const p = mesh.userData.part, mat = mesh.matrix.clone();
  const out = { list: p.list, kind: p.kind, color: p.color };
  if (isAdded(p)) {
    const a = ov().added[p.added];
    out.shape = a.shape; if (a.shape === 'part') out.src = a.src;
  } else if (PRIMS[mesh.geometry.type]) {
    // bake the geometry's own size into the scale of a unit primitive
    const pp = mesh.geometry.parameters, shape = (out.shape = PRIMS[mesh.geometry.type]);
    const dims = shape === 'box' ? [pp.width, pp.height, pp.depth] : shape === 'cyl' ? [pp.radiusBottom * 2, pp.height, pp.radiusBottom * 2] : [pp.radius * 2, pp.radius * 2, pp.radius * 2];
    mat.multiply(new THREE.Matrix4().makeScale(...dims));
  } else { out.shape = 'part'; out.src = +p.id.split('#')[1]; }
  mesh.parent.updateMatrixWorld(true);
  out.m = toRoot(mesh.parent).multiply(mat).toArray();
  return out;
}

function copySelected() {
  if (!sel.length) return false;
  clip = { model: modelId, items: sel.map(specOf) };
  sessionStorage.setItem('tt-edit-clip', JSON.stringify(clip));
  status(`Copied ${sel.length} part${sel.length > 1 ? 's' : ''}. Ctrl+V pastes (here or in another model).`, 'ok');
  return true;
}

/**
 * Add parts from specs (matrices in model space), optionally transformed first (in model space).
 * Returns how many could not be placed.
 */
function addSpecs(items, fromModel, xf = null) {
  const lists = [...new Set(parts().map((m) => m.userData.part.list))], fresh = [];
  let skipped = 0;
  for (const it of items) {
    // same group if this model has it, else the first group (the body, for most models)
    const list = lists.includes(it.list) ? it.list : lists[0];
    if (it.shape === 'part' && (fromModel !== modelId || list !== it.list)) { skipped++; continue; }
    const parent = listParent(list) || root;
    const mRoot = new THREE.Matrix4().fromArray(it.m);
    if (xf) mRoot.premultiply(xf);
    const local = toRoot(parent).invert().multiply(mRoot);
    const a = { list, kind: it.kind, shape: it.shape, color: it.color, m: local.toArray().map((v) => Math.round(v * 1e5) / 1e5) };
    if (it.shape === 'part') a.src = it.src;
    ov().added.push(a);
    fresh.push(`${list}+${ov().added.length - 1}`);
  }
  if (fresh.length) load(modelId, fresh);
  return { placed: fresh.length, skipped };
}

function paste() {
  if (!clip?.items?.length) { status('Nothing copied yet: select parts and press Ctrl+C.', 'err'); return; }
  snapshot();
  const { placed, skipped } = addSpecs(clip.items, clip.model);
  if (!placed) { undo.pop(); status('Those parts are custom shapes: they can only be pasted into the model they came from.', 'err'); return; }
  status(`Pasted ${placed} part${placed > 1 ? 's' : ''} in place (move them with the gizmo).` + (skipped ? ` ${skipped} custom shape${skipped > 1 ? 's' : ''} only paste into ${clip.model}.` : ''), skipped ? 'err' : 'ok');
}

function duplicate() {
  if (!sel.length) return;
  snapshot();
  const { placed } = addSpecs(sel.map(specOf), modelId, new THREE.Matrix4().makeTranslation(0.15, 0, 0));
  status(`Duplicated ${placed} part${placed > 1 ? 's' : ''}.`, 'ok');
}

/** Model-space mirror for the chosen plane (+x is the model's left, +z its front). */
const mirrorMatrix = () => { const ax = $('mirror-axis').value; return new THREE.Matrix4().makeScale(ax === 'x' ? -1 : 1, ax === 'y' ? -1 : 1, ax === 'z' ? -1 : 1); };

/** Mirror the selection: as new parts on the other side (copy), or flip the parts themselves. */
function mirrorSelected(copy) {
  if (!sel.length) return;
  const S = mirrorMatrix(), plane = { x: 'left ↔ right', y: 'up ↔ down', z: 'front ↔ back' }[$('mirror-axis').value];
  snapshot();
  if (copy) {
    const { placed } = addSpecs(sel.map(specOf), modelId, S);
    status(`Mirrored ${placed} part${placed > 1 ? 's' : ''} (${plane}) as new parts.`, 'ok');
    return;
  }
  for (const m of sel) {
    const P = toRoot(m.parent);
    m.updateMatrix();
    P.clone().invert().multiply(S).multiply(P).multiply(m.matrix).decompose(m.position, m.quaternion, m.scale);
    m.updateMatrixWorld();
  }
  commit(sel);
  status(`Flipped ${sel.length} part${sel.length > 1 ? 's' : ''} (${plane}).`, 'ok');
}

function setMode(mode) { gizmo.setMode(mode); for (const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === mode); }
function deleteSelected() {
  if (!sel.length) return;
  snapshot();
  const added = [], keep = [];
  for (const m of sel) {
    const p = m.userData.part;
    if (isAdded(p)) added.push(p.added);
    else { p.hidden = true; store(m); keep.push(p.id); }
  }
  for (const i of added.sort((a, b) => b - a)) {
    ov().added.splice(i, 1);
    // added parts are numbered by their place in the list, so the ones after it move up one
    for (const g of groups()) g.ids = g.ids.flatMap((id) => {
      const [l, j] = id.split('+');
      return j === undefined || +j < i ? [id] : +j === i ? [] : [`${l}+${+j - 1}`];
    });
  }
  load(modelId, keep);   // ids of the code-built parts stay valid
}

async function save() {
  // drop empty entries
  for (const [k, o] of Object.entries(edits)) if (!Object.keys(o.parts || {}).length && !(o.added || []).length && !(o.groups || []).length) delete edits[k];
  try {
    const r = await fetch('/__editor/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(edits) });
    if (!r.ok) throw new Error(await r.text());
    const { www } = await r.json();
    status(www ? 'Saved ✓ to src/ and www/ (commit and push both; reload the game to see it)' : 'Saved to src/model-overrides.js ✓ (reload the game to see it)', 'ok');
  } catch (e) { status('Could not save: ' + e.message + ' (Download JSON instead)', 'err'); }
}

if (openGate()) start();
