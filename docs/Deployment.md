# Linux 单机部署

源码位于 `/opt/dolldocument`，虚拟环境 `.venv`。创建非登录服务用户 `dollwiki`，代码只读。以该用户管理数据，生产环境不得开启 `WIKI_DEBUG`。本例使用 HTTPS 终止于同机 Nginx，Gunicorn 仅监听回环地址。

1. 安装 Python 3.12–3.14、Nginx、ACL 工具。在项目根目录建立虚拟环境并安装 `backend/requirements.txt`。复制 `deploy/dolldocument.env.example` 至 `/etc/dolldocument/wiki.env`，限制读取权限，设置实际域名和随机密钥（可用 `python -c 'import secrets; print(secrets.token_urlsafe(64))'` 生成）。管理命令与 systemd 须使用相同环境。
2. 以 `dollwiki` 创建 `/var/lib/dolldocument`（0700），按[数据管理](DataManagement.md)初始化或恢复。升级时先完整备份，停服后运行 `python backend/manage.py migrate --noinput`。执行 `python backend/manage.py collectstatic --noinput` 和 `python backend/manage.py check --deploy`。
3. 将 `deploy/dolldocument.service` 安装到 `/etc/systemd/system/`，执行 `systemctl daemon-reload` 和 `systemctl enable --now dolldocument`。将 `deploy/nginx.conf.example` 包含在已有证书的 HTTPS server 内，并将 HTTP 重定向至 HTTPS。代理必须覆盖 `X-Forwarded-Proto`；不使用可信代理时关闭 `WIKI_TRUST_PROXY_HTTPS`。更改目录时同步修改两个 alias。
4. 仅给 Nginx 工作用户（例 `www-data`）数据根目录穿越权、静态和图片目录读取权，**不要授权 SQLite 或备份目录**。初次部署、切换恢复目录后执行：

```sh
cd /var/lib/dolldocument
mkdir -p objects static
chown dollwiki:dollwiki objects static
setfacl -m u:www-data:--x .
setfacl -R -m u:www-data:rX objects static
find objects static -type d -exec setfacl -m d:u:www-data:rx {} +
nginx -t && systemctl reload nginx
```

目录及图片用 `GET /api/v1/{brands,projects,dolls,parts}/` 和返回的 `image_url` 访问。图片 URL 对应业务引用，不是文件路径。Django 判断权限后使用 `X-Accel-Redirect`；直连 `/_objects/…` 必须 404。验证上架图片可读、未授权方案和仓库图片不可读，检查新上传图片权限。禁止将数据根目录作为站点根目录。

HSTS 默认仅作用于本站。`check --deploy` 会提示 W005 和 W021；仅当全部子域均长期支持 HTTPS，且域名负责人确认预加载策略后，才考虑启用包含子域及预加载选项。

有 `wiki.add_image` 权限的 staff 可向 `/api/v1/staff/images/` 提交 multipart 图片（字段名 `upload`），作为内部资产留存。词条配图请在客户端提交，审核通过后才公开。Nginx 请同步示例的 14m 请求体限制及真实来源地址转发；应用内限流按进程计，公网部署还应在入口对注册、登录和图片上传统一限流。图片资产页显示目录引用和受限预览。相同内容共用文件，用户图片与目录图片分开登记。不要按单条引用手动删除共享文件。
