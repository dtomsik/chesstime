(() => {
  const STORAGE_KEY = 'chesstime';
  const LOW_MS = 10_000;
  // [minutes, bonus seconds]
  const PRESETS = [[1, 0], [2, 1], [3, 2], [5, 0], [5, 3], [10, 0], [10, 5], [15, 10], [25, 10], [30, 0], [60, 30], [90, 30]];
  const MODE_HELP = {
    increment: 'The bonus is added to your clock after every move.',
    delay: 'Your clock waits this long each move before it starts counting down.',
    bronstein: 'After each move you get back the time you used, up to the bonus.',
  };

  const $ = (id) => document.getElementById(id);
  const root = document.querySelector('.clock');
  const sides = [...document.querySelectorAll('.side')].map((el) => ({
    el,
    player: el.querySelector('.player'),
    time: el.querySelector('.time'),
    note: el.querySelector('.note'),
  }));
  const dialog = $('dialog');

  // --- State, kept across reloads ---

  let clock = new ChessClock({ baseMs: 300_000, bonusMs: 3000 });
  let sound = true;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved) {
      sound = saved.sound !== false;
      clock = ChessClock.load(saved.clock);
    }
  } catch { /* storage blocked or unreadable: keep the defaults */ }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ sound, clock: clock.save(Date.now()) }));
    } catch { /* storage blocked: the clock still works */ }
  }

  // --- Sound ---

  let audio;
  function unlockAudio() {
    if (!sound || !window.AudioContext) return;
    audio ??= new AudioContext();
    if (audio.state !== 'running') audio.resume().catch(() => {});
  }

  function beep(frequency, seconds, volume = 0.2) {
    if (!sound || audio?.state !== 'running') return;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + seconds);
  }

  // --- Keep the screen on while a clock runs ---

  let wakeLock = null;
  let wakePending = false;
  async function syncWakeLock() {
    if (!navigator.wakeLock || wakePending) return;
    const wanted = () => clock.status === 'running' && !document.hidden;
    wakePending = true;
    try {
      if (wanted() && (!wakeLock || wakeLock.released)) wakeLock = await navigator.wakeLock.request('screen');
      if (!wanted() && wakeLock) {
        await wakeLock.release();
        wakeLock = null;
      }
    } catch { /* refused, e.g. low battery */ }
    wakePending = false;
  }

  // --- Drawing ---

  const colour = (side) => (side === clock.first ? 'White' : 'Black');
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  function note(side, now) {
    if (clock.status === 'ready') return 'Tap to start your opponent';
    if (clock.status === 'flagged' && side === clock.active) return 'Out of time';
    if (side === clock.active) {
      if (clock.status === 'paused') return 'Paused';
      const wait = clock.delayLeft(now);
      if (wait > 0) return `Delay ${Math.ceil(wait / 1000)}`;
    }
    const n = clock.moves[side];
    return `${n} ${n === 1 ? 'move' : 'moves'}`;
  }

  function render(now = Date.now()) {
    const { status } = clock;
    root.classList.toggle('paused', status === 'paused');
    sides.forEach(({ el, player, time, note: noteEl }, side) => {
      const left = clock.remaining(side, now);
      const active = side === clock.active;
      setText(player, status === 'ready' ? '' : colour(side));
      setText(time, formatTime(left));
      setText(noteEl, note(side, now));
      el.classList.toggle('active', active);
      el.classList.toggle('low', active && left <= LOW_MS);
      el.classList.toggle('lost', active && status === 'flagged');
    });
    setText($('pause'), status === 'paused' ? 'Resume' : 'Pause');
    $('pause').disabled = status === 'ready' || status === 'flagged';
    // Pause first, so a stray tap cannot wipe a running game.
    $('reset').disabled = status === 'ready' || status === 'running';
    setText($('sound'), sound ? 'Sound on' : 'Sound off');
  }

  // --- Running ---

  let timer = null;
  let warned = [false, false]; // low-time beep given

  function step() {
    const now = Date.now();
    if (clock.tick(now)) {
      changed();
      return;
    }
    const side = clock.active;
    if (!warned[side] && clock.remaining(side, now) <= LOW_MS) {
      warned[side] = true;
      beep(880, 0.25);
    }
    render(now);
  }

  // Call after anything that changes the clock's status or turn.
  function changed() {
    const running = clock.status === 'running';
    if (running && timer === null) timer = setInterval(step, 50);
    if (!running && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    if (clock.status === 'flagged') {
      beep(330, 1.2, 0.4);
      setText($('announce'), `${colour(clock.active)} is out of time`);
    } else {
      setText($('announce'), clock.status === 'paused' ? 'Clock paused' : '');
    }
    render();
    save();
    syncWakeLock();
  }

  function press(side) {
    const before = clock.status;
    const counted = clock.press(side, Date.now());
    if (counted) beep(side ? 520 : 440, 0.06);
    // A late press can also end the game by dropping the flag.
    if (counted || clock.status !== before) changed();
  }

  // Ends the current turn whichever player it is; used for the keyboard.
  const pressCurrent = (fallback) => press(clock.status === 'running' ? clock.active : fallback);

  function togglePause() {
    if (clock.status === 'paused') clock.resume(Date.now());
    else clock.pause(Date.now());
    changed();
  }

  function newGame(config = clock.config) {
    clock = new ChessClock(config);
    // Do not warn at once in games that start under the low-time mark.
    warned = Array(2).fill(clock.config.baseMs <= LOW_MS);
    changed();
  }

  // --- Input ---

  let lastPointer = -Infinity;
  sides.forEach(({ el }, side) => {
    // pointerdown rather than click: no wait for the finger to lift, and both
    // players can touch the screen at the same time.
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      lastPointer = e.timeStamp;
      press(side);
    });
    // Keyboard and assistive technology only send click.
    el.addEventListener('click', (e) => {
      if (e.detail > 0) el.blur(); // so Space goes to the player to move
      else if (e.timeStamp - lastPointer > 700) pressCurrent(side);
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  document.addEventListener('keydown', (e) => {
    if (e.repeat && e.code === 'Space') {
      if (!dialog.open) e.preventDefault(); // holding the key is one press
      return;
    }
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || dialog.open) return;
    if (e.code === 'Space' && !e.target.closest('button')) {
      e.preventDefault();
      pressCurrent(1);
    } else if (e.key.toLowerCase() === 'p' && !$('pause').disabled) {
      togglePause();
    }
  });

  // Browsers only allow sound after a tap or key press.
  for (const type of ['pointerdown', 'pointerup', 'keydown']) {
    document.addEventListener(type, unlockAudio, { capture: true });
  }

  $('pause').addEventListener('click', togglePause);
  $('reset').addEventListener('click', () => newGame());
  $('sound').addEventListener('click', () => {
    sound = !sound;
    unlockAudio();
    render();
    save();
  });
  // After a mouse or touch click, hand Space back to the clock.
  document.querySelector('.bar').addEventListener('click', (e) => {
    if (e.detail > 0) document.activeElement?.blur();
  });

  // --- Time control dialog ---

  const fields = { minutes: $('minutes'), seconds: $('seconds'), bonus: $('bonus'), mode: $('mode') };

  const presetButtons = PRESETS.map(([minutes, bonus]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${minutes}+${bonus}`;
    button.setAttribute('aria-label', `${minutes} min, ${bonus} s bonus`);
    button.addEventListener('click', () => {
      fields.minutes.value = minutes;
      fields.seconds.value = 0;
      fields.bonus.value = bonus;
      syncDialog();
    });
    $('presets').append(button);
    return button;
  });

  function syncDialog() {
    const minutes = Number(fields.minutes.value);
    const seconds = Number(fields.seconds.value);
    const bonus = Number(fields.bonus.value);
    PRESETS.forEach(([m, b], i) => {
      presetButtons[i].setAttribute('aria-pressed', String(m === minutes && seconds === 0 && b === bonus));
    });
    setText($('mode-help'), MODE_HELP[fields.mode.value]);
    fields.seconds.setCustomValidity(minutes + seconds > 0 ? '' : 'Set at least one second.');
  }

  $('settings').addEventListener('click', () => {
    if (clock.status === 'running') togglePause();
    const { baseMs, bonusMs, mode } = clock.config;
    fields.minutes.value = Math.floor(baseMs / 60_000);
    fields.seconds.value = (baseMs % 60_000) / 1000;
    fields.bonus.value = bonusMs / 1000;
    fields.mode.value = mode;
    syncDialog();
    dialog.showModal();
  });

  $('form').addEventListener('input', syncDialog);
  $('form').addEventListener('submit', () => {
    newGame({
      baseMs: (Number(fields.minutes.value) * 60 + Number(fields.seconds.value)) * 1000,
      bonusMs: Number(fields.bonus.value) * 1000,
      mode: fields.mode.value,
    });
  });
  $('cancel').addEventListener('click', () => dialog.close());

  // --- Page lifecycle ---

  document.addEventListener('visibilitychange', () => {
    save();
    syncWakeLock();
  });
  window.addEventListener('pagehide', save);

  render();
})();
