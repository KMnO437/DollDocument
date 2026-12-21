# DollDocument 客户端 v0.1 · 离线交接

这是可操作的**公共图鉴查询版**。先交付 A 查询，下一步 B 资料维护，再做 C 个人仓库与搭配。本版未修改开发库表结构，未导入、重置或改写开发目录数据。工程入口见 [README](../README.md)。

## 先试这几条路径

1. 在探索页搜「小小兔兽体」。当前目录有三条同名部件，选择「邦倪1-街头出游」，能看到肩宽 17.3 mm、腰围 57 mm。点企划名、品牌名或关联部件可以继续查，返回后保留搜索词。
2. 点「肩宽」，输入 16 到 20。选择两款素体加入对比，从右上角天平进入。每项分别标出最大和最小值，并列时同样标记，缺失不参与，不给出适配结论。最多四项。手机横向滚动时项目名固定。
3. 查企划「mini茶饮」。关联部件下并排列出同类型部件的不同规格，不把其中一套指定为默认值。打开人偶可看所属企划和部件，打开部件可反查人偶、企划、品牌和关联版本。
4. 在「最近」重开条目或清空记录。已浏览的公开文字资料可在 API 暂时不可达时查看。浏览器仍需能加载前端资源，图片不保证离线可用。

首页选图来自可公开访问的真实部件，不拿未引用原图填充。验证时有 78 个品牌、192 个企划、6 个人偶和 201 个部件，共 477 项。人偶资料不完整时从关联部件查尺寸，不把部件数值倒填成人偶测量值。

## 本地数据与备份

开发库在仓库同级 `../DollDocument-Data/dev/`。开始开发前使用 `wiki_data backup` 在线备份 SQLite 和关联图片，压缩包位于本机：

```text
D:\Project\DollDocument-Data\backups\dev-20261221-175403.zip
861619 bytes
SHA-256 F3BD79DE1161061FE1427A274636E9E55FD471C87305E3884118E5DAD4EDC944
```

已从 ZIP 解压到独立目录并运行 `wiki_data restore` 成功。压缩包可能含私有数据，**不在 Git、客户端或云端代码仓库内**。本机副本不能防止磁盘损坏；需要异地留存时单独加密保存。恢复用新的空路径，不覆盖现有开发库：

```powershell
# 在仓库根目录执行；需先按 README 安装后端依赖
$env:WIKI_DEBUG='1'
$env:WIKI_STATE_DIR=(Resolve-Path ../DollDocument-Data/dev).Path
$zip='../DollDocument-Data/backups/dev-20261221-175403.zip'
Get-FileHash $zip -Algorithm SHA256
# 比对以上摘要后再继续
Expand-Archive $zip ../DollDocument-Data/restore-input
.venv/Scripts/python backend/manage.py wiki_data restore ../DollDocument-Data/restore-input --destination ../DollDocument-Data/restore-check
```

只想试用时无需恢复。已有开发库不要重新初始化。其他机器需要另外取得可信目录快照，见 [数据管理](DataManagement.md)。

## 构建与运行

按 README 启动后端与前端。Web 使用同源 `/api/v1/`；`npm run build` 的 `client/dist/` 内容部署至 `/var/www/dolldocument/`，参考 [Nginx 示例](../deploy/nginx.conf.example)，需保留 Django 和受控图片分发。生产反向代理建议开启 JSON 和 JS 压缩。

```powershell
# 以下在 client/ 执行。已验证 Node 22.21、JDK 21、Android SDK 36。
npm ci
npm run build
npx cap sync
cd android
./gradlew.bat assembleDebug testDebugUnitTest
```

Android 调试包位置：`client/android/app/build/outputs/apk/debug/app-debug.apk`，构建输出不进 Git。**没有预设公网服务器**：未指定 `VITE_API_ORIGIN` 的原生包首次启动会要求输入设备可访问的 HTTPS 站点根地址，不加 `/api`。可以在「最近」更改。手机端不能用电脑的 `127.0.0.1`。正式原生构建应在构建前设置 `VITE_API_ORIGIN` 指向可信 HTTPS 后端，再 `npm run build` 和 `npx cap sync`。Web 同源构建不设置此变量。

iOS 工程在 `client/ios/`，同步后需在 macOS 使用 Xcode 完成签名、构建与设备验收。当前应用 ID `app.dolldocument.wiki` 为开发配置，商店发布前需确认归属和签名。

## 实现范围

- `backend/wiki/catalog.py`：新增只读 `GET /api/v1/catalog/`，返回公开节点、父级关系、有效规格、来源及尺寸字典。只考虑已上架父级。直接值优先，零与明确的否、不可用不被覆盖；相同规格可继承，不同规格并列，不挑选。旧详情 API 保持原始录入语义，介绍、图片、相关版本等按需获取。
- `client/src/catalog.ts`：构建公共检索索引，按名称、祖先名称、类型与文字规格搜索。可按一项尺寸上下限和对象类型筛选，依据有效值。当前目录 JSON 约 176 KB，整体读取适合此规模；增长后应改为增量索引或服务端查询。不是全站所有字段的全文搜索。
- `client/src/main.tsx`：Ionic 只承担页面容器、路由栈、生命周期及转场。React + TypeScript + Vite、Capacitor、TanStack Query、UnoCSS、本地 Iconify Lucide、适配的 shadcn/ui Button 和 Radix 浮层。`Browse.tsx`、`Detail.tsx`、`ui/` 分离查询、详情和基础交互。纯白背景，未开放的模块不提供假入口。
- 缓存仅服务于公开查询，保存在本机，浏览记录最近 40 条。断网时可能看到旧版内容，恢复连接后刷新。不要将未来的个人资料直接写入公共缓存。

## 验证记录

- Django：`python backend/manage.py test wiki`，13 项通过，含父级可见性、零值、明确否、跨级来源与多规格冲突。
- 生产 Web 构建通过。Vite 提示主包大于 500 KB，后续应按路由分包并检查 Ionic 运行时体积。
- Playwright 在生产预览与真实开发库上 9 项通过。覆盖 320、390、768、820、1280 像素宽度，检索、关系跳转、返回、筛选、对比、历史、多规格展示及 API 断连。测试依赖当前校对目录样本，数据变更时需复核断言。运行开发服务器后在 `client/` 执行 `npx playwright install chromium` 和 `npm test`。可通过 `WIKI_WEB` 指定服务器、`CHROMIUM` 指定浏览器路径。
- Android 和 iOS 的 `cap sync` 成功；Android Debug 构建与 Gradle 单测任务成功。未连接 Android 设备，没有做真机交互测试；Windows 未执行 Xcode 构建。未发布到应用商店，也未部署公网服务。

## 后续工作与已确认规则

1. **维护**：邮箱公开注册；统一客户端按权限提供编辑和审核。注册用户均可提交，管理员也走提交与审核，可自审。需保存每次修改、基线版本、审核人和冲突处理。现阶段目录编辑仍使用内部 Django Admin。
2. **仓库**：实际记录与动态汇总分离。按状态查看全部、人偶、独立部件、含人偶组成的部件合计。实际数量按人偶数量乘单只所含数量累加，未录入组成不推测。只能在独立拆分流程中扣减人偶，显著列明将移除的人偶、数量和入库部件，允许补自定义部件，确认后原子执行。旧后端的批量展开按去重处理，不能直接充当新流程。
3. **搭配**：新方案默认公开，可改私有；旧私有方案不变。直接发布，无需审核，支持点赞收藏，无评论或自由发帖。当前后端仍是旧私有默认，尚未启用新发布流程。仓库隐私保持默认隐藏。
4. **导航**：这一版只展示可用入口；随个人与搭配能力上线，回到探索、图鉴、搭配、我的，最近浏览移入个人空间，对比作为辅助工具。文案可轻松，不在按钮旁加说明书式权限注释。
