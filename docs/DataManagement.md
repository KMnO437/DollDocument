# 数据管理

`WIKI_STATE_DIR` 下的 `wiki.sqlite3` 和 `objects/` 是一份数据。`static/` 可由 collectstatic 重建。开发模式未指定目录时默认 `~/DollDocument-Data/dev`；生产必须指定独立目录。禁止多个环境共用同一个目录。以下命令从仓库根目录执行，使用已激活的虚拟环境和对应环境变量。

## 首次交付

`catalog-v1/` 是独立交付的创世快照。包含 78 品牌、192 企划、6 人偶、201 部件、5 个人偶部件关联、201 个企划部件关联、2,421 条尺寸、72 项字典（含补全的 40 项）、608 条有效历史映射及 12 张原图。9 张未引用图不自动挂到实体。17 条仅证据记录和 65 条退役映射不入库。旧用户内容不迁移。

从 `0005_brand_description` 起，目录快照包含品牌简介。导入创世快照或 `0003_hairstyle_presets` 快照时，缺失的品牌简介初始化为空字符串。

创世快照只含已经关联的 8 个发型标签。首次升级或导入没有 `schema` 字段的旧快照时，迁移 `0003_hairstyle_presets` 按对象类型、类别和规范化名称补齐人偶、部件各 17 个预设，保留原标签 ID 和所有关联。新导出的快照带 `schema` 标记，导入时以快照的标签库为准，不会复活管理员删除的预设。

在**全新空数据目录**执行：

```sh
python backend/manage.py migrate --noinput
python backend/manage.py wiki_data import /srv/import/catalog-v1
python backend/manage.py createsuperuser
```

只从可信来源读取快照。清单校验用于发现损坏，不代表来源认证。导入拒绝非初始字典、已有用户及非空目录。请勿向运营中的库重复导入。导入失败会回滚数据库，暂存目录内可能有无引用文件；丢弃该暂存目录后重新尝试。上线后仅生产库是权威数据源。

## 生产 → 开发（手动）

在服务器导出到**不存在**的新路径：

```sh
python backend/manage.py wiki_data export /srv/exports/catalog-001
```

仅导出目录表、字典、标签、历史标识和目录图片；不导出账号、方案、仓库、个人图片、收藏、投票或会话。包括未上架和未引用目录资产，不能放在公开 Web 目录。快照含 `manifest.json`、`catalog.json`、`objects/`；清单最后写入。仅授权开发者通过 SSH 读取导出目录，不需要访问生产库。

本地停止开发服务后执行（需 OpenSSH 客户端，也可将来源换成本地快照目录）：

```sh
python scripts/sync_dev.py wiki-export@host:/srv/exports/catalog-001 --dev ../DollDocument-Data/dev
```

脚本读取 JSON，按 SHA-256 复用本地完好图片，只传输缺失或损坏的图。先在同一文件系统临时建库、导入和校验，再将旧开发目录改名为 `.backup-时间戳` 并切换；仅允许新路径或脚本已标记的 `.development` 目录。切换失败检查同级备份，必要时停服手动改回。开发账号和临时改动不会合并，刷新后重新创建管理员。确认无误再自行清理旧副本。没有回写生产的操作。

## 完整备份与恢复

Windows、macOS、Linux 均可从项目根目录运行。未激活虚拟环境时，脚本自动使用项目 `.venv`，找不到时使用当前 Python。所用环境须已安装后端依赖：

```sh
python scripts/backup.py
```

输入 `1` 备份、`2` 恢复、`0` 退出。所有手动输入的路径均相对于项目根目录，不用加引号。回车使用默认值，最后输入 `y` 确认，否则取消。

- 备份：源目录默认取当前环境的 `WIKI_STATE_DIR`，未配置时使用 `../DollDocument-Data/dev`。确认来源后，自动压缩为单个 `../DollDocument-Data/backups/wiki-日期-时间.zip`，只需保存此文件。ZIP 未加密。
- 恢复：按编号选择 ZIP 文件或旧版备份目录，也可手动输入相对路径。ZIP 自动解压至临时目录，校验后恢复，操作结束清理临时文件。请预留解压和恢复两份数据的空间。默认恢复到 `../DollDocument-Data/recovery/wiki-日期-时间/`，不覆盖、不自动切换。

自动化任务仍可使用原目录格式命令（需配置 Django 环境，不自动压缩）：

```sh
python backend/manage.py wiki_data backup ../DollDocument-Data/backups/wiki-001
python backend/manage.py wiki_data restore ../DollDocument-Data/backups/wiki-001 --destination ../DollDocument-Data/recovery/wiki-001
```

完整备份含私有信息，须限制权限、加密异地保存，不能给开发人员代替目录快照。SQLite 在线备份建立一致性副本，然后复制数据库记录对应的不可变图片；期间不要手动清理文件。保留对应代码版本，另外安全保存环境配置。定期在隔离目录演练。

恢复使用与备份匹配的代码、新目录，校验清单、数据库和图片；失败时不要切换。停服后将 `WIKI_STATE_DIR` 切至恢复目录，按部署文档检查权限、静态文件及 Nginx 别名，验证登录和图片后再开放。保留原目录以便回退。
