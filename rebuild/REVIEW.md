# 目录校对台交付

目标是**从混录的旧资料找回人偶，重建企划、人偶和部件的关系**，不是把旧表逐行改类型。代码和目录证据已随本目录交付；不需要从旧电脑复制数据库才能开始校对。

## 拉取后在新电脑启动（PowerShell）

```powershell
cd rebuild
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
$env:WIKI_DEBUG = '1'
$env:WIKI_STATE_DIR = Join-Path (Get-Location) '.local/review'
Remove-Item Env:WIKI_S3_BUCKET -ErrorAction SilentlyContinue
.venv/Scripts/python.exe manage.py migrate
.venv/Scripts/python.exe manage.py bootstrap_review
.venv/Scripts/python.exe manage.py createsuperuser
.venv/Scripts/python.exe manage.py runserver 127.0.0.1:8003
```

打开 `http://127.0.0.1:8003/review/`，使用刚创建的超级管理员登录。Linux/macOS 用 `.venv/bin/python` 并 `export WIKI_DEBUG=1 WIKI_STATE_DIR="$PWD/.local/review"`。后续启动仅需设置环境变量并运行 `runserver`，不要重复执行 `bootstrap_review`。

本地校对副本在 `.local/review/`，包括数据库、图片、操作记录和本地账号；它们**不属于 Git 文件**。跨机器继续已经完成的人工校对时，要用私有渠道复制一致性 SQLite 备份和 `objects/`，Git 只能重建这批未校对草稿。旧工作站上的 `rebuild/.local/wiki.sqlite3` 仍原样保留。也可以从私有 v2 备份创建独立校对副本：对空目标执行 `restore_v2 <backup>` 再执行 `prepare_review --confirm-review-copy`，不要与 `bootstrap_review` 混用；有既有正式人偶、仓库或目录收藏时，命令拒绝初始化。

## 实际如何核对

1. 待核对列表搜索旧 ID、旧标签、名字或旧字段。在同一候选组内并排看原始资料和可编辑的部件名称与分类。
2. 可新建企划或人偶，也可选已有对象。只有人偶名字确定时可以先新建独立人偶；只知道部件属于企划时，不必猜人偶。新建企划可选已有品牌或新建品牌。
3. 逐条选择：独立部件、关联企划、关联人偶、仅作证据（不公开误录部件）、或留待确认。每次只确认已确定的那几条。用旧图作为新人偶主图时须手动指定该组里带图的旧记录 ID。
4. 点击「预览改动」查看要写入或上架的对象，再点「确认入库」。修改表单须重新预览。成功后入库记录列出来源、变更前后以及校对备注。未选记录不变。`/admin/` 可对误录结果手工更正或软删除。

优先可搜「雪见」「幸子」「Layla」「邦倪1-街头出游」。前三种是跨记录同名线索，最后一种提醒不要以素体名误建人偶。同名只是候选，未做自动合并。所有 218 条已导入目录记录都生成了待确认项，共 211 组；校对库起始公开目录为空。分组依据是旧款名、标签、旧分类及原有归属线索，带少量明确记录的人工可核查提示，不调用外部模型或搜索服务，也没有认定真实人偶数。

## 证据与范围

- `evidence/catalog-export.json`：235 条目录来源记录（包含 218 条旧部件、品牌、企划和图片元数据）及 673 条资源标识；不包含账号、密码哈希、会话或方案。218 条内容和既有 Git seed 一致；12 张图片经 SHA-256 与 Git 历史原件逐张核对。
- `evidence/sources.json` 与同目录的 JS/JSON：从 Git 历史找回的最早可见的目录数组、旧入稿参考，以及一期目录 seed。**没有找到更早的生产单表数据库备份。** `rooted-drafts.json` 是早期草稿参考，没有视为 218 条现行目录的一部分，不自动变成公开目录。
- 旧原文、图片和历史 ID 保留；未转成结构化尺寸的原值继续只作证据。尺寸编辑和复杂的改判/撤回未做进校对台，暂走 Django 管理后台；后台更正不会改写校对历史，也不会自动把一条已审核记录放回待审队列。没有自动向原库回写、没有生产部署或 S3 实测。
