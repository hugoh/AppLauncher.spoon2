# AppLauncher

A [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon that binds hotkeys to launch or focus
apps, open files or URLs, or run functions. The Hammerspoon 1 version is
[AppLauncher.spoon](https://github.com/hugoh/AppLauncher.spoon).

## Install

Download `AppLauncher.spoon2.zip` from the
[latest release](https://github.com/hugoh/AppLauncher.spoon2/releases/latest), unzip it, and double-click
`AppLauncher.spoon2`.

## Configure

```js
const hyper = ["ctrl", "alt", "cmd"];

hs.spoons
  .load("AppLauncher")
  .registerMappings(hyper, [
    { key: "s", bundleID: "com.tinyspeck.slackmacgap", label: "Slack" },
    {
      key: "o",
      bundleID: "com.microsoft.Outlook",
      label: "Outlook",
      forceOpen: true,
    },
    { key: "w", open: "https://example.com" },
    {
      key: "9",
      label: "Play/Pause",
      func: () => hs.eventtap.systemKeyStroke("PLAY"),
    },
    {
      key: "m",
      label: "Slow thing",
      // Return a Promise to have the action count as running until it settles.
      func: () => new Promise((resolve) => hs.timer.doAfter(2, resolve)),
    },
  ])
  .start();
```

Each mapping has a `key` and one action:

| Field      | Action                                                               |
| ---------- | -------------------------------------------------------------------- |
| `bundleID` | Focus the app, bringing all its windows forward; launch it if needed |
| `open`     | Pass a file, folder or URL to `/usr/bin/open`                        |
| `func`     | Call a function, which may return a Promise                          |

- Apps are named by bundle ID only; `osascript -e 'id of app "Slack"'` prints one.
- A running app with no window goes through `hs.application.launchOrFocus`, so that one reopens.
- `forceOpen: true` always goes through `hs.application.launchOrFocus`.
- `raiseWindows: true` also raises each window, e.g. if some don't come forward. It is off by default because it
  can be slow in some apps (about 150 ms per window in Obsidian), and Hammerspoon is blocked meanwhile.
- `label` names the mapping in logs and alerts; without it the bundle ID or `open` target is shown.

The hotkeys work between `start()` and `stop()`. `registerMappings()` can be called more than once, for
example to keep machine-specific mappings in a separate block.

Settings are properties. Set `notify` before `registerMappings()`, which reads it.

```js
const launcher = hs.spoons.load("AppLauncher");
launcher.notify = true; // show an alert with the mapping's name on each press
launcher.indicatorDelay = 0.2; // seconds before the ● appears; false to never show it
launcher.actionTimeout = 5; // seconds before an unfinished action stops counting; false to wait forever
launcher.logElapsedAbove = 0.1; // log times from this many seconds; 0 always, false never
```

### The slow-action indicator

An action that is still running after `indicatorDelay` shows a `●` in the menu bar until it finishes: an app
launching, `open` running, or a function's Promise pending. Hammerspoon draws the menu bar on the thread that
runs your hotkeys, so work that blocks that thread shows nothing.

An action still running after `actionTimeout` stops counting as running and a warning is logged, so the
indicator can't get stuck. If it finishes later, its real elapsed time is still logged.

## Permissions

Raising windows and detecting an app without a window use the accessibility API, so Hammerspoon needs
**Accessibility** permission (System Settings, Privacy & Security, Accessibility).

## Develop

`mise run test` type-checks and tests against [hs2-mock](https://github.com/hugoh/hs2-mock). To run the
working copy: `hs.spoons.load("AppLauncher", { path: "~/Code/hugoh/AppLauncher.spoon2" })`.
