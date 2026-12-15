import { app, BrowserWindow, ipcMain, dialog } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openProfiles } from "./profile";
const url =
  !app.isPackaged && process.env.ELECTRON_RENDERER_URL
    ? new URL(process.env.ELECTRON_RENDERER_URL).href
    : pathToFileURL(join(__dirname, "../renderer/index.html")).href;
let win: BrowserWindow | undefined;
function createWindow() {
  const window = new BrowserWindow({
    width: 1340,
    height: 920,
    minWidth: 760,
    minHeight: 580,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: join(__dirname, "../preload/index.js"),
    },
  });
  win = window;
  window.on("closed", () => {
    win = undefined;
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.session.setPermissionRequestHandler((_wc, _permission, done) =>
    done(false),
  );
  return window.loadURL(url);
}
function fail(error: unknown) {
  dialog.showErrorBox("Relay could not start", String(error));
  app.quit();
}
app
  .whenReady()
  .then(() => {
    const store = openProfiles(join(app.getPath("userData"), "relay.sqlite"));
    app.once("will-quit", store.close);
    for (const action of [
      "get",
      "set",
      "config",
      "application",
      "deleteLiveApplication",
      "preferences",
      "tools",
    ])
      ipcMain.handle("profile:" + action, (event, ...args) =>
        store.request(
          event.sender === win?.webContents &&
            event.senderFrame === event.sender.mainFrame &&
            event.senderFrame.url === url,
          action,
          args,
        ),
      );
    app.on("activate", () => {
      if (!win) createWindow().catch(fail);
    });
    return createWindow();
  })
  .catch(fail);
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
