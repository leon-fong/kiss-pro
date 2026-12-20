# ABC iview 点播字幕

桌面 Chrome 和 Edge 扩展默认关闭 ABC iview。进入「设置 → 字幕翻译」，启用字幕翻译和 ABC iview，选择翻译服务与目标语言。在点播节目中选择 English CC，或在播放器聚焦时按 C。点击右下角 Settings 左侧的 KISS 插件图标，可以查看状态、开始或停止本集翻译。控制栏从左到右依次为 KISS、Settings、画中画、全屏。关闭 CC 会清空译文并停止英文轨任务，停止 KISS 则保留原生 CC。

ABC 保留底部原生英文，KISS 在视频内顶部居中显示译文。取得整集时间轴后，先翻当前句，再按字幕设置预翻后续内容。默认前瞻 90 秒、节流 30 秒。整集字幕不会一次性发给翻译服务。只有屏幕文字可读时，从原文出现起翻译当前句，短句可能在译文返回前就已消失。直播、语音转写、侧栏和下载不在支持范围内。

## YouTube 字幕布局

打开双语对照后，在播放器 KISS 菜单的「字幕布局」或「设置 → 字幕翻译 → YouTube · 字幕布局」中选择「上下分离」。顶部居中显示译文，底部原文可以拖动和查词。在设置页的字幕样式区可以预览布局，启用 ABC iview 后还会显示保留原生 CC 的示例。

新装和升级均默认「底部同框」。分离时禁用原文和译文的顺序选项，切回同框后恢复原选择。关闭双语对照时，YouTube 仅在底部显示译文，保留双语布局偏好。两站共享译文样式和模糊设置。ABC iview 始终保留原生英文 CC。

播放时可暂停在一句已有译文的对白上切换布局。核对播放进度、拖动位置和已翻译的内容是否保留，再检查全屏、退出全屏、快进到空白段及回退。在空间不足或底部原文被拖至顶部时，译文会暂时隐藏。

## 加载本地测试版

1. 使用已有的 `build/chrome` 或 `build/edge` 目录。拿到 ZIP 时先解压，选中直接包含 `manifest.json` 的目录。
2. 打开 `chrome://extensions` 或 `edge://extensions`，开启开发者模式，选择「加载已解压的扩展程序」。若已加载同一路径，点扩展卡片的重新加载按钮。测试期间只启用一份 KISS，避免重复翻译。
3. 确认本地版的字幕服务配置和 ABC 站点开关，刷新已打开的节目页。等到正片开始，打开 English CC，检查暂停、前进、后退、全屏和关停 KISS。前贴片可能没有字幕。

在项目根目录使用 pnpm 9.14.4 重新构建。Edge 构建会复用 Chrome 产物，所以按以下顺序执行。仅本机调试时可以省去 ZIP 步骤。

```sh
pnpm install --frozen-lockfile
pnpm build:chrome
pnpm build:edge
(cd build/chrome && zip -X -r ../kiss-subtitles-chrome.zip .)
(cd build/edge && zip -X -r ../kiss-subtitles-edge.zip .)
```

若本机使用 pnpm 11，可将上面的 `pnpm` 替换为 `corepack pnpm@9.14.4`。重新打包前移走旧 ZIP，避免已删除的文件留在包中。

## 2026-12-19 播放器验证

### 已登录 Chrome 159 · [Shakedown 第一集](https://iview.abc.net.au/video/DR2521H001S00)

- 顶层页面的 `[data-component="MediaPlayerContainer"]` 包含 `video[data-component="MediaPlayerElement"]`、播放器控件和 Shaka 字幕容器。视频没有 HTML `track` 子节点。正片时长为 2,714 秒，前贴片不含英文轨。
- 英文轨是 `captions / en`，打开时为 `showing`。有对白时 `cues` 和 `activeCues` 长度仍为 0。关闭后为 `disabled`，两个列表均为 null，屏幕字幕容器消失。另一个轨道为 `metadata`，其中 272 个条目是缩略图。
- 通过播放器资源记录发现了 ABC CDN 上两种 WebVTT。只接受与节目 ID 匹配的 `/cc/` 英文字幕，排除 `/vt/` 缩略图。实测不带 Cookie 和来源信息能读取 `text/vtt`，953 个时间区间中有 951 条非空字幕，覆盖 00:12.240 至 45:06.000。未保存字幕正文或签名链接。
- 播放一段时间后资源记录消失，该次站内导航也没有内联轨道声明。实测只读当前节目路径公开返回的 HTML，仍可提取声明为 English 的字幕地址。使用本次实现的读取和时间轴代码在原标签页复核，得到相同的 951 条字幕。失败时回退到 `.shaka-text-container`。无需拦截请求、读取音视频或向页面注入 YouTube 桥接脚本。
- 暂停在 20.301 秒时，原生 CC 与时间轴对应文字一致，后续 90 秒有 22 条可预翻字幕。暂停中关闭再打开 CC，仍回到同一句。前进 60 秒落在空白区间，后退 10 秒后原文再次匹配。
- 逐句采样发现 135.720 秒换句后，135.927 秒时原生字幕仍是前一句。因而在能观察到 Shaka 字幕时，先按视频时间选择候选译文，等原生文字匹配再显示。文字变化会立即重绘，保留预翻结果。
- 当前绑定标签页中点全屏按钮和按 F 后，未观察到 `document.fullscreenElement` 切换。未修改浏览器权限。需在加载本地版后手动复验。

### 先前独立 Chrome 159.0.8154.110 验证

- [Australian Story · Celebrating 30 Years](https://iview.abc.net.au/video/NC2602Q027S00) 的全屏节点是 `MediaPlayerContainer`。前贴片切换到正片时复用了视频元素。用本地桩返回固定文字，连续 12 次原生字幕变化都有顶部显示，空白间隔清空。关闭 KISS 后英文 CC 保持显示，返回主页后菜单移除。随后确认其公开英文 WebVTT 含 1,276 个时间区间。
- [Muster Dogs · Trailer](https://iview.abc.net.au/video/MP2649H085C00GN1) 只有缩略图轨，菜单提示未找到英文字幕，没有创建译文层。
- [Return to Paradise 第一集](https://iview.abc.net.au/video/DR2514H001S00) 公开页面声明的英文 WebVTT 可读，包含 1,127 个时间区间。未验证此集播放。

## 验收范围

| 项目 | 结果 |
| --- | --- |
| A1 | 真实节目验证了字幕源、时间轴及原生显示。未向外部翻译服务发送真实对白，两部节目各 10 句真实服务译文仍待验证。 |
| A2、A3 | 实测 CC 开关及无字幕对照视频。模拟测试覆盖延迟轨道、缺少服务、请求取消及失败重试。 |
| A4、A5 | 实测快进、后退及离开播放页。模拟测试覆盖缓存、乱序响应、导航及节点替换。连续三集仍需实测。 |
| L1 | YouTube 模拟播放器验证暂停切换、拖动位置、原有顺序和播放状态，新增翻译和断句请求均为 0。 |
| L2 | 先前独立 Chrome 验证了 ABC 全屏挂载。两站自动化测试覆盖尺寸、标题避让和全屏重排。ABC 图标顺序依据真实控件结构，在本地模拟控件上验证了延迟加载和替换。 |
| L3、L4 | 自动化测试覆盖译文模糊、悬停查词、暂停恢复、单语切换、旧配置补全、布局保存和跨页面同步。 |
| T1、T2 | 自动化测试覆盖半开区间、重叠、重复、标记清理、迟到结果和 Shaka 换句延迟。 |
| R1 | YouTube 自动化测试覆盖普通视频、Shorts、CC、广告隐藏与恢复、列表和 VTT 导出。新版未在真实 YouTube 或 Edge 浏览器实播。 |

2026-12-20 共 49 套、1,099 项测试通过。综合预检（含 Chrome 构建）、Edge 构建、两份 ZIP 完整性和包内脚本检查均通过。

```sh
CI=true pnpm run test --watch=false --runInBand src/subtitle src/views/Options/Subtitle.test.js src/libs/storage.test.js src/libs/storageEvents.test.js src/hooks/Setting. src/config/i18n.test.js
pnpm check:pr
pnpm build:edge
```
