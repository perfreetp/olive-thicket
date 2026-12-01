/* 浏览器环境桩：仅用于在 Node 里跑通 app.js 的初始化与 refresh 逻辑 */
const fs = require('fs');
const path = require('path');

function makeObj(initial) {
  const o = Object.assign({
    set(patch) { Object.assign(this, patch); return this; },
    on() { return this; },
    setCoords() { return this; },
    bringToFront() { return this; },
  }, initial || {});
  return o;
}

const created = [];
const fabricStub = {
  Canvas: function (el) {
    this.el = el;
    this.width = 1000;
    this.height = 620;
    this.selection = false;
    this.backgroundColor = '#000';
    this._objs = [];
    this.add = (...xs) => { this._objs.push(...xs); return this; };
    this.requestRenderAll = () => {};
    this.renderAll = () => {};
    this.calcOffset = () => {};
    this.on = () => this;
    this.off = () => this;
    this.dispose = () => {};
  },
  Line: function (pts) { return makeObj({ type: 'Line', pts: pts.slice(), visible: true, x1: pts[0], y1: pts[1], x2: pts[2], y2: pts[3], strokeWidth: 2, stroke: '#000' }); },
  Rect: function (p) { return makeObj(Object.assign({ type: 'Rect', visible: true }, p)); },
  Circle: function (p) { return makeObj(Object.assign({ type: 'Circle', visible: true }, p)); },
  Text: function (txt, p) { return makeObj(Object.assign({ type: 'Text', text: txt, visible: true }, p)); },
  Group: function (items, p) {
    const g = makeObj(Object.assign({ type: 'Group', items, visible: true }, p));
    g.item = (i) => items[i];
    return g;
  },
};

const elements = {};
function makeEl(id) {
  const el = {
    id,
    style: {},
    _text: '',
    _html: '',
    className: '',
    children: [],
    appendChild(child) { el.children.push(child); },
    addEventListener() {},
    getContext() { return {}; },
    set width(v) {}, get width() { return 1000; },
    set height(v) {}, get height() { return 620; },
  };
  Object.defineProperty(el, 'textContent', {
    get() { return el._text; },
    set(v) { el._text = String(v); },
  });
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html; },
    set(v) { el._html = String(v); },
  });
  return el;
}
global.document = {
  getElementById: (id) => (elements[id] || (elements[id] = makeEl(id))),
  createElement: () => makeEl('dyn'),
};
global.window = { addEventListener() {} };
global.performance = { now: () => Date.now() };
let rafCount = 0;
global.requestAnimationFrame = (fn) => {
  // 只驱动前 3 帧，避免无限循环
  if (rafCount++ < 3) setImmediate(() => fn(16 * rafCount));
};
global.fabric = fabricStub;

// 加载 pathplanner（UMD：Node 下走 module.exports，浏览器下挂 self）
global.self = global;
global.PathPlanner = require(path.join(__dirname, 'pathplanner.js'));
// 执行 app.js
const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
eval(appSrc);

setImmediate(() => {
  const required = ['m-len', 'm-straight', 'm-extra', 'm-detour', 'm-corners', 'm-eta', 'm-blocked', 'm-blocked-sub', 'status', 'seg-table'];
  let ok = true;
  for (const id of required) {
    const el = elements[id];
    if (!el) { console.log('FAIL 缺少元素', id); ok = false; continue; }
    if (id === 'seg-table') {
      const rows = el.children.filter((c) => c._html && c._html.includes('<td'));
      if (rows.length === 0) { console.log('FAIL 分段表无数据行'); ok = false; }
      else console.log('分段表行数:', rows.length);
    } else if (!el.textContent) {
      console.log('FAIL 读数未填充', id); ok = false;
    }
  }
  console.log('总路程读数:', elements['m-len'] && elements['m-len'].textContent);
  console.log('ETA 读数:', elements['m-eta'] && elements['m-eta'].textContent);
  console.log('被挡读数:', elements['m-blocked'] && elements['m-blocked'].textContent);
  console.log('状态:', elements['status'] && elements['status'].textContent);
  console.log(ok ? 'APP INIT OK' : 'APP INIT FAILED');
  process.exit(ok ? 0 : 1);
});
