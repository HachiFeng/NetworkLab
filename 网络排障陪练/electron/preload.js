/* ============================================================
   preload.js — 桌面壳与页面之间的最小桥
   ------------------------------------------------------------
   只暴露「设置页真正需要」的几个能力，且都走 ipcRenderer.invoke。
   保持 contextIsolation=true / nodeIntegration=false 不变：
   页面拿不到 Node，只能调这几个白名单方法。
   ============================================================ */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nl', {
  isDesktop: true,
  platform: process.platform,
  getAutoLaunch: function () { return ipcRenderer.invoke('nl:getAutoLaunch'); },
  setAutoLaunch: function (v) { return ipcRenderer.invoke('nl:setAutoLaunch', !!v); },
  /* v6.2 外观：读取本机已装字体（返回字符串数组，取不到就是空数组）；
     把材质同步给原生窗口（Windows 11 生效，其余平台静默忽略）。 */
  listFonts: function () { return ipcRenderer.invoke('nl:listFonts'); },
  setMaterial: function (m) { return ipcRenderer.invoke('nl:setMaterial', String(m || 'none')); },
  /* v6.6 客户端内核增强：置顶窗口、系统/运行信息、打开数据与日志目录 */
  getAlwaysOnTop: function () { return ipcRenderer.invoke('nl:getAlwaysOnTop'); },
  setAlwaysOnTop: function (v) { return ipcRenderer.invoke('nl:setAlwaysOnTop', !!v); },
  getSystemInfo: function () { return ipcRenderer.invoke('nl:getSystemInfo'); },
  openDataDir: function () { return ipcRenderer.invoke('nl:openDataDir'); },
  openLogsDir: function () { return ipcRenderer.invoke('nl:openLogsDir'); }
});
