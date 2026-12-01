/* ============================================================
   router.js — 双工作区（学习与仿真 / 真实网络排查）路由与全兼容映射
   ============================================================ */

import { store } from './store';

export const LEARN_SECTIONS = [
  {
    id: 'home',
    workspace: 'learn',
    label: '学习总览',
    icon: 'icon-apps',
    tabs: [
      { id: 'overview', label: '概览与快捷', hash: '#/home' },
      { id: 'records', label: '学习记录', hash: '#/records' }
    ]
  },
  {
    id: 'sandbox',
    workspace: 'learn',
    label: '仿真沙盒',
    icon: 'icon-mind-mapping',
    tabs: [
      { id: 'free', label: '自由组网', hash: '#/sandbox' },
      { id: 'lab', label: '引导实训', hash: '#/lab' }
    ]
  },
  {
    id: 'protocol',
    workspace: 'learn',
    label: '协议拆解实验室',
    icon: 'icon-experiment',
    tabs: [
      { id: 'tcp', label: 'TCP 握手/挥手', hash: '#/protocol/tcp' },
      { id: 'arp', label: 'ARP 解析', hash: '#/protocol/arp' },
      { id: 'vlan', label: 'VLAN 802.1Q', hash: '#/protocol/vlan' },
      { id: 'ospf', label: 'OSPF 7 状态机', hash: '#/protocol/ospf' },
      { id: 'nat', label: 'NAT/NAPT 转换', hash: '#/protocol/nat' }
    ]
  },
  {
    id: 'coach',
    workspace: 'learn',
    label: '排障与评测',
    icon: 'icon-tool',
    tabs: [
      { id: 'cases', label: '情景排障', hash: '#/coach' },
      { id: 'eval', label: '配置评测', hash: '#/eval' },
      { id: 'guide', label: '排错决策速查卡', hash: '#/coach/guide' }
    ]
  },
  {
    id: 'quiz',
    workspace: 'learn',
    label: '随堂测验与报告',
    icon: 'icon-file',
    tabs: [
      { id: 'exam', label: '随堂测验', hash: '#/quiz' },
      { id: 'wrong', label: '错题本', hash: '#/wrong' },
      { id: 'report', label: '实验报告生成', hash: '#/report' }
    ]
  },
  {
    id: 'agent',
    workspace: 'learn',
    label: '助教与资料库',
    icon: 'icon-book',
    tabs: [
      { id: 'chat', label: 'AI 助教', hash: '#/agent' },
      { id: 'kb', label: '课程知识库', hash: '#/kb' },
      { id: 'cmd', label: 'VRP 命令速查', hash: '#/cheatsheet' }
    ]
  },
  {
    id: 'prefs',
    workspace: 'learn',
    label: '系统设置',
    icon: 'icon-settings',
    tabs: [
      { id: 'general', label: '通用与外观', hash: '#/prefs' },
      { id: 'model', label: '模型接入', hash: '#/prefs/model' },
      { id: 'backup', label: '数据与备份', hash: '#/prefs/backup' },
      { id: 'about', label: '关于与更新', hash: '#/prefs/about' }
    ]
  }
];

export const OPS_GROUPS = [
  {
    id: 'overview',
    title: '排查总览',
    items: [
      { id: 'ops-dashboard', label: '排查总览仪表盘', icon: 'icon-dashboard', hash: '#/ops/dashboard' }
    ]
  },
  {
    id: 'basic',
    title: '基础诊断',
    items: [
      { id: 'ops-ip', label: '本机 IP 与路由表', icon: 'icon-computer', hash: '#/ops/ip' },
      { id: 'ops-ping', label: '多目标持续 Ping', icon: 'icon-thunderbolt', hash: '#/ops/ping' },
      { id: 'ops-tracert', label: '路由追踪 Tracert', icon: 'icon-branch', hash: '#/ops/tracert' },
      { id: 'ops-conn', label: 'TCP/UDP/HTTP 体检', icon: 'icon-safe', hash: '#/ops/conn' },
      { id: 'ops-port', label: '全功能端口扫描', icon: 'icon-scan', hash: '#/ops/port' },
      { id: 'ops-subnet', label: '子网 / VLSM / ACL', icon: 'icon-code-square', hash: '#/ops/subnet' },
      { id: 'ops-mac', label: 'MAC 与 IP 归属地', icon: 'icon-tags', hash: '#/ops/mac' }
    ]
  },
  {
    id: 'lan',
    title: '局域网与巡检',
    items: [
      { id: 'ops-discovery', label: '主机发现与 IP 冲突', icon: 'icon-find-replace', hash: '#/ops/discovery' },
      { id: 'ops-lan-guard', label: '私接 DHCP 与环路', icon: 'icon-exclamation-circle', hash: '#/ops/lan-guard' },
      { id: 'ops-traffic', label: '实时流量速率监测', icon: 'icon-bar-chart', hash: '#/ops/traffic' },
      { id: 'ops-health', label: '一键网络健康体检', icon: 'icon-heart', hash: '#/ops/health' },
      { id: 'ops-patrol', label: '批量巡检与基线对比', icon: 'icon-schedule', hash: '#/ops/patrol' }
    ]
  },
  {
    id: 'speed-sec',
    title: '测速与安全',
    items: [
      { id: 'ops-speed', label: '外网与内网测速', icon: 'icon-dashboard', hash: '#/ops/speed' },
      { id: 'ops-security', label: '安全基线扫描', icon: 'icon-lock', hash: '#/ops/security' }
    ]
  },
  {
    id: 'ops-srv',
    title: '运维与服务',
    items: [
      { id: 'ops-services', label: '本地协议服务台', icon: 'icon-storage', hash: '#/ops/services' },
      { id: 'ops-tools', label: 'WOL / Whois / 编码', icon: 'icon-code', hash: '#/ops/tools' },
      { id: 'ops-remote', label: 'SSH / RDP / 保活', icon: 'icon-desktop', hash: '#/ops/remote' }
    ]
  },
  {
    id: 'wifi-sys',
    title: '无线与系统',
    items: [
      { id: 'ops-wifi', label: 'Wi-Fi 信道与密码', icon: 'icon-wifi', hash: '#/ops/wifi' },
      { id: 'ops-sys', label: '防火墙与事件日志', icon: 'icon-file', hash: '#/ops/sys' },
      { id: 'ops-hardware', label: '硬件与网络资产', icon: 'icon-common', hash: '#/ops/hardware' }
    ]
  },
  {
    id: 'capture-proto',
    title: '抓包与底层协议',
    items: [
      { id: 'ops-capture', label: '抓包与协议解析', icon: 'icon-bug', hash: '#/ops/capture' },
      { id: 'ops-lldp-serial', label: 'LLDP 与串口 Console', icon: 'icon-share-alt', hash: '#/ops/lldp-serial' }
    ]
  },
  {
    id: 'device-sensor',
    title: '外设与传感监控',
    items: [
      { id: 'ops-camera', label: '摄像头与 RTSP 预览', icon: 'icon-video-camera', hash: '#/ops/camera' },
      { id: 'ops-sensors', label: '温度风扇与实时传感', icon: 'icon-fire', hash: '#/ops/sensors' }
    ]
  }
];

export const OPS_SECTIONS = OPS_GROUPS.flatMap((g) =>
  g.items.map((item) => ({
    ...item,
    workspace: 'ops',
    groupTitle: g.title,
    tabs: [{ id: 'main', label: item.label, hash: item.hash }]
  }))
);

export const SECTIONS = [...LEARN_SECTIONS, ...OPS_SECTIONS];

const HASH_MAP = {
  '': { workspace: 'learn', section: 'home', tab: 'overview' },
  home: { workspace: 'learn', section: 'home', tab: 'overview' },
  'home/overview': { workspace: 'learn', section: 'home', tab: 'overview' },
  'home/records': { workspace: 'learn', section: 'home', tab: 'records' },
  records: { workspace: 'learn', section: 'home', tab: 'records' },

  sandbox: { workspace: 'learn', section: 'sandbox', tab: 'free' },
  'sandbox/free': { workspace: 'learn', section: 'sandbox', tab: 'free' },
  'sandbox/lab': { workspace: 'learn', section: 'sandbox', tab: 'lab' },
  lab: { workspace: 'learn', section: 'sandbox', tab: 'lab' },

  protocol: { workspace: 'learn', section: 'protocol', tab: 'tcp' },
  'protocol/tcp': { workspace: 'learn', section: 'protocol', tab: 'tcp' },
  'protocol/arp': { workspace: 'learn', section: 'protocol', tab: 'arp' },
  'protocol/vlan': { workspace: 'learn', section: 'protocol', tab: 'vlan' },
  'protocol/ospf': { workspace: 'learn', section: 'protocol', tab: 'ospf' },
  'protocol/nat': { workspace: 'learn', section: 'protocol', tab: 'nat' },

  coach: { workspace: 'learn', section: 'coach', tab: 'cases' },
  'coach/cases': { workspace: 'learn', section: 'coach', tab: 'cases' },
  'coach/eval': { workspace: 'learn', section: 'coach', tab: 'eval' },
  'coach/guide': { workspace: 'learn', section: 'coach', tab: 'guide' },
  eval: { workspace: 'learn', section: 'coach', tab: 'eval' },

  quiz: { workspace: 'learn', section: 'quiz', tab: 'exam' },
  'quiz/exam': { workspace: 'learn', section: 'quiz', tab: 'exam' },
  'quiz/wrong': { workspace: 'learn', section: 'quiz', tab: 'wrong' },
  'quiz/report': { workspace: 'learn', section: 'quiz', tab: 'report' },
  wrong: { workspace: 'learn', section: 'quiz', tab: 'wrong' },
  report: { workspace: 'learn', section: 'quiz', tab: 'report' },

  agent: { workspace: 'learn', section: 'agent', tab: 'chat' },
  'agent/chat': { workspace: 'learn', section: 'agent', tab: 'chat' },
  'agent/kb': { workspace: 'learn', section: 'agent', tab: 'kb' },
  'agent/cmd': { workspace: 'learn', section: 'agent', tab: 'cmd' },
  kb: { workspace: 'learn', section: 'agent', tab: 'kb' },
  cheatsheet: { workspace: 'learn', section: 'agent', tab: 'cmd' },
  cmd: { workspace: 'learn', section: 'agent', tab: 'cmd' },

  prefs: { workspace: 'learn', section: 'prefs', tab: 'general' },
  settings: { workspace: 'learn', section: 'prefs', tab: 'general' },
  'prefs/general': { workspace: 'learn', section: 'prefs', tab: 'general' },
  'prefs/model': { workspace: 'learn', section: 'prefs', tab: 'model' },
  'prefs/backup': { workspace: 'learn', section: 'prefs', tab: 'backup' },
  'prefs/about': { workspace: 'learn', section: 'prefs', tab: 'about' },

  /* 旧工具箱路由自动映射至真实网络排查区仪表盘 */
  toolbox: { workspace: 'ops', section: 'ops-dashboard', tab: 'main' },
  'home/toolbox': { workspace: 'ops', section: 'ops-dashboard', tab: 'main' },
  ops: { workspace: 'ops', section: 'ops-dashboard', tab: 'main' },
  'ops/dashboard': { workspace: 'ops', section: 'ops-dashboard', tab: 'main' },
  'ops/ip': { workspace: 'ops', section: 'ops-ip', tab: 'main' },
  'ops/ping': { workspace: 'ops', section: 'ops-ping', tab: 'main' },
  'ops/tracert': { workspace: 'ops', section: 'ops-tracert', tab: 'main' },
  'ops/conn': { workspace: 'ops', section: 'ops-conn', tab: 'main' },
  'ops/port': { workspace: 'ops', section: 'ops-port', tab: 'main' },
  'ops/subnet': { workspace: 'ops', section: 'ops-subnet', tab: 'main' },
  'ops/mac': { workspace: 'ops', section: 'ops-mac', tab: 'main' },
  'ops/discovery': { workspace: 'ops', section: 'ops-discovery', tab: 'main' },
  'ops/lan-guard': { workspace: 'ops', section: 'ops-lan-guard', tab: 'main' },
  'ops/traffic': { workspace: 'ops', section: 'ops-traffic', tab: 'main' },
  'ops/health': { workspace: 'ops', section: 'ops-health', tab: 'main' },
  'ops/patrol': { workspace: 'ops', section: 'ops-patrol', tab: 'main' },
  'ops/speed': { workspace: 'ops', section: 'ops-speed', tab: 'main' },
  'ops/security': { workspace: 'ops', section: 'ops-security', tab: 'main' },
  'ops/services': { workspace: 'ops', section: 'ops-services', tab: 'main' },
  'ops/tools': { workspace: 'ops', section: 'ops-tools', tab: 'main' },
  'ops/remote': { workspace: 'ops', section: 'ops-remote', tab: 'main' },
  'ops/wifi': { workspace: 'ops', section: 'ops-wifi', tab: 'main' },
  'ops/sys': { workspace: 'ops', section: 'ops-sys', tab: 'main' },
  'ops/hardware': { workspace: 'ops', section: 'ops-hardware', tab: 'main' },
  'ops/capture': { workspace: 'ops', section: 'ops-capture', tab: 'main' },
  'ops/lldp-serial': { workspace: 'ops', section: 'ops-lldp-serial', tab: 'main' },
  'ops/camera': { workspace: 'ops', section: 'ops-camera', tab: 'main' },
  'ops/sensors': { workspace: 'ops', section: 'ops-sensors', tab: 'main' }
};

export function parseHash(rawHash = window.location.hash) {
  const clean = String(rawHash || '')
    .replace(/^#\/?/, '')
    .split('?')[0]
    .replace(/\/+$/, '')
    .toLowerCase();
  return HASH_MAP[clean] || { workspace: 'learn', section: 'home', tab: 'overview' };
}

export function navigate(sectionId, tabId = '') {
  const sec = SECTIONS.find((s) => s.id === sectionId) || LEARN_SECTIONS[0];
  const tab = (tabId && sec.tabs.find((t) => t.id === tabId)) || sec.tabs[0];
  store.workspace = sec.workspace;
  store.section = sec.id;
  store.tab = tab.id;
  if (window.location.hash !== tab.hash) {
    window.location.hash = tab.hash;
  }
}

export function switchWorkspace(ws) {
  if (ws === 'ops') {
    if (store.workspace !== 'ops') navigate('ops-dashboard');
  } else {
    if (store.workspace !== 'learn') navigate('home', 'overview');
  }
}

export function initRouter() {
  const sync = () => {
    const target = parseHash(window.location.hash);
    store.workspace = target.workspace;
    store.section = target.section;
    store.tab = target.tab;
  };
  const goCompat = (route) => {
    const clean = String(route || 'home')
      .replace(/^#\/?/, '')
      .split('?')[0]
      .replace(/\/+$/, '')
      .toLowerCase();
    const mapped = HASH_MAP[clean] || parseHash(`#/${clean}`);
    navigate(mapped.section, mapped.tab);
  };
  window.App = Object.assign(window.App || {}, { go: goCompat });
  window.addEventListener('hashchange', sync);
  sync();
  return () => window.removeEventListener('hashchange', sync);
}
