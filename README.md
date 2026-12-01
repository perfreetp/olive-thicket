# 赛场热区分布图（PixiJS + pixi-viewport 坐标流回放）

单文件应用 `heatmap-arena.html`，直接用浏览器打开即可（无需构建，依赖通过 CDN import map 加载）。

## 功能

- **内置坐标流回放包**：确定性 PRNG 生成的 10Hz、180s、5v5 轨迹（`src/replay.mjs`，页面内有同等内联实现）。两队质心沿 x 轴反向迁移，拖时间轴可看到热区从场地一侧迁移到另一侧。
- **停留时间热区**：30×20 网格（35 世界单位/格），每个采样帧每名在场选手贡献 0.1s，颜色深浅表示窗口内停留密度。
- **滑动时间窗口**：10s / 20s / 40s 三档，拖动时间轴或播放时整窗重新统计；也可暂停后逐秒拖动。
- **视野遮挡物与连线削弱**：4 个旋转矩形多边形。对每个遮挡物，从其**中心向热区格子中心引连线**，若该连线在到达格子前与**其他遮挡物多边形的边产生交点**，记为该条视线被挡住；格子中心落在遮挡物内部则比例为 1。
  - `被遮挡比例 = 被挡住的连线数 / 连线总数`，热区按 `(1 - 比例)` 削弱（颜色深浅仍表示原始密度，削弱通过透明度体现，便于对照）。
  - 判断全部基于线段-多边形边的**真实交点参数**求解（`segmentPolygonFirstHit`，见 `src/geometry.mjs`），不是距离近似。
- **两个对照条件**：顶部「无遮挡对照 / 有遮挡」切换，同一时段数据不变，仅改变削弱，可直接对比。
- **pixi-viewport 缩放/平移**：滚轮、双指缩放、拖拽平移、惯性减速；所有图层均挂在 viewport 的世界坐标下，缩放后热区与场地坐标严格贴合（自动化测试中 toScreen→toWorld 往返误差为 0）。
- **格子读数**：点击任意格子，显示网格坐标、原始停留秒数、被遮挡比例、当前模式下的有效停留秒数。

## 文件

| 路径 | 说明 |
| --- | --- |
| `heatmap-arena.html` | 完整应用（几何/回放/统计/Pixi 场景全部内联，可独立分发） |
| `src/geometry.mjs` | 线段相交、点在多边形、首个交点、遮挡比例 |
| `src/replay.mjs` | 内置坐标流生成（Float32Array 紧凑存储） |
| `src/heatmap.mjs` | 网格累计、遮挡网格预计算、坐标查格 |
| `src/test-geometry.mjs` | 几何单测（`node --test`，9 项） |
| `src/test-smoke.mjs` | 数据管线冒烟测试（守恒、迁移、遮挡分布） |
| `src/browser-test/` | puppeteer 无头浏览器测试与截图（需本机 Chrome） |

## 运行测试

```bash
node --test                      # 几何单测
node src/test-smoke.mjs          # 数据/热区管线
node src/browser-test/run.mjs    # 浏览器端到端（puppeteer-core，路径见脚本顶部）
node src/browser-test/shots.mjs  # 生成代表性截图
```

## CDN 依赖说明

import map 中 `pixi.js` 指向 `dist/pixi.min.mjs`（自包含打包产物）。
不要指向 `lib/index.mjs`：该入口保留了 `eventemitter3`、`@pixi/colord`、`earcut` 等裸模块说明符，浏览器 ESM 无 import map 补全时无法直接加载。
