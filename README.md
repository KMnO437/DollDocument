# DollDocument · 人偶档案

Vue 3 / TypeScript / Vite 前端与 Django / DRF 后端。同域发布，SQLite 是图鉴、图片二进制内容和已保存搭配的唯一运行时数据源。游客草稿仅留在当前浏览器；登录后可以显式保存多个私有方案。没有 App、公开分享或离线同步。

- `frontend/`：Vue 源码，构建到 `frontend/dist/`；不包含图鉴图片。
- `backend/`：Django Admin、API、SQLite migrations 和带历史标识的冻结目录种子。运行中的资源使用整数 ID。
- `deploy/`：Linux systemd 与现有 Nginx 反代示例。
- 旧站、重复图片和旧导入工具已从当前工作树移除，历史版本仍可追溯。

## 本地启动（空库）

需要 Python 3.12+、Node.js 22.12+（或 20.19+）和 npm。在仓库根目录：

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
export DOLL_DEBUG=1
python backend/manage.py migrate
python backend/manage.py import_catalog   # 首次：218 created, 0 unchanged.
python backend/manage.py import_catalog   # 再跑：0 created, 218 unchanged.
python backend/manage.py createsuperuser
python backend/manage.py runserver 127.0.0.1:8000
```

Windows PowerShell 下使用 `py -m venv .venv`、`.venv/Scripts/python.exe` 和 `$env:DOLL_DEBUG='1'`（无需激活 venv），npm 如被脚本策略拦截可用 `npm.cmd`。默认开发状态（含全部图片）位于 `.local/db/db.sqlite3`；不要启用 DEBUG 对外服务。首次播种会从固定 Git 历史读取 12 张原图并写入 SQLite；浅克隆或无 Git 发布包按[部署说明](docs/deploy.md#首次导入的图片来源)准备独立种子图片。正常服务运行不需要 Git 或任何图片目录。

在另一个终端：

```sh
cd frontend
npm ci
npm run dev
```

访问 <http://127.0.0.1:5173/>；管理入口为 <http://127.0.0.1:5173/admin/>。Vite 代理保留浏览器 Host，Django 据此校验 CSRF。请统一使用同一个主机名（如 `127.0.0.1`，不要在同一个登录流程中混用 `localhost`）。管理员可在 Admin → 用户创建普通账号，设密码但不授予 staff/图鉴权限。Admin → Catalog → Parts 的表格可横向滚动查看字段和图片；用表格上方的搜索与筛选（含待复核），点击缩略图在当前页放大。编辑页可修改目录、上传 JPEG/PNG/WebP；服务端检查文件内容、大小、尺寸并重新编码，字节直接写入 SQLite。图鉴详情格式见 API 文档。

## 验证与发布

```sh
# 仓库根目录；在上面的 Python 环境、DOLL_DEBUG=1 下
python backend/manage.py makemigrations --check --dry-run
python backend/manage.py test catalog
cd frontend
npm run build
npx playwright install chromium
npm run test:e2e
```

浏览器测试启动临时 SQLite，使用 15173/18080 端口，不读写开发或线上数据库。可用 `DOLL_TEST_PYTHON` 指定 Python 可执行文件绝对路径；`DOLL_TEST_CHROMIUM` 可指定已安装的 Chromium 可执行文件。

详细说明：[API v2 契约](docs/api.md) · [第二阶段模型与迁移报告](docs/phase2.md) · [Linux 部署、备份与回滚](docs/deploy.md) · [更早的旧站数据与草稿](docs/migration.md)。
