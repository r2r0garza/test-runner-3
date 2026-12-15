import { contextBridge, ipcRenderer } from "electron";
import type { ProfileAPI } from "./profile";
contextBridge.exposeInMainWorld("relay", {
  getProfile: (...args) => ipcRenderer.invoke("profile:get", ...args),
  setProfile: (...args) => ipcRenderer.invoke("profile:set", ...args),
} satisfies ProfileAPI);
