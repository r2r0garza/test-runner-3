import { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openProfiles } from "./profile";
const devUrl = !app.isPackaged && process.env.ELECTRON_RENDERER_URL;
const url =
  devUrl
    ? new URL(devUrl).href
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
    const store = openProfiles(join(app.getPath("userData"), "relay.sqlite"), safeStorage, !!devUrl);
    app.once("will-quit", store.close);
    app.on('browser-window-created', (_, window) => {
      window.on('closed', store.stop);
      window.webContents.on('did-start-loading',store.stop);
      window.webContents.on('render-process-gone', store.stop);
    });
    ipcMain.handle("external:open", (event, value) => {
      if (
        event.sender !== win?.webContents ||
        event.senderFrame !== event.sender.mainFrame ||
        event.senderFrame.url !== url ||
        typeof value !== "string"
      ) throw Error("Untrusted external URL request");
      const target = new URL(value);
      if (target.protocol !== "https:" || target.hostname !== "github.com" || target.username || target.password)
        throw Error("Only GitHub pull request links can be opened externally.");
      return shell.openExternal(target.href);
    });
    for (const action of [
      "get",
      "set",
      "config",
      "application",
      "deleteLiveApplication",
      "preferences",
      "tools",
      "refresh",
      "prepareWorkspace", "qa", "review", "testAccounts",
      "startAgent", "activity", "cancelAgent", "browser", "explore", "sample",
      ...(devUrl ? ["createDevAttempt"] : []),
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
