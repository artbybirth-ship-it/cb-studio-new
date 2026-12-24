"use strict";
// The renderer gets no Node.js access: only this small bridge for .cb project files opened from
// Finder (electron/main.cjs). lib/desktopFiles.ts uses it.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cbDesktop", {
  /** .cb files Finder asked to open that the page has not taken yet: [{ path, name, text } | { path, name, error }]. */
  takeOpenFiles: () => ipcRenderer.invoke("cb:take-open-files"),
  /** Called when more files are waiting (the app was already open). Returns a function that stops it. */
  onOpenFilesWaiting: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("cb:open-files-waiting", listener);
    return () => ipcRenderer.removeListener("cb:open-files-waiting", listener);
  },
  /** Write a .cb back to the file it was opened from. */
  writeProjectFile: (file, text) => ipcRenderer.invoke("cb:write-project-file", file, text),
});
