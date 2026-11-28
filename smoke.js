// Run in the Hammerspoon 2 console:
//   require("~/Code/hugoh/AppLauncher.spoon2/smoke.js")
// Then, with ctrl+alt+cmd+shift held:
//   f  focuses Finder (launchOrFocus reopens a window if it has none)
//   o  opens the Applications folder
//   w  waits 2 s: a ● shows in the menu bar from 0.2 s until it is done
//   x  never finishes: the ● goes after 5 s, with a warning
// Each press shows an alert and logs "received" and, if slow, "done in" lines.
const spoon = hs.spoons.load("AppLauncher", { path: __dirname });
spoon.notify = true;
spoon
  .registerMappings(
    ["ctrl", "alt", "cmd", "shift"],
    [
      { key: "f", bundleID: "com.apple.finder", label: "Finder" },
      { key: "o", open: "/Applications", label: "Applications" },
      {
        key: "w",
        label: "Wait 2 s",
        func: () => new Promise((resolve) => hs.timer.doAfter(2, resolve)),
      },
      { key: "x", label: "Stuck", func: () => new Promise(() => {}) },
    ],
  )
  .start();
console.log("AppLauncher started; hs.reload() removes the test hotkeys");
