const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createHs, loadSpoon } = require("hs2-mock");

const HYPER = ["ctrl", "alt", "cmd"];
const SLACK = "com.example.slack";

const shown = (ctl) =>
  ctl.menubarItems.filter((r) => !r.destroyed && r.visible);

function setup(t) {
  const { hs, ctl } = createHs();
  const logs = [];
  const warnings = [];
  t.mock.method(console, "info", (...args) => logs.push(args.join(" ")));
  t.mock.method(console, "warn", (...args) => warnings.push(args.join(" ")));
  const spoon = loadSpoon(path.join(__dirname, ".."), hs);
  t.after(() => spoon.stop());
  spoon.start();

  const register = (...mappings) => spoon.registerMappings(HYPER, mappings);
  const press = async (key) => {
    ctl.hotkeys.findLast((h) => h.key === key).onPressed();
    await ctl.flush();
  };
  const indicatorShown = () => shown(ctl).some((r) => r.item.title === "●");
  const addSlack = (windows = 1) => {
    const allWindows = Array.from({ length: windows }, () =>
      ctl.window(ctl.element({ role: "AXWindow" })),
    );
    return ctl.addApp({
      bundleID: SLACK,
      allWindows,
      mainWindow: allWindows[0] ?? null,
    });
  };
  // Each press of an async func mapping adds the function that settles it.
  const registerAsync = (key, extra = {}) => {
    const calls = [];
    register({
      key,
      func: () =>
        new Promise((resolve, reject) => calls.push({ resolve, reject })),
      ...extra,
    });
    return calls;
  };
  const finish = async (call) => {
    call.resolve();
    await ctl.flush();
  };
  const log = (lines) =>
    lines.map((line) => line.replace("[AppLauncher] ", ""));

  return {
    hs,
    ctl,
    spoon,
    register,
    registerAsync,
    press,
    finish,
    addSlack,
    indicatorShown,
    logged: () => log(logs),
    warned: () => log(warnings),
  };
}

test("binds each mapping's key with the given modifiers", (t) => {
  const { ctl, register } = setup(t);
  register(
    { key: "s", bundleID: SLACK },
    { key: "n", bundleID: "md.obsidian" },
  );
  assert.deepEqual(
    ctl.hotkeys.map((h) => [h.mods, h.key, h.isEnabled()]),
    [
      [HYPER, "s", true],
      [HYPER, "n", true],
    ],
  );
});

test("hotkeys are enabled only between start() and stop()", (t) => {
  const { ctl, spoon, register } = setup(t);
  const enabled = () => ctl.hotkeys.map((h) => h.isEnabled());
  spoon.stop();
  register({ key: "s", bundleID: SLACK });
  assert.deepEqual(enabled(), [false]);
  assert.equal(spoon.start(), spoon);
  assert.equal(spoon.start(), spoon);
  assert.deepEqual(enabled(), [true]);
  assert.equal(spoon.stop(), spoon);
  assert.equal(spoon.stop(), spoon);
  assert.deepEqual(enabled(), [false]);
});

test("the indicator is one item made at start and reused", async (t) => {
  const { ctl, registerAsync, press, finish, indicatorShown } = setup(t);
  const created = [...ctl.menubarItems];
  assert.equal(created.length, 1);
  assert.equal(created[0].autosaveName, "AppLauncher");
  const calls = registerAsync("m");
  for (let i = 0; i < 2; i++) {
    await press("m");
    await ctl.advance(0.2);
    assert.equal(indicatorShown(), true);
    await finish(calls[i]);
    assert.equal(indicatorShown(), false);
  }
  assert.deepEqual(ctl.menubarItems, created);
  assert.equal(created[0].destroyed, false);
});

test("stop() clears the indicator and its timers", async (t) => {
  const { ctl, spoon, registerAsync, press, indicatorShown, warned } = setup(t);
  registerAsync("m");
  await press("m");
  await ctl.advance(0.2);
  spoon.stop();
  assert.equal(indicatorShown(), false);
  await ctl.advance(10);
  assert.deepEqual(warned(), []);
});

test("shows no hotkey alert unless notify is set", (t) => {
  const { ctl, register } = setup(t);
  register({ key: "s", bundleID: SLACK });
  assert.equal(ctl.hotkeys[0].message, null);
});

test("shows the mapping's name as the hotkey alert when notify is set", (t) => {
  const { ctl, spoon, register } = setup(t);
  spoon.notify = true;
  register(
    { key: "s", bundleID: SLACK },
    { key: "t", bundleID: SLACK, label: "Slack" },
    { key: "w", open: "https://example.com" },
    { key: "d", func: () => {}, label: "My Day" },
    { key: "f", func: () => {} },
  );
  assert.deepEqual(
    ctl.hotkeys.map((h) => h.message),
    [SLACK, "Slack", "https://example.com", "My Day", "function"],
  );
});

test("rejects a mapping with no action", (t) => {
  const { register } = setup(t);
  assert.throws(
    () => register({ key: "x" }),
    /AppLauncher: mapping for key "x" needs bundleID, open or func/,
  );
  assert.throws(() => register({ key: "y", app: "Slack" }), /needs bundleID/);
});

test("rejects a key that cannot be bound", (t) => {
  const { hs, register } = setup(t);
  hs.hotkey.create = () => null;
  assert.throws(
    () => register({ key: "nope", bundleID: SLACK }),
    /cannot create ctrl\+alt\+cmd\+nope/,
  );
});

test("warns when a hotkey cannot be enabled", (t) => {
  const { hs, register, warned } = setup(t);
  const { create } = hs.hotkey;
  hs.hotkey.create = (...args) => {
    const hotkey = create(...args);
    hotkey.enable = () => false;
    return hotkey;
  };
  register({ key: "s", bundleID: SLACK });
  assert.deepEqual(warned(), ["Could not enable a hotkey: ctrl+alt+cmd+s"]);
});

test("activates a running app without raising its windows", async (t) => {
  const { ctl, register, press, addSlack } = setup(t);
  addSlack(2);
  register({ key: "s", bundleID: SLACK });
  await press("s");
  assert.deepEqual(ctl.activations, [{ bundleID: SLACK, allWindows: true }]);
  assert.equal(ctl.raised.length, 0);
  assert.deepEqual(ctl.launched, []);
});

test("also raises each window when raiseWindows is true", async (t) => {
  const { ctl, register, press, addSlack } = setup(t);
  const app = addSlack(2);
  register({ key: "s", bundleID: SLACK, raiseWindows: true });
  await press("s");
  assert.deepEqual(ctl.raised, app.allWindows);
});

test("launches an app that isn't running, then activates it once it's up", async (t) => {
  const { ctl, register, press, addSlack } = setup(t);
  register({ key: "s", bundleID: SLACK, raiseWindows: true });
  await press("s");
  assert.deepEqual(ctl.launched, [SLACK]);
  addSlack(2);
  await ctl.advance(0.9);
  assert.deepEqual(ctl.activations, []);
  await ctl.advance(0.1);
  assert.deepEqual(ctl.activations, [{ bundleID: SLACK, allWindows: true }]);
  assert.equal(ctl.raised.length, 2);
});

test("warns and gives up when an app cannot be launched", async (t) => {
  const { hs, ctl, register, press, indicatorShown, warned } = setup(t);
  hs.application.launchOrFocus = async () => false;
  register({ key: "s", bundleID: SLACK });
  await press("s");
  assert.deepEqual(warned(), [`Could not launch ${SLACK}`]);
  await ctl.advance(1);
  assert.equal(indicatorShown(), false);
});

test("goes through launchOrFocus for a running app with no windows", async (t) => {
  const { ctl, register, press, addSlack } = setup(t);
  addSlack(0);
  register({ key: "s", bundleID: SLACK });
  await press("s");
  assert.deepEqual(ctl.launched, [SLACK]);
  assert.deepEqual(ctl.activations, []);
});

test("only calls launchOrFocus when forceOpen is set", async (t) => {
  const { ctl, register, press, addSlack } = setup(t);
  addSlack();
  register({ key: "s", bundleID: SLACK, forceOpen: true });
  await press("s");
  await ctl.advance(1);
  assert.deepEqual(ctl.launched, [SLACK]);
  assert.deepEqual(ctl.activations, []);
});

test("runs /usr/bin/open with the target", async (t) => {
  const { ctl, register, press } = setup(t);
  register({ key: "w", open: "https://example.com" });
  await press("w");
  const [run] = ctl.tasks;
  assert.deepEqual(
    [run.launchPath, run.args],
    ["/usr/bin/open", ["https://example.com"]],
  );
  assert.equal(run.task.isRunning, true);
});

test("calls a synchronous func straight away, without any timer", (t) => {
  const { hs, ctl, register } = setup(t);
  const doAfter = t.mock.method(hs.timer, "doAfter");
  let calls = 0;
  register({ key: "d", func: () => ++calls });
  ctl.hotkeys[0].onPressed();
  assert.equal(calls, 1);
  assert.equal(doAfter.mock.callCount(), 0);
});

test("no indicator for an action that finishes before indicatorDelay", async (t) => {
  const { ctl, register, press, addSlack, indicatorShown } = setup(t);
  addSlack();
  register({ key: "s", bundleID: SLACK });
  await press("s");
  await ctl.advance(1);
  assert.equal(indicatorShown(), false);
});

test("the indicator appears after indicatorDelay and goes once done", async (t) => {
  const { ctl, registerAsync, press, finish, indicatorShown } = setup(t);
  const calls = registerAsync("m");
  await press("m");
  await ctl.advance(0.19);
  assert.equal(indicatorShown(), false);
  await ctl.advance(0.02);
  assert.equal(indicatorShown(), true);
  await finish(calls[0]);
  assert.deepEqual(shown(ctl), []);
});

test("shows while a launched app settles and clears once it's focused", async (t) => {
  const { ctl, register, press, addSlack, indicatorShown } = setup(t);
  register({ key: "s", bundleID: SLACK });
  await press("s");
  await ctl.advance(0.2);
  assert.equal(indicatorShown(), true);
  addSlack();
  await ctl.advance(1);
  assert.equal(indicatorShown(), false);
});

test("shows while open is running and clears when it exits", async (t) => {
  const { ctl, register, press, indicatorShown } = setup(t);
  register({ key: "w", open: "https://example.com" });
  await press("w");
  await ctl.advance(0.2);
  assert.equal(indicatorShown(), true);
  ctl.tasks[0].finish();
  await ctl.flush();
  assert.equal(indicatorShown(), false);
});

test("finishes an open action whose task fails to start", async (t) => {
  const { ctl, register, press, indicatorShown } = setup(t);
  register({ key: "w", open: "https://example.com" });
  await press("w");
  ctl.tasks[0].finish({
    exitCode: -1,
    reason: "launchFailed",
    error: "no such file",
  });
  await ctl.advance(0.2);
  assert.equal(indicatorShown(), false);
});

test("reports an open that exits with an error", async (t) => {
  const { ctl, register, press, indicatorShown, warned } = setup(t);
  register({ key: "w", open: "nowhere://x" });
  await press("w");
  ctl.tasks[0].finish({ exitCode: 1 });
  await ctl.flush();
  assert.equal(indicatorShown(), false);
  assert.match(warned()[0], /^Key ctrl\+alt\+cmd\+w failed: .*exited with 1/);
});

test("does not report an open that succeeds", async (t) => {
  const { ctl, register, press, warned } = setup(t);
  register({ key: "w", open: "https://example.com" });
  await press("w");
  ctl.tasks[0].finish();
  await ctl.flush();
  assert.deepEqual(warned(), []);
});

test("stop() cancels the focus an app launch was waiting to give", async (t) => {
  const { ctl, spoon, register, press, addSlack } = setup(t);
  register({ key: "s", bundleID: SLACK });
  await press("s");
  addSlack();
  spoon.stop();
  await ctl.advance(2);
  assert.deepEqual(ctl.activations, []);
});

test("warns when a chord is mapped twice", (t) => {
  const { register, warned } = setup(t);
  register({ key: "a", func: () => {} }, { key: "a", func: () => {} });
  assert.deepEqual(warned(), ["Key ctrl+alt+cmd+a is mapped more than once"]);
});

test("stays up until every running action has finished", async (t) => {
  const { ctl, registerAsync, press, finish, indicatorShown } = setup(t);
  const calls = registerAsync("m");
  await press("m");
  await press("m");
  await ctl.advance(0.2);
  assert.equal(shown(ctl).length, 1);
  await finish(calls[0]);
  assert.equal(indicatorShown(), true);
  await finish(calls[1]);
  assert.equal(indicatorShown(), false);
});

test("is never shown when indicatorDelay is false", async (t) => {
  const { ctl, spoon, registerAsync, press } = setup(t);
  spoon.indicatorDelay = false;
  registerAsync("m");
  await press("m");
  await ctl.advance(1);
  assert.deepEqual(shown(ctl), []);
});

test("an action that never settles is dropped after actionTimeout", async (t) => {
  const { ctl, spoon, registerAsync, press, indicatorShown, warned } = setup(t);
  registerAsync("m", { label: "Stuck" });
  await press("m");
  await ctl.advance(0.2);
  assert.equal(indicatorShown(), true);
  await ctl.advance(spoon.actionTimeout);
  assert.equal(indicatorShown(), false);
  assert.deepEqual(warned(), [
    "Key ctrl+alt+cmd+m (Stuck) still running after 5 s; no longer tracked",
  ]);
});

test("the next slow action shows the indicator again after a timeout", async (t) => {
  const { ctl, registerAsync, press, indicatorShown } = setup(t);
  registerAsync("m");
  await press("m");
  await ctl.advance(5);
  await press("m");
  await ctl.advance(0.2);
  assert.equal(indicatorShown(), true);
});

test("a late finish cannot clear another action's indicator", async (t) => {
  const { ctl, registerAsync, press, finish, indicatorShown } = setup(t);
  const calls = registerAsync("m");
  await press("m");
  await ctl.advance(5);
  await press("m");
  await ctl.advance(0.2);
  await finish(calls[0]);
  assert.equal(indicatorShown(), true);
  await finish(calls[1]);
  assert.equal(indicatorShown(), false);
});

test("logs the real elapsed time of a late finish", async (t) => {
  const { ctl, registerAsync, press, finish, logged } = setup(t);
  const calls = registerAsync("m");
  await press("m");
  await ctl.advance(12);
  await finish(calls[0]);
  assert.equal(logged().at(-1), "Key ctrl+alt+cmd+m done in 12000 ms");
});

test("a finished action leaves no timeout behind", async (t) => {
  const { ctl, registerAsync, press, finish, warned } = setup(t);
  const calls = registerAsync("m");
  await press("m");
  await finish(calls[0]);
  await ctl.advance(10);
  assert.deepEqual(shown(ctl), []);
  assert.deepEqual(warned(), []);
});

test("actionTimeout can be turned off with false", async (t) => {
  const { ctl, spoon, registerAsync, press, indicatorShown } = setup(t);
  spoon.actionTimeout = false;
  registerAsync("m");
  await press("m");
  await ctl.advance(60);
  assert.equal(indicatorShown(), true);
});

test("a rejected func stops being tracked and is reported", async (t) => {
  const { ctl, spoon, registerAsync, press, indicatorShown, warned } = setup(t);
  spoon.actionTimeout = false;
  const calls = registerAsync("m");
  await press("m");
  await ctl.advance(0.2);
  calls[0].reject(new Error("boom"));
  await ctl.flush();
  assert.equal(indicatorShown(), false);
  assert.deepEqual(warned(), ["Key ctrl+alt+cmd+m failed: Error: boom"]);
});

test("a synchronous func that throws leaves nothing tracked", (t) => {
  const { ctl, register } = setup(t);
  register({
    key: "m",
    func: () => {
      throw new Error("boom");
    },
  });
  assert.throws(() => ctl.hotkeys[0].onPressed(), /boom/);
  assert.deepEqual(shown(ctl), []);
});

test("logs the chord on receipt but not a fast action's time", async (t) => {
  const { ctl, registerAsync, press, finish, logged } = setup(t);
  const calls = registerAsync("m", { label: "Mute" });
  await press("m");
  await ctl.advance(0.042);
  await finish(calls[0]);
  assert.deepEqual(logged(), ["Key ctrl+alt+cmd+m received: Mute"]);
});

test("logs the elapsed time above logElapsedAbove", async (t) => {
  const { ctl, registerAsync, press, finish, logged } = setup(t);
  const calls = registerAsync("m", { label: "Mute" });
  await press("m");
  await ctl.advance(0.15);
  await finish(calls[0]);
  assert.deepEqual(logged(), [
    "Key ctrl+alt+cmd+m received: Mute",
    "Key ctrl+alt+cmd+m done in 150 ms",
  ]);
});

test("always logs the elapsed time with logElapsedAbove = 0", async (t) => {
  const { spoon, register, press, logged } = setup(t);
  spoon.logElapsedAbove = 0;
  register({ key: "m", func: () => {} });
  await press("m");
  assert.equal(logged().at(-1), "Key ctrl+alt+cmd+m done in 0 ms");
});

test("never logs the elapsed time with logElapsedAbove = false", async (t) => {
  const { ctl, spoon, registerAsync, press, finish, logged } = setup(t);
  spoon.logElapsedAbove = false;
  const calls = registerAsync("m");
  await press("m");
  await ctl.advance(60);
  await finish(calls[0]);
  assert.deepEqual(logged(), ["Key ctrl+alt+cmd+m received: function"]);
});

test("a chord without modifiers is logged as the key", async (t) => {
  const { spoon, press, logged } = setup(t);
  spoon.registerMappings([], [{ key: "f13", func: () => {} }]);
  await press("f13");
  assert.equal(logged()[0], "Key f13 received: function");
});
