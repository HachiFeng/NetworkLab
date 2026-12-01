/* ============================================================================
   隐藏水印（Hidden Watermark）
   ----------------------------------------------------------------------------
   用途：让任何一份本项目产出的安装包 / 客户端，都能被反查确认「出自本项目、出自哪个构建」。
   原则：
     1) 界面零痕迹 —— 本文件 **不得** 被任何视图、任何 UI 代码引用；不渲染、不显示、不提示。
     2) 不干扰运行 —— 只往 window 上挂一个冻结对象，不监听事件、不发请求、不改 DOM。
     3) 卸载可追溯 —— 水印打在「产物」上（asar 内的本文件 + 打包元数据 + exe/安装包文件属性），
        而不是往用户机器上写任何东西；用户卸载后机器上不留痕迹。
     4) 两版一致 —— 水印只含「项目标识 + 仓库地址 + 许可协议」这类非个人化信息，
        不含版权人姓名，因此普通版与大赛专用版可以共用同一份水印，大赛版不会被带出姓名。
   标识符 WM_ID 由「项目标识 + 仓库地址 + 许可协议」三元组取 SHA-256 前 16 位得到，
   是稳定值；改上面任一项都会变，可用于校验产物身份是否被篡改。
   ============================================================================ */
(function () {
  'use strict';

  var WM_ID = 'NL-WM-0D747DEEEDE700FC';
  var REPO = 'github.com/HachiFeng/network-lab-release';

  /* 统一标识串：安装包与 exe 的文件属性字段、打包元数据里嵌的都是它。 */
  var MARK = 'NetworkLab::' + WM_ID + '@' + REPO;

  var WM = {
    mark: MARK,
    id: WM_ID,
    project: '网络实训平台',
    slug: 'NetworkLab',
    repo: REPO,
    license: 'MIT'
  };

  Object.freeze(WM);

  try {
    Object.defineProperty(window, 'NL_WATERMARK', {
      value: WM,
      writable: false,
      enumerable: false,   /* 不可枚举：遍历 window 也看不到 */
      configurable: false
    });
  } catch (e) {
    /* 极端环境下 defineProperty 失败：静默忽略，绝不影响应用启动 */
  }
})();
