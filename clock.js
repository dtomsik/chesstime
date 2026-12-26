// Chess clock logic. No DOM and no timers: every method takes the current time
// in milliseconds, so accuracy never depends on how often the screen redraws.
//
// Loaded as a classic script (not a module) so index.html works from file://.
(() => {
  // increment: bonus is added after each move (Fischer)
  // delay:     the clock waits before it starts counting down
  // bronstein: time used is given back after the move, up to the bonus
  const MODES = ['increment', 'delay', 'bronstein'];
  const STATUSES = ['ready', 'running', 'paused', 'flagged'];

  class ChessClock {
    // baseMs: starting time per player; bonusMs: increment or delay per move
    constructor({ baseMs, bonusMs = 0, mode = 'increment' }) {
      if (!(Number.isFinite(baseMs) && baseMs > 0)) throw new RangeError('baseMs must be positive');
      if (!(Number.isFinite(bonusMs) && bonusMs >= 0)) throw new RangeError('bonusMs must not be negative');
      if (!MODES.includes(mode)) throw new RangeError(`unknown mode: ${mode}`);
      this.config = { baseMs, bonusMs, mode };
      this.reset();
    }

    reset() {
      this.status = 'ready';
      this.active = null; // side whose turn it is: 0 or 1
      this.first = null; // side that moved first, i.e. White
      this.moves = [0, 0];
      this.banked = [this.config.baseMs, this.config.baseMs]; // time at start of turn
      this.turnUsed = 0; // time spent this turn before the latest resume
      this.resumedAt = null;
    }

    elapsed(now) {
      const live = this.status === 'running' ? Math.max(0, now - this.resumedAt) : 0;
      return this.turnUsed + live;
    }

    remaining(side, now) {
      if (side !== this.active) return this.banked[side];
      const wait = this.config.mode === 'delay' ? this.config.bonusMs : 0;
      const used = Math.max(0, this.elapsed(now) - wait);
      return Math.max(0, this.banked[side] - used);
    }

    // Delay still left before the active clock starts counting down.
    delayLeft(now) {
      if (this.config.mode !== 'delay' || this.active === null) return 0;
      return Math.max(0, this.config.bonusMs - this.elapsed(now));
    }

    // Flags the active player if their time is up. Returns true when it does.
    tick(now) {
      if (this.status !== 'running' || this.remaining(this.active, now) > 0) return false;
      this.banked[this.active] = 0;
      this.turnUsed = 0;
      this.resumedAt = null;
      this.status = 'flagged';
      return true;
    }

    // A player hits their own side: their turn ends and the opponent's begins.
    // Returns true if the press counted.
    press(side, now) {
      if (this.status === 'ready') {
        this.first = 1 - side;
      } else {
        if (this.status !== 'running' || side !== this.active) return false;
        if (this.tick(now)) return false;
        let left = this.remaining(side, now);
        const { mode, bonusMs } = this.config;
        if (mode === 'increment') left += bonusMs;
        if (mode === 'bronstein') left += Math.min(this.elapsed(now), bonusMs);
        this.banked[side] = left;
        this.moves[side] += 1;
      }
      this.status = 'running';
      this.active = 1 - side;
      this.turnUsed = 0;
      this.resumedAt = now;
      return true;
    }

    pause(now) {
      if (this.status !== 'running' || this.tick(now)) return false;
      this.turnUsed = this.elapsed(now);
      this.resumedAt = null;
      this.status = 'paused';
      return true;
    }

    resume(now) {
      if (this.status !== 'paused') return false;
      this.resumedAt = now;
      this.status = 'running';
      return true;
    }

    // Plain-data snapshot. A running game is stored as paused at `now`.
    save(now) {
      return {
        config: { ...this.config },
        status: this.status === 'running' ? 'paused' : this.status,
        active: this.active,
        first: this.first,
        moves: [...this.moves],
        banked: [...this.banked],
        turnUsed: this.elapsed(now),
      };
    }

    // Throws if the snapshot is not usable.
    static load(data) {
      const clock = new ChessClock(data.config);
      const pair = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n) && n >= 0);
      const started = data.status !== 'ready';
      const side = (v) => (started ? v === 0 || v === 1 : v === null);
      const valid = STATUSES.includes(data.status) && data.status !== 'running'
        && side(data.active) && side(data.first)
        && pair(data.moves) && pair(data.banked)
        && Number.isFinite(data.turnUsed) && data.turnUsed >= 0;
      if (!valid) throw new TypeError('invalid saved clock');
      clock.status = data.status;
      clock.active = data.active;
      clock.first = data.first;
      clock.moves = [...data.moves];
      clock.banked = [...data.banked];
      clock.turnUsed = data.turnUsed;
      return clock;
    }
  }

  // Rounds up, so a clock only ever reads zero once the flag has fallen.
  function formatTime(ms) {
    const pad = (n) => String(n).padStart(2, '0');
    if (ms < 20_000) {
      const tenths = Math.ceil(ms / 100);
      return `0:${pad(Math.floor(tenths / 10))}.${tenths % 10}`;
    }
    const total = Math.ceil(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor(total / 60) % 60;
    const s = total % 60;
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }

  Object.assign(globalThis, { ChessClock, formatTime });
})();
