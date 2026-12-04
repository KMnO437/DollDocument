# Linux 部署、备份与回滚

## 发布到自己的反代

以下是独立主机名与路径的示例，不覆盖代理全局配置、不占用其他服务端口。生产不运行 Node/Vite、Django runserver、Worker 或额外中间件。示例用两个同步 Gunicorn worker，先观测内存、SQLite 锁等待、响应延迟和磁盘占用，不按 6 核盲目增加 worker。

1. 在开发机或 CI 执行 `cd frontend && npm ci && npm run build`。将 `frontend/dist/`（含 `catalog/`，不是根目录 `dist/`）随相同 Git 版本放入新的 `/srv/dolldocument/releases/<release>/frontend/dist/`。发布树还需后端源码与种子、`frontend/public/catalog/`（导入时校验原图是否存在），不传 `node_modules/`。
2. 用专用系统账号 `dolldocument` 运行服务。在**实际 release 目录**创建独立 Python venv 并安装 `backend/requirements.txt`，再将 `/srv/dolldocument/current` 指向该 release。发布树由部署账号管理，服务账号与代理只能读必要内容；代理必须可遍历父目录。
3. 从 [环境变量示例](../deploy/dolldocument.env.example) 安装 `/etc/dolldocument.env`（root、0600）。填写正式主机名、HTTPS 域名和随机密钥（可用 `python3 -c 'import secrets; print(secrets.token_urlsafe(64))'`），升级时不要换密钥。示例目录的创建与代理读取授权如下（按实际代理账号替换 `www-data`，使用系统的 ACL 工具）：

```sh
sudo install -d -m 0755 /var/lib/dolldocument
sudo install -d -o dolldocument -g dolldocument -m 0750 /var/lib/dolldocument/{db,media,static}
sudo setfacl -m u:www-data:rx,d:u:www-data:rx /var/lib/dolldocument/{media,static}
```

4. 首次初始化：以 root 在 shell 装载配置、将环境传给专用账号执行管理命令。该命令组只操作本应用路径：

```sh
cd /srv/dolldocument/current
set -a
. /etc/dolldocument.env
set +a
doll_manage() { sudo -u dolldocument --preserve-env=DOLL_DEBUG,DOLL_SECRET_KEY,DOLL_ALLOWED_HOSTS,DOLL_CSRF_TRUSTED_ORIGINS,DOLL_DB_PATH,DOLL_MEDIA_ROOT,DOLL_STATIC_ROOT "$PWD/.venv/bin/python" "$PWD/backend/manage.py" "$@"; }
doll_manage check --deploy
doll_manage migrate
doll_manage import_catalog
doll_manage createsuperuser
doll_manage collectstatic --noinput
# 现有静态目录的各级路径均须可读；collectstatic 后补齐 ACL：
setfacl -R -m u:www-data:rX /var/lib/dolldocument/static
```

本示例在本站启用 HSTS，不启用 `includeSubDomains` 或 `preload`，避免替其他主机声明强制 HTTPS；`check --deploy` 因此会给出对应的 W005/W021 提示。

5. 安装 [systemd 示例](../deploy/dolldocument.service)，先确认 `127.0.0.1:8041` 未被占用，按需调整 unit 和反代的上游。执行 `systemctl daemon-reload` 并启动 `dolldocument.service`。将 [Nginx 示例](../deploy/nginx.conf.example) 合入**现有反代**的该站配置，配置 TLS 证书与 HTTP → HTTPS；通过 `nginx -t` 再按当地流程 reload。其他代理需等价配置：保留 Host、由可信代理覆盖 X-Forwarded-Proto（只在 TLS 请求设为 https），Django 只监听回环，不能从公网绕过代理。不要缓存身份 API、个人方案或 Admin。登录对来源 IP 限速；若有前置代理，先正确配置可信真实 IP。上传入口总请求上限 6 MiB，公开媒体仅提供服务生成的 JPEG 路径，不执行用户文件。
6. 检查本域 HTTPS、API JSON、仓库图片、Admin 样式、上传图片、两个用户的数据隔离。检查 `journalctl -u dolldocument.service`、反代日志与目录 ACL。可定期以应用身份运行 `manage.py clearsessions`；监控磁盘，图片替换/清空不会自动删除旧文件，清理前先备份并核对数据库引用，避免删除仍需要的历史图片。

## 更新代码

先备份 SQLite 和媒体、保存当前发布指针；新 release 中安装依赖、构建产物，停此应用后执行新版 `migrate` / `collectstatic`，再切换 release 并启动验收。保持 `db/` 与 `media/` 在独立挂载或持久化目录；不把它们写进 Git、构建产物或 `rsync --delete` 的目标。**正常升级不重播种子**；导入命令检测到现有记录被人工修改会报告并回退，不覆盖管理员内容。

## 配对备份与恢复

小站优先做短暂停机一致性备份。以 root 执行，预留空间并选无写入窗口；只停 DollDocument，暂停任何同时写库的维护脚本。示例依赖 SQLite CLI 和 GNU tar：

```sh
umask 077
backup="/var/backups/dolldocument/$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 0700 "$backup"
systemctl stop dolldocument.service
sqlite3 /var/lib/dolldocument/db/db.sqlite3 ".backup $backup/db.sqlite3"
sqlite3 "$backup/db.sqlite3" 'PRAGMA integrity_check;'  # 必须为 ok
tar --acls -C /var/lib/dolldocument -czf "$backup/media.tar.gz" media
readlink -f /srv/dolldocument/current > "$backup/release-path"
(cd "$backup" && sha256sum db.sqlite3 media.tar.gz release-path > SHA256SUMS)
systemctl start dolldocument.service
```

备份应与对应 Git 版本/构建产物配套，密钥与 env 单独加密保存。将备份复制到受控站外存储，限制访问和保留期，定期做恢复演练。不要在运行时直接复制 SQLite 主文件（可能漏掉事务日志）。

恢复时先校验 `(cd "$backup" && sha256sum -c SHA256SUMS)` 及库完整性，仅解包可信归档到临时目录检查媒体。停止本应用后，将当前 **整个** `db/`（含可能的 sidecar）与 `media/` 改名留存，重建空目录，将备份 SQLite 装为 `db/db.sqlite3`（应用所有，0600），媒体解到空目录并恢复应用用户、代理 ACL、目录权限；不要混合两份快照。选择与快照兼容的 release 和 env，重新 collectstatic，启动并复查目录数、图片与登录方案。密钥改变时需要重新登录。

## 回滚选择

- 仅代码回滚且数据库 schema 明确兼容：保留当前库和媒体，切回上一 release 并重新收集匹配的管理静态资源；否则使用和上一版匹配的数据库/媒体快照。恢复前另存新状态；快照之后的写入不会自动合并。
- 首次从 Cloudflare 切换后如需退回旧站：恢复旧路由/DNS 到保留的旧发布，恢复旧端写入口前核对写入边界。新站新方案、账号及 Admin 修改不会回流旧 Worker；先备份和记录差异，不删除两端存储。仓库旧构建入口可从迁移前提交 `d8ee67f` 取回，在独立工作树操作，不倒退或覆盖新状态目录。
