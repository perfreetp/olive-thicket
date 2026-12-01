/* 水果分选滚道 —— 全局配置（仿真与渲染共用） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SORT_CONFIG = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 虚拟舞台尺寸（Pixi 逻辑坐标，渲染时按容器等比缩放）
  var W = 1280;
  var H = 760;

  // 滚道几何（侧视）
  var TRACK = {
    rollerY: 432,      // 滚轮中心 y
    rollerR: 15,       // 滚轮半径
    rollerX0: 78,      // 第一个滚轮中心
    rollerX1: 1202,    // 最后一个滚轮中心
    rollerStep: 26,    // 滚轮间距
    beamTop: 446,      // 承轨梁上沿
    beamBottom: 482,   // 承轨梁下沿
    surfaceY: 417,     // 滚轮顶面 = rollerY - rollerR
    enterX: -64        // 果子进入 x（屏幕外）
  };

  // 三档果径：dPx 为画面横径（碰撞按此判断），mm 为真实横径档位
  var TIERS = {
    S: {
      key: 'S', name: '小果', mm: 60, d: 36,
      weight: 114, // g，由横径按 m ≈ d^3/1900 估算
      fruit: { light: '#d7f49a', base: '#83c947', dark: '#477f22', stem: '#6e4a2a', leaf: '#57a83f' },
      accent: '#9be05a', accentNum: 0x9be05a
    },
    M: {
      key: 'M', name: '中果', mm: 75, d: 50,
      weight: 222,
      fruit: { light: '#ffd98f', base: '#f5a623', dark: '#b0640f', stem: '#7a4f24', leaf: '#57a83f' },
      accent: '#ffb547', accentNum: 0xffb547
    },
    L: {
      key: 'L', name: '大果', mm: 90, d: 66,
      weight: 383,
      fruit: { light: '#ffa08f', base: '#e64b3c', dark: '#962015', stem: '#6e4a2a', leaf: '#4f9e3a' },
      accent: '#ff7a6b', accentNum: 0xff7a6b
    }
  };
  var TIER_ORDER = ['S', 'M', 'L'];

  // 中段三个分级落口：间隙宽度按档位横径 + 余量；料箱与间隙中心对齐
  var PORTS = [
    { id: 0, tier: 'S', name: '1号料口', short: '小果口', gx: 540, slotW: 48,
      caption: '小果 · 横径 φ60',
      bin: { halfW: 112, top: 528, floor: 700, labelY: 724 } },
    { id: 1, tier: 'M', name: '2号料口', short: '中果口', gx: 770, slotW: 62,
      caption: '中果 · 横径 φ75',
      bin: { halfW: 112, top: 528, floor: 700, labelY: 724 } },
    { id: 2, tier: 'L', name: '3号料口', short: '大果口', gx: 1000, slotW: 80,
      caption: '大果 · 横径 φ90',
      bin: { halfW: 112, top: 528, floor: 700, labelY: 724 } }
  ];
  var PORT_BY_TIER = { S: 0, M: 1, L: 2 };

  // 输送速度滑块：0..100 -> 滚道基准速度 px/s
  var SPEED = { minBase: 18, maxBase: 260, sliderDefault: 42 };
  // 横径越大滚得越快（相对基准速度的档位系数）
  var TIER_SPEED_MUL = { S: 0.82, M: 1.0, L: 1.22 };

  var PHYS = {
    followTau: 0.42,   // 速度跟随时间常数（秒）
    gravity: 1500,     // 落果重力 px/s^2
    sepPad: 3,         // 果子间最小额外间隙
    relaxPasses: 3,    // 碰撞位置松弛次数
    spawnInterval: 2.2,// 自动补果间隔（秒）
    spawnInitialDelay: 1.6,
    autoSpawnMax: 6    // 预置之外最多自动补多少个（保持一次运行可读）
  };

  // 预置三档混流初始布局：三组「混流车队」，组内安排快档在后的追尾界面，
  // 高速重放时形成挤簇让行，低速时沿滚道依次到达各自落口。
  // 约束：每个果子都位于自己档位对应落口的中心左侧。
  var PRESET = [
    { t: 'L', x: 95 },  { t: 'S', x: 165 }, { t: 'M', x: 232 }, { t: 'S', x: 298 }, { t: 'M', x: 360 },
    { t: 'L', x: 420 }, { t: 'S', x: 488 }, { t: 'M', x: 555 }, { t: 'L', x: 625 }, { t: 'M', x: 690 },
    { t: 'M', x: 735 }, { t: 'L', x: 805 }, { t: 'L', x: 880 }
  ];

  return {
    W: W, H: H, TRACK: TRACK,
    TIERS: TIERS, TIER_ORDER: TIER_ORDER,
    PORTS: PORTS, PORT_BY_TIER: PORT_BY_TIER,
    SPEED: SPEED, TIER_SPEED_MUL: TIER_SPEED_MUL,
    PHYS: PHYS, PRESET: PRESET
  };
});
