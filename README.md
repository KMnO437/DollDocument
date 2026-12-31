# DollDocument · 人偶 Wiki

`client/` 是移动优先的人偶图鉴客户端，`backend/` 是单服务器 Django / DRF 后端。SQLite 和图片在 Git 工作树之外，无需 S3。游客可查询上架资料和公开方案。登录后可管理仓库、收藏资料，在「方案」或资料页创建方案，或从「我的 → 资料维护」新增词条。目录投稿由管理员审核，方案默认公开、直接发布。

**[v0.6 交互重构与 Agent 交接](docs/Client-v0.6.md)** · [v0.5 搭配与社区](docs/Client-v0.5.md) · [v0.4 只读部件视图](docs/Client-v0.4.md) · [v0.3 个人空间与仓库](docs/Client-v0.3.md) · [B 阶段资料维护与升级](docs/Client-v0.2.md) · [查询版与备份恢复](docs/Client-v0.1.md)

## 一键启动开发环境（Windows / macOS / Linux）

首次使用需准备 Python 3.12–3.14、Node.js 22.12+、项目 `.venv` 和开发数据库（见下文），并在 `client` 目录运行一次 `npm ci`。macOS / Linux 创建虚拟环境用 `python3 -m venv .venv`，安装依赖用 `.venv/bin/python -m pip install -r backend/requirements.txt`。

在项目根目录运行，无需激活虚拟环境：

```sh
python start-dev.py
```

macOS / Linux 可用 `python3 start-dev.py`，Windows 也可双击 `start-dev.cmd`。默认使用 `../DollDocument-Data/dev`，不读取外部 `WIKI_STATE_DIR`。可用 `--data-dir` 指定其他开发目录，用 `--no-open` 禁止自动打开浏览器。启动器会先检查数据库，发现待执行的迁移时列出计划并停止，不会自动迁移或初始化数据库。请先备份，确认 `WIKI_STATE_DIR` 指向提示中的开发库所在目录，再运行 `python backend/manage.py migrate` 并重新启动。

Django 从 8000、Vite 从 5173 开始分别查找可用端口（各最多 100 个），仅监听本机。前端代理自动跟随后端端口，以终端打印的访问地址为准。按 Ctrl+C 同时停止两个服务，不会结束其他占用端口的程序。

## 单独运行客户端

按下节启动后端后，在另一个终端运行：

```powershell
cd client
npm ci
npm run dev
```

使用 Node.js 22.12+，默认访问 `http://127.0.0.1:5173`。Vite 将 `/api/` 代理到 `http://127.0.0.1:8000`，可用 `WIKI_PROXY` 指定本地后端。正式 Web 部署使用同源 API；原生端配置、测试和打包见交接说明。

## 本地启动（PowerShell，Python 3.12–3.14）

在仓库根目录执行。首次安装：

```powershell
python -m venv .venv
.venv/Scripts/python -m pip install -r backend/requirements.txt
```

每次打开终端设置环境：

```powershell
$env:WIKI_DEBUG='1'
$env:WIKI_STATE_DIR=[IO.Path]::GetFullPath("$pwd/../DollDocument-Data/dev")
$p='.venv/Scripts/python.exe'
```

- 如果已经有 `dev/wiki.sqlite3`，直接使用。不要再次初始化或导入。
- 若要从可信目录快照建立开发库，先运行 `& $p scripts/sync_dev.py ../DollDocument-Data/catalog-v1 --dev $env:WIKI_STATE_DIR`。快照独立交付，不在 Git 中。
- 若要从空目录起步，跳过同步。`migrate` 会创建结构及基础字典，不会载入业务数据。手工创建的目录不允许被同步工具覆盖。

```powershell
& $p backend/manage.py migrate
& $p backend/manage.py createsuperuser  # 仅首次或刷新快照后需要
& $p backend/manage.py runserver 127.0.0.1:8000
```

访问 [管理后台](http://127.0.0.1:8000/admin/) 或 [人偶目录](http://127.0.0.1:8000/api/v1/dolls/)。管理后台使用 Django 会话与 CSRF，客户端使用独立的短期 Bearer 凭证。测试：`& $p backend/manage.py test wiki`。

客户端的部件、企划和人偶尺寸都以毫米录入（如 `12.3`），最多一位小数。未知尺寸不建记录，`0` 表示实测零值。API 返回 `value_mm`，目录列表及详情的 `favorite_count` 是当前对象的收藏数。

**使用新数据库，不要将旧 v2 或校对库接到新迁移基线。** 旧源代码保留于 Git 提交 `2d5cb66`。新基线只接收目录快照，不兼容旧库的迁移历史。

- [业务需求](docs/DBDoc.md) · [数据与备份](docs/DataManagement.md) · [单机部署](docs/Deployment.md)
