# Doll Wiki 后端交付

此目录可单独复制使用，不依赖外层旧仓库、前端、旧代码或 Git。它是新 Django/DRF + SQLite 项目，不提供旧 v2 槽位 API，也不改动旧数据。需求以人工评审的 `docs/DBDoc.md` 为准。

**要校对旧数据？** 先看 [目录校对台交付](REVIEW.md)。Git 中的目录证据可直接重建候选草稿，不需要带账号的旧数据库。

## 本地启动

要求 Python 3.12+。在本目录创建并激活虚拟环境后执行：

```powershell
python -m pip install -r requirements.txt
$env:WIKI_DEBUG = '1'
python manage.py migrate
# 全新站点才先建管理员；要恢复旧库时，先恢复，再按需创建管理员。
python manage.py createsuperuser
python manage.py runserver
```

Linux/macOS 把环境变量设置改成 `export WIKI_DEBUG=1`。开发数据库和本地图片默认在 `.local/`，不属于交付文件。目录数据及规格、字典、标签等由 `/admin/` 管理。用户用 Django 会话登录（`/auth/login/`）；API 写操作带 CSRF，应用不开放自助注册。 Django 用户的密码、邮箱和权限可通过 Admin 管理。

## 恢复旧站 v2 数据

1. 从**可信旧站**生成 SQLite 一致性备份。在线库请用 SQLite Backup API 或协调停写后备份，不要直接复制正在启用 WAL 的单个主文件。备份含用户密码哈希，请限制读权限。恢复命令只读打开备份，不修改源 DB 或移除旧 BLOB。
2. 配置一个**全新的** `WIKI_STATE_DIR` 与目标存储；执行 `python manage.py migrate`，不要先建用户或录数据。
3. 执行 `python manage.py restore_v2 /path/to/v2-backup.sqlite3`。必须是已经含新整数 ID 和图片 BLOB 的旧 v2 库，不接受更早的路径图片库。成功后输出数量和复核摘要；在 Admin 的 `Legacy record`、`Legacy identifier` 中可按旧表、ID 查看原始记录、复核原因和 ID 映射。恢复命令不对已有数据的目标做增量合并；重试使用新的空库。
4. 核对摘要、抽查规格原值和图片、用恢复后的账号验证方案仅本人可访问，再切流。保留原备份直到验收；如要回滚，切回旧系统，或更换为恢复前的新站数据库和对应的图片备份。命令遇到错误回滚 SQLite，并尝试删除此次写入的对象；中途进程被强制终止或对象删除失败时，按日志/对象清单清理，不要先清理旧库。

**恢复口径：**保留品牌、企划、人偶、部件、用户和方案等受支持记录的整数 ID；旧站部件标识、UUID 和已删除方案的映射也保留，不会将已删除方案的映射指向新建方案。方案条目按原槽位顺序与位置排成自由列表，保留原槽位证据，不再限制重复部件。旧方案及仓库隐私开关默认隐藏。用户保留 Django 密码哈希、用户组、标记和可精确匹配的 Django 内置权限；旧业务权限不猜测映射，需按新角色重配，不恢复旧会话。只恢复已明确的企划关联；重复的人偶部件关系合并。旧部件的完整 `details`、来源和复核说明保存在内部证据表，不公开。

明确对应的 cm 值乘 100 按四舍五入转 `0.1mm` 精度整数存储（展示仍为 `mm`，整数显示整数），非 0.1mm 整数倍的原精度写备注。斜线多值、参考头围，以及定义尚不等价的 `height`（旧 UI 指不含头身高）、`arm` / `armWithHand`（旧 UI 按是否含手区分）保留原文，等人工确认后再录入新尺寸；不按猜测拆分或改标签。图片逐张验证格式、回读大小和 SHA-256 后才提交新库。

**本地演练结果：**旧库实际恢复 1 位用户、1 个品牌、4 个企划、218 个部件、6 条直接企划部件关系、2,135 条尺寸和 12 张图片；保留 445 条此前的部件历史标识（另记录 218 条 v2 整数 ID）。旧库没有人偶及方案；另外用合成旧库测过旧方案、删除映射、权限迁移及图片失败回滚。原 SQLite 的 SHA-256 在演练前后相同。演练使用本地对象目录，未连生产库或真实 OSS/S3。

## API 摘要

以下路径均以 `/api/v1/` 开头；列表分页。JSON 用于常规写操作，上传图片时用 multipart 表单字段 `upload`，可通过 `remove_image` 移除自定义图片引用。

| 路径 | 用途 |
| --- | --- |
| `brands/`、`projects/`、`dolls/`、`parts/`，以及各自 `/{id}/` | 公开目录，支持名称 `?q=`；企划、人偶和部件列表支持重复传入 `size=chest:95:105&size=waist:60.5:60.5`（mm，支持 0.1mm 精度，边界可留空）。多条件必须由同一个尺寸版本满足。 |
| `dictionaries/` | 在用系统字典；历史规格仍能读取已停用字典项。 |
| `plans/`、`plans/{id}/`、`plans/{id}/items/`、`plans/{id}/items/{item_id}/` | 方案及自由条目的读取和创建者写入；`?mine=1` 仅列出本人方案。 |
| `parts/{id}/plans/` | 反查当前用户有权看到的方案。 |
| `me/`、`users/{id}/` | 自己的资料和隐私开关；公开资料不返回邮箱、注册时间等私有字段。 |
| `warehouse/`、`warehouse/{id}/` | 本人仓库。目录条目按同对象、同状态合并数量，保留原有条目的备注和可见性。将数量改为 0 会移除条目。 |
| `warehouse/add/` | POST；传 `target_type`（`project` 或 `doll`）、`target_id`、`expand`、可选 `status` 和 `quantity`。`expand=false` 添加对象本身，`true` 只添加关联人偶及部件或人偶部件，合并去重、事务写入。 |
| `users/{id}/warehouse/` | 公开仓库，必须总开关与单条开关同时开启，且目录对象仍公开。 |
| `favorites/`、`favorites/{id}/` | 本人收藏，POST 提交 `target_type`、`target_id`；DELETE 取消。没有公开收藏清单。 |
| `entity-tags/{id}/vote/` | PUT `{"value":1}` 或 `{"value":-1}`，DELETE 撤回；具备 `wiki.weighted_tag_vote` 权限时权重为 2，否则为 1，投票时记录权重。 |
| `staff/images/` | 具有 `wiki.add_image` 的后台人员 POST 上传目录图，用响应里的 ID 在 Admin 选择图片。 |

图片接口用资源 ID 定位关联记录并检查访问权，API 不返回存储对象键。生产桶必须是私有的；没有把开发图片目录挂载成公开静态路径。

## 生产配置与验证

- `WIKI_SECRET_KEY`：长随机密钥。`WIKI_ALLOWED_HOSTS`：逗号分隔的域名；生产不打开 `WIKI_DEBUG`。
- `WIKI_STATE_DIR`：预先创建、独立于代码的可写状态目录，存放 SQLite 和 `collectstatic` 输出。
- `WIKI_S3_BUCKET`：私有桶；`WIKI_S3_REGION` 和 `WIKI_S3_ENDPOINT` 按供应商配置。Boto3 使用标准 AWS 凭据链；只授予该环境所需的对象读写和恢复清理权限。图库由应用读取并返回，不直接公开桶。

## 给 AI 协作者的约定

- 需求唯一权威来源是仓库根目录的 `docs/DBDoc.md`；修改表结构或接口时需同步更新该文档与迁移。
- 规格客观特征使用非空枚举（`pending / yes / no / na / other`），规格字典属性内置 `pending`（待补充）和 `na`（不可用）选项，不另设 `NULL` 或独立状态表。
- 人偶/企划尺寸直接关联 `EntitySpec -> SpecMeasurement`，不再使用 `SpecVariant`；多版本素体/替换件作为独立 `Part` 录入并通过 `parts.related_part_ids` 关联。
- 实体页面不允许自定义标签；所有标签分类和标签均在 `/review/tags/`（或 `/admin/`）的标签库统一维护，实体录入时只选择已有标签并可标记推荐。
- 使用生产 WSGI 服务挂载 `dollwiki.wsgi:application`，执行 `python manage.py collectstatic`。若由反向代理终止 HTTPS，仅在代理会覆盖客户端的 `X-Forwarded-Proto` 时启用 `WIKI_TRUST_PROXY_HTTPS=1`；按需用 `WIKI_CSRF_TRUSTED_ORIGINS` 设置空格分隔的 HTTPS 来源。
- 必须**同时备份 SQLite 与对象桶**（最好启用版本控制），并抽查恢复。替换或删除引用不会立即物理清除对象；如要清理孤立图片，先做引用核对与备份。发布前应使用独立桶/前缀演练上传、读取、回滚和私有图片鉴权；应用不提供生产部署或切流脚本。

```powershell
$env:WIKI_DEBUG = '1'
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test
```
