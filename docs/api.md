# DollDocument HTTP API v1

同域 HTTPS，前缀 `/api/v1/`，保留末尾斜线。除图片下载外，使用 JSON；上传和图鉴写入只在 Django Admin，不属于 API。列表现阶段直接返回数组，未分页，尺寸条件在客户端计算。移动端可以复用资源和约束；本阶段没有移动端登录协议、跨域开放、JWT 或 App。

| 方法 | 路径（相对前缀） | 行为 |
| --- | --- | --- |
| GET | `catalog/` | 公开图鉴；可选 `?kind=body` 等单一分类 |
| GET | `catalog/{uuid}/` | 单个图鉴条目；不存在为 404 |
| GET | `catalog/{uuid}/image/` | 公开图片字节，使用实际图片 MIME 类型；不存在为 404 |
| GET | `me/` | 当前会话；游客也可取 CSRF 令牌 |
| POST | `login/` | `{"username":"…","password":"…"}`；成功返回新会话和新令牌，凭据错误返回 400 |
| POST | `logout/` | 退出并返回访客会话信息 |
| GET, POST | `plans/` | 列出本人方案；创建方案返回 201 |
| GET, PATCH, DELETE | `plans/{uuid}/` | 本人方案的读取、局部更新、删除（204）；别人的 UUID 和不存在均为 404 |

## 会话与权限

- 请求 `me/`，返回 `{"user":null,"csrf_token":"…"}` 或 `{"user":{"username":"…","is_staff":false},"csrf_token":"…"}`。保留 Django Set-Cookie；会话 Cookie 和 CSRF Cookie 不由前端 JS 读取。会话与个人搭配响应不应由代理缓存。
- 登录、退出、创建、更新、删除需发送 Cookie 和 `X-CSRFToken`；登录轮换令牌，之后使用登录响应的令牌。未登录访问个人搭配、CSRF 或权限不通过为 403（Django CSRF 中间件拒绝时可能为 HTML）；校验错误一般为 400。
- 方案归属按 Session 用户确定，客户端不能指定拥有者；普通用户不得修改图鉴。Admin 需要 staff 身份和 Django 模型权限（或超级用户），不是仅凭 API 响应里的 `is_staff`。

## 图鉴资源

字段：`id`（不透明 UUID）、`kind`（`body | special | skin | rooted | sculpted | face`）、`series`（企划）、`name`（款名，可空字符串）、`details`（按分类，字段可缺省）、`image_url`（同源路径/null）、`legacy_keys`（只用于迁移，不是主键；原版面妆名称也可能在这里作为旧草稿别名）。`image_url` 指向公开图片接口；原图和管理员上传均由 SQLite 的图片表提供，不引用构建目录、文件系统或外部图床。

| 分组 | details 字段 |
| --- | --- |
| 素体、特体、特殊肤色 | `size, mechanism, gender, special, skin, parts, material, head, note` 为文本或 null；`metrics` 为对象，键为 `height, heightWithHead, neck, neckWidth, shoulder, arm, armWithHand, hand, wrist, armCircumference, chest, waist, hip, thighCircumference, calfCircumference, leg, thighLength, calfLength, foot, footWidth`。数值单位 cm；原表多口径用斜线分隔，如 `"3/2.2"`。缺失测量请省略，腿长比不入库。 |
| 头部 | `color, front, back` 为文本数组；`size, colorDetail` 为文本或 null；`head` 为头围数字（cm）或 null；`headReference, blankHead` 为布尔或 null；`source` 为可选 HTTP(S) 链接，`sourceRow` 只保留旧档案来源。 |
| 面妆 | `type` 为「印妆」或「开眼」，`eye, note, hair` 为文本或 null。 |

## 方案资源

示例请求体：`{"name":"蓝发搭配","body":null,"head":null,"face":null,"eye":null}`。实际部件用 UUID；`name` 去除首尾空白后为 1–100 字符。列表按最近保存排序。响应另有只读 `id` 与 ISO 8601 `updated_at`。

- `body` 只接受素体、特体或特殊肤色；`head` 只接受头部；`face` 只接受面妆。头部和其他部件的机械适配不保证。
- `eye` 只接受与开眼脸壳同企划、瞳色已记录的开眼条目；印妆固定眼部无需填写。当前仓库种子全部为印妆，因此暂无可选眼片条目。
- 省略字段在 PATCH 时表示不改动，设为 null 表示移除。Web 端只在用户显式保存时发送方案写请求。
