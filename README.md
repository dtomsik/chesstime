# Chess Time

A two-player chess clock in plain HTML, CSS and JavaScript. No dependencies, no build step.

Open `index.html` in a browser, or serve the folder to use it from a phone:

    python3 -m http.server 8000

## Use

- Tap your own side when you finish a move. The first tap starts the opponent, who is White.
- **Time** sets presets or a custom time with increment, delay or Bronstein bonus.
- Keyboard: `Space` ends the current turn, `P` pauses and resumes.
- A game in progress survives a reload and comes back paused.

The screen stays awake during a game only over HTTPS or on localhost (a browser rule).

## Code

- `clock.js`: timing rules, no DOM
- `app.js`: drawing, input, sound, storage
- `clock.test.mjs`: tests, run with `node --test`
