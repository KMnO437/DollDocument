# DollDocument · 人偶档案

Vue 3 / TypeScript / Vite 前端与 Django / DRF 后端。同域发布，SQLite 是图鉴和已保存搭配的唯一运行时数据源。游客草稿仅留在当前浏览器；登录后可以显式保存多个私有方案。没有 App、公开分享或离线同步。

- `frontend/`：Vue 源码，原图迁到 `public/catalog/`，构建到 `frontend/dist/`。
- `backend/`：Django Admin、API、SQLite migrations 和固定 UUID 的种子数据。
- `deploy/`：Linux systemd 与现有 Nginx 反代示例。
- 根目录 `dist/` 是**不联网的旧站档案**，不是生成目录；两份 Excel 提取脚本仅作迁移参考。旧 Worker、D1/R2 接入、录入页及托管配置已移除，可由 Git 历史追溯。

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

Windows PowerShell 下使用 `py -m venv .venv`、`.venv/Scripts/python.exe` 和 `$env:DOLL_DEBUG='1'`（无需激活 venv），npm 如被脚本策略拦截可用 `npm.cmd`。默认开发状态位于 `.local/db/db.sqlite3` 和 `.local/media/`；不要启用 DEBUG 对外服务。

在另一个终端：

```sh
cd frontend
npm ci
npm run dev
```

访问 <http://127.0.0.1:5173/>；管理入口为 <http://127.0.0.1:5173/admin/>。Vite 代理保留浏览器 Host，Django 据此校验 CSRF。请统一使用同一个主机名（如 `127.0.0.1`，不要在同一个登录流程中混用 `localhost`）。管理员可在 Admin → 用户创建普通账号，设密码但不授予 staff/图鉴权限。Admin → 图鉴部件可编辑目录、上传 JPEG/PNG/WebP；服务端检查文件内容、大小、尺寸并重新编码，文件名由服务端生成。图鉴详情格式见 API 文档。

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

浏览器测试启动临时 SQLite 和媒体目录，使用 15173/18080 端口，不读写开发或线上数据库。可用 `DOLL_TEST_PYTHON` 指定 Python 可执行文件绝对路径；`DOLL_TEST_CHROMIUM` 可指定已安装的 Chromium 可执行文件。

详细说明：[API 契约](docs/api.md) · [Linux 部署、备份与回滚](docs/deploy.md) · [旧数据和草稿迁移 / 切换验收](docs/migration.md)。
