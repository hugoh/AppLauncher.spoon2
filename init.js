// @ts-check
const { name } = require("./spoon.json");
const { createLog, createMenuBarItem } = require("./lib/vendor/hs2-kit.js");

// Seconds to wait after launching an app before activating it.
const LAUNCH_SETTLE_DELAY = 1;

const { info, warn } = createLog(name);

/**
 * @callback Action
 * @returns {unknown} a Promise if the work goes on after the function returns
 */

/**
 * @typedef {object} Mapping
 * @property {string} key the key
 * @property {string} [bundleID] the app to focus, launching it if needed
 * @property {boolean} [forceOpen] always go through `hs.application.launchOrFocus`
 * @property {boolean} [raiseWindows] also raise each of the app's windows
 * @property {string} [open] a file, folder or URL passed to `/usr/bin/open`
 * @property {Action} [func] a function to call
 * @property {string} [label] name used in logs and alerts
 */

/**
 * @typedef {object} Bound
 * @property {string} chord such as `ctrl+alt+s`
 * @property {HSHotkey} hotkey
 */

/**
 * @callback Release
 * @returns {void}
 */

/** @type {Bound[]} */
const hotkeys = [];
let started = false;

/** @type {Set<Release>} one per action still running */
const inFlight = new Set();
/** @type {Set<HSTimer>} waits for a launched app to settle */
const settling = new Set();
const indicator = createMenuBarItem(name, (item) => {
  item.title = "●";
});
/** @type {HSTimer | null} */
let indicatorTimer = null;

function showIndicator() {
  indicatorTimer = null;
  indicator.show();
}

function hideIndicator() {
  indicatorTimer?.stop();
  indicatorTimer = null;
  indicator.hide();
}

/**
 * Counts an action as running until the returned function is called, or until
 * actionTimeout. Calling it more than once has no further effect.
 * @param {string} chord
 * @param {string} label
 */
function track(chord, label) {
  const { indicatorDelay, actionTimeout } = AppLauncher;
  /** @type {HSTimer | null} */
  let timeout = null;
  const release = () => {
    if (!inFlight.delete(release)) return;
    timeout?.stop();
    if (inFlight.size === 0) hideIndicator();
  };
  inFlight.add(release);
  if (indicatorDelay !== false && !indicator.visible && !indicatorTimer) {
    indicatorTimer = hs.timer.doAfter(indicatorDelay, showIndicator);
  }
  if (actionTimeout !== false) {
    timeout = hs.timer.doAfter(actionTimeout, () => {
      warn(
        `Key ${chord} (${label}) still running after ${actionTimeout} s; no longer tracked`,
      );
      release();
    });
  }
  return release;
}

/** @param {Mapping} mapping */
const mappingName = ({ label, bundleID, open }) =>
  label ?? bundleID ?? open ?? "function";

/**
 * @param {HSApplication} app
 * @param {boolean | undefined} raiseWindows
 */
function focus(app, raiseWindows) {
  app.activate(true);
  if (raiseWindows) for (const window of app.allWindows) window.raise();
}

/** @param {string} bundleID */
async function launchOrFocus(bundleID) {
  const launched = await hs.application.launchOrFocus(bundleID);
  if (!launched) warn(`Could not launch ${bundleID}`);
  return launched;
}

/** @param {string} bundleID */
async function launchThenFocus(bundleID, raiseWindows = false) {
  if (!(await launchOrFocus(bundleID))) return;
  await new Promise((resolve) => {
    const wait = hs.timer.doAfter(LAUNCH_SETTLE_DELAY, () => {
      settling.delete(wait);
      resolve(undefined);
    });
    settling.add(wait);
  });
  const app = hs.application.matchingBundleID(bundleID);
  if (app) focus(app, raiseWindows);
}

/**
 * @param {string} bundleID
 * @param {Mapping} mapping
 */
function openApp(bundleID, { forceOpen, raiseWindows }) {
  if (forceOpen) return launchOrFocus(bundleID);
  const app = hs.application.matchingBundleID(bundleID);
  if (!app) return launchThenFocus(bundleID, raiseWindows);
  // Activating a running app doesn't reopen a window; launchOrFocus does.
  if (!app.mainWindow) return launchOrFocus(bundleID);
  return focus(app, raiseWindows);
}

/** @param {string} target */
const openTarget = (target) =>
  new Promise((resolve, reject) => {
    hs.task
      .create(
        "/usr/bin/open",
        [target],
        (exitCode, reason) => {
          if (exitCode === 0) resolve(undefined);
          else reject(new Error(`open exited with ${exitCode} (${reason})`));
        },
        null,
        null,
      )
      .start();
  });

/** @param {Mapping} mapping */
function perform(mapping) {
  const { func, open, bundleID } = mapping;
  if (func) return func();
  if (open) return openTarget(open);
  if (bundleID) return openApp(bundleID, mapping);
}

/**
 * @param {Mapping} mapping
 * @param {string} chord
 */
function launch(mapping, chord) {
  const label = mappingName(mapping);
  info(`Key ${chord} received: ${label}`);
  const received = hs.timer.absoluteTime();
  const finished = () => {
    const elapsed = (hs.timer.absoluteTime() - received) / 1e9;
    const threshold = AppLauncher.logElapsedAbove;
    if (threshold !== false && elapsed >= threshold) {
      info(`Key ${chord} done in ${Math.round(elapsed * 1000)} ms`);
    }
  };

  const result = /** @type {any} */ (perform(mapping));
  if (typeof result?.then !== "function") return finished();

  const release = track(chord, label);
  const done = () => {
    release();
    finished();
  };
  result.then(done, (/** @type {unknown} */ error) => {
    done();
    warn(`Key ${chord} failed: ${error}`);
  });
}

/** @param {Bound} bound */
function enable({ chord, hotkey }) {
  if (!hotkey.enable()) warn(`Could not enable a hotkey: ${chord}`);
}

/**
 * Hotkeys that launch or focus apps, open files or URLs, or run functions.
 *
 * An action that is still running after a short delay (an app launching, `open`
 * running, or a `func` whose Promise is pending) shows a `●` in the menu bar until
 * it finishes. Each press logs when the key was received and how long the action
 * took.
 * @namespace AppLauncher
 */
const AppLauncher = {
  /** Show an alert with the mapping's name on each press; read by `registerMappings()`. */
  notify: false,
  /**
   * Seconds an action may run before the `●` appears; `false` never shows it.
   * @type {number | false}
   */
  indicatorDelay: 0.2,
  /**
   * Seconds before an unfinished action stops counting as running; `false` waits forever.
   * @type {number | false}
   */
  actionTimeout: 5,
  /**
   * Seconds an action must take for its time to be logged; `0` always, `false` never.
   * @type {number | false}
   */
  logElapsedAbove: 0.1,

  /**
   * Adds a hotkey for each mapping. The hotkeys work between `start()` and `stop()`.
   * Each mapping needs a `bundleID`, `open` or `func`.
   * @param {string[]} mods modifiers shared by the mappings, such as `["ctrl", "alt", "cmd"]`
   * @param {Mapping[]} mappings
   */
  registerMappings(mods, mappings) {
    for (const mapping of mappings) {
      const { key, bundleID, open, func } = mapping;
      if (!(bundleID || open || func)) {
        throw new Error(
          `${name}: mapping for key "${key}" needs bundleID, open or func`,
        );
      }
      const chord = [...mods, key].join("+");
      if (hotkeys.some((bound) => bound.chord === chord)) {
        warn(`Key ${chord} is mapped more than once`);
      }
      const hotkey = hs.hotkey.create(
        mods,
        key,
        () => launch(mapping, chord),
        null,
        null,
      );
      if (!hotkey) throw new Error(`${name}: cannot create ${chord}`);
      if (AppLauncher.notify) hotkey.message = mappingName(mapping);
      hotkeys.push({ chord, hotkey });
      if (started) enable({ chord, hotkey });
    }
    return AppLauncher;
  },

  /** Enables the hotkeys. */
  start() {
    if (started) return AppLauncher;
    started = true;
    indicator.item();
    hotkeys.forEach(enable);
    return AppLauncher;
  },

  /** Disables the hotkeys and stops tracking running actions. */
  stop() {
    started = false;
    for (const { hotkey } of hotkeys) hotkey.disable();
    for (const release of inFlight) release();
    indicator.destroy();
    for (const wait of settling) wait.stop();
    settling.clear();
    return AppLauncher;
  },
};

module.exports = AppLauncher;
