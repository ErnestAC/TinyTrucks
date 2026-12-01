// Input: keyboard, text fields, gamepad mapping/dead zones, generic joystick, touch.
module.exports = ({ test }) => {
  test('typing in text fields never drives the car or triggers menu actions', async ({ openGame, assert }) => {
    const page = await openGame({ storage: { car: 0 } });
    await page.click('#btn-mp');
    await page.fill('#mp-name', 'Ab'); // field has a maxlength, so start short
    await page.click('#mp-name');
    await page.keyboard.type(' wasd RC Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    const r = await page.evaluate(() => ({ keys: [...window.__game.input.keys], name: document.getElementById('mp-name').value, mode: window.__game.S.mode, car: window.__game.S.carIdx }));
    assert.deepEqual(r.keys, [], 'keys leaked into the game: ' + r.keys);
    assert.ok(r.name.includes('wasd RC'), 'the text actually reached the field: ' + r.name);
    assert.equal(r.mode, 'mp');
    assert.equal(r.car, 0);
  });

  test('keyboard drives: throttle, brake, ramped steering, handbrake', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(async () => {
      const I = window.__game.input;
      const down = (code) => dispatchEvent(new KeyboardEvent('keydown', { code, key: code }));
      const up = (code) => dispatchEvent(new KeyboardEvent('keyup', { code, key: code }));
      down('KeyW'); down('KeyD'); down('Space');
      I.poll(0.05); const early = I.steer;
      for (let k = 0; k < 10; k++) I.poll(0.05);
      const s = { throttle: I.throttle, steerEarly: early, steerLater: I.steer, handbrake: I.handbrake };
      up('KeyW'); up('KeyD'); up('Space'); down('KeyS'); I.poll(0.05);
      s.brake = I.brake; up('KeyS');
      return s;
    });
    assert.equal(r.throttle, 1);
    assert.ok(r.steerEarly > 0 && r.steerEarly < 0.5, 'steering ramps in (not instant) on keyboard');
    assert.equal(r.steerLater, 1);
    assert.equal(r.handbrake, true);
    assert.equal(r.brake, 1);
  });

  test('gamepad: triggers are analog, stick dead zones ignore drift, buttons map to actions', async ({ openGame, assert }) => {
    const page = await openGame({ gamepad: true });
    const r = await page.evaluate(() => {
      const I = window.__game.input, pad = window.__pad, out = {};
      const reset = () => { pad.axes = [0, 0, 0, 0]; pad.buttons.forEach((b, i) => (pad.buttons[i] = { pressed: false, value: 0 })); I.poll(0.016); I.consume(); };
      reset(); pad.buttons[7] = { pressed: true, value: 0.5 }; I.poll(0.016); out.halfThrottle = I.throttle;
      reset(); pad.buttons[6] = { pressed: true, value: 1 }; I.poll(0.016); out.brake = I.brake;
      reset(); pad.axes[0] = 0.08; I.poll(0.016); out.tinySteer = I.steer;                     // stick drift
      reset(); pad.axes[0] = -1; pad.axes[1] = 0.4; I.poll(0.016); out.steerWithDrift = [I.steer, I.brake]; // real Xbox pad case
      reset(); pad.axes[1] = -1; I.poll(0.016); out.stickThrottle = I.throttle;
      reset(); pad.buttons[0] = { pressed: true, value: 1 }; I.poll(0.016); out.handbrake = I.handbrake; out.ev = I.consume();
      reset(); pad.buttons[3] = { pressed: true, value: 1 }; I.poll(0.016); out.y = I.consume();
      reset(); pad.buttons[9] = { pressed: true, value: 1 }; I.poll(0.016); out.start = I.consume();
      return out;
    });
    assert.equal(r.halfThrottle, 0.5);
    assert.equal(r.brake, 1);
    assert.equal(r.tinySteer, 0, 'small stick drift is ignored');
    assert.deepEqual(r.steerWithDrift, [-1, 0], 'steering with a slightly-down stick adds no brake');
    assert.equal(r.stickThrottle, 1);
    assert.equal(r.handbrake, true);
    assert.ok(r.ev.includes('confirm'));
    assert.ok(r.y.includes('camera'));
    assert.ok(r.start.includes('pause'));
  });

  test('generic joystick (non-standard mapping): X steers, Y drives', async ({ openGame, assert }) => {
    const page = await openGame({ gamepad: true });
    const r = await page.evaluate(() => {
      const I = window.__game.input, pad = window.__pad;
      pad.mapping = '';
      pad.axes = [0.9, -1, 0, 0];
      I.poll(0.016);
      return { steer: I.steer, throttle: I.throttle };
    });
    assert.ok(r.steer > 0.85);
    assert.equal(r.throttle, 1);
  });

  test('touch: on-screen stick steers and pedals drive on touch devices', async ({ openGame, assert }) => {
    const page = await openGame({ viewport: { width: 853, height: 384 }, touch: true, mobile: true });
    await page.click('#btn-start');
    await page.waitForFunction(() => !document.getElementById('touch').classList.contains('hidden'));
    const box = await page.locator('#stick').boundingBox();
    const gas = await page.locator('[data-touch="gas"]').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const pt = (x, y, id) => ({ x, y, id });
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2, gx = gas.x + gas.width / 2, gy = gas.y + gas.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(cx, cy, 1)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(cx, cy, 1), pt(gx, gy, 2)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(cx - box.width / 2, cy, 1), pt(gx, gy, 2)] });
    const held = await page.evaluate(() => { window.__game.input.poll(0.016); return { steer: window.__game.input.steer, throttle: window.__game.input.throttle }; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const released = await page.evaluate(() => { window.__game.input.poll(0.016); return { steer: window.__game.input.steer, throttle: window.__game.input.throttle }; });
    assert.ok(held.steer < -0.8, `stick left gives full left steer (${held.steer})`);
    assert.equal(held.throttle, 1);
    assert.deepEqual(released, { steer: 0, throttle: 0 });
  });
};
