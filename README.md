# DollDocument · 人偶 Wiki

单服务器 Django / DRF 后端。SQLite 和图片在 Git 工作树之外，无需 S3。游客可浏览上架目录；编辑使用 Django Admin。当前不包含前端。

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

访问 [管理后台](http://127.0.0.1:8000/admin/) 或 [人偶目录](http://127.0.0.1:8000/api/v1/dolls/)。登录使用 Django 会话；写请求须带 CSRF。测试：`& $p backend/manage.py test wiki`。

后台的部件、企划和人偶尺寸都以毫米录入（如 `12.3`），最多一位小数。未知尺寸不建记录，`0` 表示实测零值。API 返回 `value_mm`，目录列表及详情的 `favorite_count` 是当前对象的收藏数。

**使用新数据库，不要将旧 v2 或校对库接到新迁移基线。** 旧源代码保留于 Git 提交 `2d5cb66`。新基线只接收目录快照，不兼容旧库的迁移历史。

- [业务需求](docs/DBDoc.md) · [数据与备份](docs/DataManagement.md) · [单机部署](docs/Deployment.md)
