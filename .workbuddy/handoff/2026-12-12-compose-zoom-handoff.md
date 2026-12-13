# 会话交接 checkpoint

- 来源：WorkBuddy 分享页 `https://www.workbuddy.link/p/e5O4meWhVxGuQGapHjOga6`（`conversation-data.json`，6 条消息，用户 3 轮 / 助手 3 轮）
- 会话：`afe6164a-cfb8-454c-ab8e-a6fcb1c64018`
- 时间跨度：2026-12-12 18:33 – 22:46（Asia/Shanghai）
- 工作区：`D:\Develop\project\yuanbingli`
- 生成时间：2026-12-13 01:58

---

# 核心任务与当前进度

- 总目标：让写信页（`/compose`）的信纸排版对齐参考站点——字符严格落在网格内、光标方框套住并居中、任意屏幕尺寸与任意浏览器缩放下都不挤压变形。
- 第一轮（18:33）：用户 2K 16:9 屏，指出横排左右留白「不足以放一个完整字符但间距本身很大」、竖排底部空白可放一字却换行；对照参考站点，浏览器放大时纸张跟随放大，而本项目 100% 宽 16px、250% 宽 19.5px 且每行每列字数变少；光标位置不正。已定位并修复三处根因（硬编码字数、MIN_HEIGHT 破坏缩放、光标用 Range 矩形中心）。
- 第二轮（19:42）：用户提出四项——① 行末光标落在框线外，应归到下一行首字；② 朱雀仿宋中号、霞鹜文楷小号出现字符重叠，要求查根因；③ 字号改为滑块，只限最小/最大；④ 左右（上下）间距不等，左小于右，小号更明显。四项全部修复，42 组合零重叠。
- 第三轮（21:20）：用户给出 250% 缩放对比截图，本项目整页被挤压、文字变形、侧栏压纸，参考站点则是纸张放大 + 页面滚动。定位为三处布局结构性缺陷（非字号/字距问题），已重写尺寸链路。
- 当前状态：三轮修复均已落地，`pnpm --filter @chisu/web test` 234/234、`tsc --noEmit`、`vite build` 全部通过；**未执行 git commit**，工作区仍有未提交改动（含 `apps/web/dist-types/**` 构建产物）。
- 下一步：等用户对 250% 横排/竖排两张截图的确认；确认后清理 `dist-types` 生成物并按 G6/G7 提交。

# 关键决策及理由

- **字数改为密度反推，不再硬编码**。`TARGET_PER_LINE`（横排 19/17/14、竖排 28/25/22）降级为「`BASE_HEIGHT` 下必须命中的回归断言」，实际取 `perLine = floor(版心跨度 / 字格目标边长)`。理由：纸面变大而字数不变时，多出的跨度全部转成字距（2K 纸高 1097 下字距从 7.2px 膨胀到 17.9px，足够再放 1.6 个字），这正是用户圈出的现象；密度反推后纸变大就多排字。
- **纸高下限取 400 而不是更小或更大**。下限是「19px 正文仍排得下 10 字」的可读尺寸；1280×720 笔记本扣除顶栏、标题、工具栏、翻页器后约 457，仍在 400 之上，保持一屏一页；再大就会让 720p 屏也滚动，属过度修正。放大到一屏装不下时**让页面滚动**，不压扁纸张——参考站点即此策略。
- **`MAX_HEIGHT = round(BASE_HEIGHT × 1.5) = 1107`**，防止 4K 屏上纸张变成一整面墙。
- **`SAFE_SLACK = 2` 解决「零余量折列」**。`cellLead = letterSpacing` 时左右虽对称，但内容总宽恰等于版心跨度、余量为 0；`letter-spacing` 亚像素舍入（DPR 1.25 下每字约 +0.02px）会让末字溢出 `.row`，Chrome 在同一 `.row` 内折出新列并压到邻列，表现为「两字糊成一团」。改为 `charStep = (跨度 + advance − SAFE_SLACK)/(N+1)`、`cellLead = letterSpacing + SAFE_SLACK/2`，左右仍严格相等且恒留 1px。CSS 侧加 `.row { white-space: nowrap }` 兜底，绝不折列。
- **光标按墨迹中心对齐，不用 Range 矩形中心**。Chrome 取单字 Range 矩形时把尾随 `letter-spacing` 算进宽度，`rect.width = charStep` 而非墨迹宽，用矩形中心会整体偏 `(charStep − advance)/2`。改取「矩形起点 + advance/2」为书写轴中心，交叉轴取 `row×pitch + (pitch−charStep)/2`，与界栏同源。
- **行末光标归一化**：`locate()` 在 `pos == row.end` 时，有下一行则跳下一行 column 0，最后一行退回最后一格。
- **字号改连续滑块（14–28px，步长 1）**，不采用「按纸等比缩放字号」方案——小/中/大是用户显式选择的控件，不能悄悄改数值。连续字号不会引入重叠：`charStep ≥ advance`、内容总宽 ≤ 跨度 − 1px 由 `perLine` 可行性上限与 `SAFE_SLACK` 恒等式保证，与字号是否连续无关。
- **尺寸输入改成「与纸无关」的两个量**：视口剩余高度、槽位宽度。剩余 ≥ `MIN_HEIGHT` → `min(剩余, 宽×√2)`（一屏一页）；否则 `min(BASE_HEIGHT, 宽×√2)`（按列宽铺满、页面滚动）。同时跳过不可见测量（`clientWidth===0 && clientHeight===0` 直接 return），杜绝 `[hidden]` 视图污染（隐藏槽位测得 0，会把纸张算成 738 再传给可见视图，导致预览正文溢出纸面 85px）。
- **侧栏退出行高计算**：`.sideCard` 改绝对定位填充（`position:absolute; inset:0`）；`≤1023px` 堆叠时改 `position:relative`（**不能写 `static`**，否则内部绝对定位的隐藏 file input 以初始包含块为参照，把文档撑到 1395px、底部留大片空白）。
- **`AppShell` 去掉 `overflow:hidden`**：`shellFill` 用 `min-height:100vh`，`mainFill` 用 `height:calc(100vh−64px) + min-height:0`（`min-height:0` 必须显式写，flex 项默认 `auto` 会被内容顶高到 788、多出滚动条）；顶栏 `flex-wrap:nowrap + overflow-x:auto`，避免「暗色/身份」被压成竖排单字。
- **预览正文 padding 由双侧 `cellLead` 改单边**：几何内核只按 1×`cellLead` 排版，双侧会让每行少一个字、末字溢出框线（250% 下「雪」字即如此出界）。
- 全程未执行 git commit，遵循用户既有习惯（三轮均以「未执行 git commit，需要请说」收尾）。

# 待解决问题

- 用户尚未回复对第三轮 250% 横排（`h250.png`）与竖排（`v250.png`）截图的确认；纸张在 250% 下的大小是否合适仍需用户判断（只需调 `MIN_HEIGHT` 与 `BASE_HEIGHT` 两个数）。
- 真机 2K 的 DPR 若为 1.25/1.5，亚像素舍入与 CDP 模拟（DPR=1）会有极小差异；若真机仍有 1–2px 偏差，需要用户提供「字体 + 字号 + 横排/竖排」定位到具体组合。
- 工作区有未提交改动，且 `apps/web/dist-types/**` 下的 9 个 `.js` 构建产物被一并修改——按全局 G7，构建产物不应入库，提交前需确认 `.gitignore` 是否覆盖，未覆盖则补规则而非手工提交。
- 未执行 `git commit`，三轮改动混在工作区。

# 重要文件或代码位置

- `apps/web/src/lib/paper-preset.ts` — 几何内核。`SAFE_SLACK = 2`（L149）、`BASE_HEIGHT = 738`（L284）、`TARGET_PER_LINE` 降级为回归断言（L294）、`MIN_HEIGHT = 400`（L385）、`MAX_HEIGHT`（L398）、`fitSheet` 字数反推（L510 起 `feasible`、L537 `charStep`、L539 `cellLead`）。
- `apps/web/src/features/letter-font/use-sheet-size.ts` — 已重写：输入改为视口剩余高度 + 槽位宽度，跳过不可见测量。
- `apps/web/src/features/letter-font/use-letter-size.ts` — 从 `'sm'|'md'|'lg'` 改为连续 `number`（14–28），写 `--font-letter-body` 与 `data-letter-size`。
- `apps/web/src/components/LetterComposer/GridEditor.tsx` — 光标 `caretBoxOf()` / `caretBoxFromDom()` 改墨迹中心对齐 + 行末归一化。
- `apps/web/src/components/LetterComposer/GridEditor.module.css` — `.row { white-space: nowrap }`；竖排 `.grid` 加 `align-items:center`（消除 `vertical-rl` 下 letter-spacing 亚像素累积，38 字一列曾累计少约 10px，表现为顶 3.4 / 底 7.5 不对称）。
- `apps/web/src/components/LetterComposer/LetterComposer.module.css` — `.slot` 由 `flex:1` 改 `flex:0 0 auto`（高度 auto = 纸张高度）；`.shell` 由 `height:100%` 改 `min-height:100%`。
- `apps/web/src/pages/compose/ComposePage.module.css` — `.body` 改 flex、`.side` 固定 320 宽 + `position:relative`、`.sideCard` 绝对定位填充、`.previewBody` 改单列 grid、`≤1023px` 分支堆叠规则。
- `apps/web/src/components/AppShell/AppShell.module.css` — `shellFill` / `mainFill` 高度策略、顶栏 `nowrap`。
- `apps/web/src/components/LetterPaper/LetterPaper.module.css` — `.frame` / `.slot` 改 `stretch`、`.body` padding 改单边。
- `apps/web/src/lib/__tests__/paper-preset.test.ts` — 「物理尺寸守恒」用例已改写为「放大后不低于 `MIN_HEIGHT`、由滚动承接」；新增基准字数命中、密度守恒、纸高钳制、缩放守恒 4 条。
- `apps/web/src/components/LetterComposer/__tests__/`、`doc.ts`、`types.ts`、`LetterComposer.tsx`、`LetterPaper.tsx`、`features/letter-font/use-char-advance.ts` — 同步改了签名与传参。
- `.workbuddy/memory/2026-12-12.md` — 三轮修复的完整根因与实测数据记录（含视口矩阵与截图清单 `D:/tmp/*.png`）。
