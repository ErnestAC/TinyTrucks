// Multiplayer end to end: three isolated players over a local PeerJS broker (offline, no STUN/TURN).
module.exports = ({ test }) => {
  test('lobby, ride recolouring, chat safety, presets, ready gating, race sync, results, leaving', async ({ openGame, mpQuery, assert, until, wait, noErrors }) => {
    const mk = (name, car) => openGame({ viewport: { width: 400, height: 240 }, query: mpQuery(), storage: { mpName: name, car } });
    const A = await mk('Ana', 0), B = await mk('Bea', 0), C = await mk('<b>Cy</b>', 2);
    const P = [A, B, C];
    const lobby = (p) => p.evaluate(() => window.__game.mp?.lobby && JSON.parse(JSON.stringify(window.__game.mp.lobby)));
    for (const p of P) await p.click('#btn-mp');

    // create + join (codes are case-insensitive)
    await A.click('#mp-create');
    await until(() => A.evaluate(() => !!window.__game.mp?.lobby), 30000, 'lobby created');
    const code = await A.evaluate(() => window.__game.mp.net.code);
    assert.match(code, /^[A-Z2-9]{5}$/);
    for (const p of [B, C]) { await p.fill('#mp-code', code.toLowerCase()); await p.click('#mp-join'); }
    await until(async () => (await lobby(A))?.players.length === 3 && (await lobby(C))?.players.length === 3, 30000, 'everyone joined');

    // duplicate ride is repainted; switching rides restores stock paint
    let L = await lobby(B);
    assert.equal(L.players[0].vehicle, L.players[1].vehicle);
    assert.equal(L.players[0].color, null);
    assert.notEqual(L.players[1].color, null, 'second player on the same ride is repainted');
    assert.match(await B.textContent('#mp-ride-note'), /Ana picked this ride first/);
    await B.evaluate(() => window.__game.mp.pick(4));
    await until(async () => (await lobby(A)).players[1].vehicle === 4, 10000, 'pick synced');
    assert.equal((await lobby(A)).players[1].color, null);
    await B.evaluate(() => window.__game.mp.pick(0));
    await until(async () => (await lobby(C)).players[1].vehicle === 0, 10000, 'pick synced back');

    // chat: delivered to everyone, HTML never rendered
    await A.fill('#mp-chat-input', 'hi <img src=x onerror=alert(1)>');
    await A.press('#mp-chat-input', 'Enter');
    await until(() => C.evaluate(() => document.getElementById('mp-chat').textContent.includes('<img src=x')), 10000, 'chat delivered');
    assert.equal(await C.evaluate(() => document.querySelectorAll('#mp-chat img, #mp-players b:not(.you):not(.host):not(.ready):not(.racing)').length), 0);
    assert.ok((await A.textContent('#mp-players')).includes('<b>Cy</b>'), 'names are shown literally');

    // preset race chosen by the host only
    await A.selectOption('#mp-race', '7:3');
    await until(async () => { const l = await lobby(B); return l.race.track === 7 && l.race.laps === 3; }, 10000, 'preset synced');
    assert.equal(await B.evaluate(() => document.getElementById('mp-race').disabled), true);

    // start only when everyone is ready
    assert.equal(await A.evaluate(() => document.getElementById('mp-start').disabled), true);
    await B.click('#mp-ready'); await C.click('#mp-ready');
    await until(() => A.evaluate(() => !document.getElementById('mp-start').disabled), 10000, 'start enabled');
    await A.click('#mp-start');
    await until(async () => { for (const p of P) if (!['countdown', 'race'].includes(await p.evaluate(() => window.__game.S.mode))) return false; return true; }, 15000, 'race started everywhere');
    for (const p of P) {
      const cars = await p.evaluate(() => window.__game.S.cars.map((c) => c.remote));
      assert.deepEqual(cars.filter((r) => !r).length, 1, 'exactly one local car per player');
      assert.equal(cars.length, 3);
    }

    // race on autopilot; states flow to everyone
    for (const p of P) await p.evaluate(() => { const G = window.__game; G.sim(0); window.__drive = setInterval(() => { if (G.S.mode === 'race') G.sim(0.1); }, 100); });
    await wait(5000);
    for (const p of P) {
      const r = await p.evaluate(() => window.__game.S.cars.filter((c) => c.remote).map((c) => ({ snaps: c.net.buf.length, progress: c.progress })));
      for (const c of r) { assert.ok(c.snaps >= 3, 'remote car receives state updates'); assert.ok(c.progress > 20, 'remote car moves'); }
    }
    await until(async () => { for (const p of P) if ((await p.evaluate(() => window.__game.S.mode)) !== 'results') return false; return true; }, 400000, 'everyone at results');
    await wait(1500);
    const rows = (p) => p.evaluate(() => [...document.querySelectorAll('#results-table tr')].slice(1).map((tr) => [...tr.children].slice(0, 4).map((c) => c.textContent).join(' ')).join(' | '));
    const ra = await rows(A);
    assert.equal(await rows(B), ra, 'B sees the same results as A');
    assert.equal(await rows(C), ra, 'C sees the same results as A');
    assert.equal(ra.split(' | ').length, 3);

    // a player returning to the lobby keeps their result on everyone else's screen
    await B.evaluate(() => { clearInterval(window.__drive); document.querySelector('#results [data-action=lobby]').click(); });
    await wait(2000);
    assert.equal(await rows(A), ra, "B's result stays on A's results screen");
    for (const p of [A, C]) await p.evaluate(() => { clearInterval(window.__drive); document.querySelector('#results [data-action=lobby]').click(); });
    await until(async () => (await lobby(A)).players.every((p) => p.status === 'lobby'), 15000, 'all back in lobby');

    // leaving
    await C.click('#mp-leave');
    await until(async () => (await lobby(B)).players.length === 2, 15000, 'C removed');
    assert.match(await B.evaluate(() => [...document.querySelectorAll('#mp-chat > div')].pop().textContent), /left$/);
    await A.click('#mp-leave');
    await until(async () => !(await lobby(B)), 15000, 'B notices the host left');
    assert.match(await B.textContent('#mp-status'), /host closed the lobby/i);
    for (const [p, n] of [[A, 'A'], [B, 'B'], [C, 'C']]) noErrors(p, n);
  }, { timeout: 900000 });

  test('joining a code that does not exist fails with a clear message', async ({ openGame, mpQuery, assert, until }) => {
    const p = await openGame({ query: mpQuery() });
    await p.click('#btn-mp');
    await p.fill('#mp-code', 'ZZZZZ');
    await p.click('#mp-join');
    await until(async () => (await p.textContent('#mp-status')).length > 0 && !(await p.textContent('#mp-status')).includes('Connecting'), 30000, 'an error message');
    assert.match(await p.textContent('#mp-status'), /no lobby|didn't answer/i);
  });

  test('single-player makes no network requests', async ({ openGame, assert, baseURL }) => {
    const p = await openGame();
    const ext = [];
    p.on('request', (r) => { if (!r.url().startsWith(baseURL) && !r.url().startsWith('data:')) ext.push(r.url()); });
    await p.reload(); // capture everything requested while booting too
    await p.waitForFunction(() => window.__game);
    await p.click('#btn-start');
    await p.evaluate(() => window.__game.sim(3));
    assert.deepEqual(ext, []);
  });
};
