import { contextBridge, ipcRenderer } from "electron";
import type { ProfileAPI } from "./profile";
contextBridge.exposeInMainWorld("relay", {
  testAccounts:(...args)=>ipcRenderer.invoke('profile:testAccounts',...args),
  qa:(...args)=>ipcRenderer.invoke('profile:qa',...args),
  review:(...args)=>ipcRenderer.invoke('profile:review',...args),
  browser:(...args)=>ipcRenderer.invoke('profile:browser',...args),
  explore:(...args)=>ipcRenderer.invoke('profile:explore',...args),
  sample:(...args)=>ipcRenderer.invoke('profile:sample',...args),
  startAgent: (...args) => ipcRenderer.invoke('profile:startAgent',...args),
  createDevAttempt: (id) => ipcRenderer.invoke('profile:createDevAttempt', id),
  activity: (...args) => ipcRenderer.invoke('profile:activity',...args),
  cancelAgent: (...args) => ipcRenderer.invoke('profile:cancelAgent',...args),
  getProfile: (...args) => ipcRenderer.invoke("profile:get", ...args),
  setProfile: (...args) => ipcRenderer.invoke("profile:set", ...args),
  getConfig: (...args) => ipcRenderer.invoke("profile:config", ...args),
  saveApplication: (...args) =>
    ipcRenderer.invoke("profile:application", ...args),
  deleteLiveApplication: (...args) =>
    ipcRenderer.invoke("profile:deleteLiveApplication", ...args),
  savePreferences: (...args) =>
    ipcRenderer.invoke("profile:preferences", ...args),
  tools: (...args) => ipcRenderer.invoke("profile:tools", ...args),
  refresh: (...args) => ipcRenderer.invoke("profile:refresh", ...args),
  prepareWorkspace: (...args) => ipcRenderer.invoke("profile:prepareWorkspace", ...args),
  openExternal: (...args) => ipcRenderer.invoke("external:open", ...args),
} satisfies ProfileAPI);
