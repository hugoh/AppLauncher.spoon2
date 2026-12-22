# AppLauncher

A [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon that binds hotkeys to launch or focus
apps, open files or URLs, or run functions. The Hammerspoon 1 version is
[AppLauncher.spoon](https://github.com/hugoh/AppLauncher.spoon).

## Install

Add this to your Hammerspoon 2 config:

```js
hs.spoons.use("AppLauncher", {
  source:
    "https://github.com/hugoh/AppLauncher.spoon2/releases/latest/download/AppLauncher.spoon2.zip",
  start: true,
});
```

The first time it runs, it downloads and installs the Spoon in the background, with a notification when it is ready.
After that it loads the installed copy.

- **Update**: run `hs.spoons.update("AppLauncher")` in the console, then reload your config.
- **Pin a version**: use a [release](https://github.com/hugoh/AppLauncher.spoon2/releases)'s own zip URL as `source`, and
  its SHA-256, shown on the release page, as `sha256`.
- **Install by hand**: download `AppLauncher.spoon2.zip` from the
  [latest release](https://github.com/hugoh/AppLauncher.spoon2/releases/latest), unzip it, and double-click
  `AppLauncher.spoon2`. `source` is then not needed, but `hs.spoons.update()` can't update it.

Use the release zip, not `source: "hugoh/AppLauncher.spoon2"`: the repository is not a ready-to-run Spoon.

## Configure

The examples below leave out `source`: add their options to the `hs.spoons.use()` call above rather than calling it twice.

```js
const hyper = ["ctrl", "alt", "cmd"];

hs.spoons.use("AppLauncher", {
  fn: (launcher) =>
    launcher.registerMappings(hyper, [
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
    ]),
  start: true,
});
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

Set options with `config`, which is applied before `fn`:

```js
hs.spoons.use("AppLauncher", {
  config: {
    notify: true, // show an alert with the mapping's name on each press
    indicatorDelay: 0.2, // seconds before the ● appears; false to never show it
    actionTimeout: 5, // seconds before an unfinished action stops counting; false to wait forever
    logElapsedAbove: 0.1, // log times from this many seconds; 0 always, false never
  },
  fn: (launcher) => launcher.registerMappings(/* as above */),
  start: true,
});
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
