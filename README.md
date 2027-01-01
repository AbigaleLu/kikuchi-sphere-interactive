# 菊池球 · FCC / BCC / HCP

[打开菊池球](https://abigalelu.github.io/kikuchi-sphere-interactive/) · [从 HCP 开始对照](https://abigalelu.github.io/kikuchi-sphere-interactive/?crystal=HCP&align=1) · [看操作演示](https://abigalelu.github.io/kikuchi-sphere-interactive/index-guide.html) · [全清晰视图](https://abigalelu.github.io/kikuchi-sphere-interactive/index-drawings.html)

试着点一条菊池带中心线，看看晶格里同色的面。慢慢转动球，观察这个面从侧面到斜面的变化。手机上点右下角的晶格小窗就能放大。

## 第一次用

1. **选晶体和晶向**　默认打开 FCC 简明图。点晶向按钮正对该方向。点球上的标注或空白图面只更换局部图案，保留观察角度。
2. **锁定对照**　从 FCC 的 `[111]` 开始，点「锁定对照」。依次点 BCC、HCP，再回 FCC。中途可以拖动或缩放，切换会保留对应方位和缩放。选「正看」或「侧看」可以回到约定的对照方向。点「解除对照」后可独立浏览。
3. **锁定晶向**　晶格里的「锁定」保留一根参考箭头。转动球，看这根箭头和对应的晶面如何移动。要在不同晶体之间带着这个参考切换，同时打开「锁定对照」。
4. **看原子**　青绿表示单个原子，蓝灰表示同一视线上的多个原子。点蓝灰圆点，按住「轻倾」看它们分开，松开复原。明暗表示深度。追踪编号只在当前晶体内有效。
5. **看分层**　在 FCC / HCP 对应的正看或侧看方向，打开对照后依次点前三层，比较实心点和第一层的空圈。切换到 BCC 暂时收起分层，保持对齐并切回可接着看。
6. **看演示**　右上角「操作指南」用独立的同一模型演示五个动作。可暂停、重播、选章节或单步看。系统选择减少动态效果时从暂停开始。关闭演示保留主图状态。

拖动或用方向键旋转，双指、滚轮或加减键缩放，Home 复位，Esc 清除选带。交点附近不容易选中时，用「点线看晶面」列表。具体数值在「晶面、数据与图例」里。

## 图纸和打印

| 图纸 | 适用功能 | 内容 |
| --- | --- | --- |
| FCC / BCC 低指数简明版 | 点线、选面、晶格、对照 | 基于 Austin P. Day 的图纸和展开布局改编。18 个正方形面和 8 个三角形面，分别有 37、73 条可选中心线 |
| HCP 计算简明版 | 点线、选面、晶格、对照 | 本项目按六方度量计算的 26 面载体，6 族共 25 条可选中心线 |
| Austin P. Day 原图版 | FCC / BCC 原图查阅、选面、晶格、对照 | 保留扫描图中的高指数标注。点「切到简明版选带」会保留视角。BCC 原图清晰度受所提供源图限制 |

简明图只标出部分晶带轴。图册上的面用来分区查看晶向。晶格中高亮的面由晶面法向和截距算出。网页只讲几何关系，不计算实际衍射强度、带宽或仪器倾转值。

[下载 A4 交互图纸](source/reference.pdf)　第一页 FCC，第二页 BCC，各两片，边长均为 26.404421 mm。A4 横向，按 **100% / 实际大小** 打印并检查 25 mm 标尺。保留原 PDF 和旧文件名。HCP 暂无经验证的打印展开图。

## 对照约定

固定下表这一组有正负号的取向关系，正看对齐面法向，侧看对齐面内方向。晶体变体有多种，页面用一组确定的示例让来回切换可复现。FCC 与 BCC 的选择符合 [Kurdjumov–Sachs 关系](https://journals.iucr.org/j/issues/2024/05/00/nb5389/index.html)，BCC 与 HCP 的选择符合 [Burgers 关系](https://journals.iucr.org/j/issues/2022/01/00/nb5301/index.html)。

| 晶体 | 对齐的几何面 | 正看 | 侧看 |
| --- | --- | --- | --- |
| FCC | `(1 1 1)` | `[1 1 1]` | `[1 −1 0]` |
| BCC | `(1 1 0)` | `[1 1 0]` | `[1 −1 1]` |
| HCP | `(0 0 0 1)` | `[0 0 0 1]` | `[1 1 −2 0]` |

- 以 `a = 1` 为单位。FCC、BCC 取 2×2×2 常规晶胞，含边界原子。HCP 使用理想 `c/a = √(8/3)`，分数基元为 `(0,0,0)` 和 `(2/3,1/3,1/2)`。显示的六棱柱包含三个原始六方晶胞，边界点数不能直接当作晶胞原子数。
- HCP 的 `A = [a₁ a₂ c]`，`a₁=(1,0,0)`，`a₂=(−1/2,√3/2,0)`，`c=(0,0,√(8/3))`。晶向用 `A·(u−t,v−t,w)ᵀ`，晶面法向用 `A⁻ᵀ·(h,k,l)ᵀ`，不含 2π。分别检查 `u+v+t=0` 和 `h+k+i=0`。同指数晶向和面法向一般不同。
- `q=(x,y,z,w)` 表示晶体到视图的主动旋转，`R·s=(0,0,1)ᵀ`。两幅图使用同一旋转，正交投影，近侧为 +z。局部文字转正只影响预览。对照基底 `E=[d,n×d,n]` 由两个单位向量构成。切换时 `R₂=R₁ E₁ E₂ᵀ`，同时保持当前观察方向和画面内转角。
- 只有法向与视线平行且位于教学目录中的面才会自动高亮。锁定参考或点线后，截面 `g·r=m` 随晶体保留，`m` 取最靠近显示中心的整数。平行带线合并，代表反射保留允许的级次。例如 FCC 的 `(110)` 和 HCP 的 `(0001)` 一级消光，代表反射分别为 `(220)` 和 `(0002)`。细节可展开查看。
- 对照时仅在新图册中有精确对应项时显示参考或带线。晶向区分正负，带中心线允许 ±g。无匹配时留在当前角度，切回可恢复。FCC / HCP 用相同最近邻间距比较 ABC 与 ABA 前三层，不给 BCC 套用这两种堆垛。

## 网页和验证

整个目录可直接打开 `index-lite.html`。也可在仓库根目录运行 `python3 -m http.server 8765 --bind 127.0.0.1`。GitHub Pages 从 main 根目录发布，无需实时构建。网页采用原生 JavaScript 和 Canvas。正式站沿用 GoatCounter 访问和下载统计，屏蔽统计不影响使用。指南不载入统计脚本。

- `index.html` 与 `index-lite.html` 同步，首页省去跳转。`index-drawings.html` 是全清晰入口和共享界面模板。`index-original.html` 仍跳转到简明图。视角链接保留结构、版本、旋转、缩放、局部面、选带、参考和追踪状态。`align=1` 表示对照锁定。
- `viewer-shared.js` 管理取向、选带、交互和分享。`science/` 计算晶格、载体、投影和层位。`crystal-view.js` 与 `crystal-pip.js` 共同管理同一张晶格画布。`guide.js` 在打开时按需加载 `index-guide.html` 和 `guide-player.js`。
- `overview-paths.js` 从现有 PDF 和 HCP 几何、标签生成矢量路径。`vector-overview.js` 先画可操作的简明总图。字体和边缘平滑会有像素差异。轻量模式只需再载入当前面的无损高清图，支持 WebP 的浏览器优先取 WebP。全清晰模式逐面加载原有分辨率的 26 张图。旧浏览器保留原图集与 JPEG / PNG 回退。
- Day 沿用独立扫描图集。全清晰模式先取当前图集，再分批下载原始高清面，仅 26 张高清 WebP 就有 FCC 约 23.94 MB、BCC 约 18.21 MB。网络慢时建议用轻量模式。切换会取消旧请求并释放图像。
- 改界面后运行 `node scripts/sync-lite-page.cjs`。图纸发生变动时再运行 `node scripts/build-lite.cjs` 或 `node scripts/build-hcp.cjs` 重建对应资源，并用 `python3 -B scripts/build-vector-overview.py` 重建总图。历史 `viewer.js` 和 `model-data.js` 保留但不参与现有页面加载。

开发检查使用 Node.js 22、`@napi-rs/canvas`，重建贴图还需 `sharp`。Python 检查用 numpy、Pillow、pdfplumber、pypdfium2 和 Poppler 的 pdftoppm。HCP 像素复现依赖构建时的 Arial 字体和光栅化环境。真实浏览器检查另需 Playwright 和 Chromium，使用 Edge 可设置 `BROWSER_CHANNEL=msedge`。

```sh
node --test scripts/verify-*.cjs
python3 -B scripts/verify-cubic-atlas.py
python3 -B scripts/verify-hcp-render.py
python3 -B scripts/build-vector-overview.py --check
# 另开终端启动本地 HTTP 服务后运行
node scripts/check-browser.cjs http://127.0.0.1:8765/
```

## 来源与感谢

原始 FCC / BCC 图纸与展开布局来自 **Austin P. Day**。感谢 **Zhang 和 Mou** 的启发，**Thermo Fisher Scientific NanoPort 团队**提供最初的图纸，**Dr. Yang** 给予协助。**Codex Astra（OpenAI Codex）** 为交互改编与数字模型提供 AI 辅助。

图纸与衍生贴图沿用 [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/)。改编范围、引用、字体和权利说明见 [ATTRIBUTION.md](ATTRIBUTION.md)。
