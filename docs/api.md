# DollDocument HTTP API v2

同域 HTTPS，前缀 `/api/v2/`，保留末尾斜线。资源 ID 为 JSON 正整数；不接受旧 UUID 作为 URL 或写请求中的 ID。v1 不再提供，发布时前端和后端同时切换；历史部件标识另提供给草稿恢复。除图片下载外，使用 JSON；上传和图鉴写入只在 Django Admin，不属于 API。列表现阶段直接返回数组，未分页，尺寸条件在客户端计算。移动端可以复用资源和约束；本阶段没有移动端登录协议、跨域开放、JWT 或 App。

| 方法 | 路径（相对前缀） | 行为 |
| --- | --- | --- |
| GET | `catalog/` | 公开图鉴；可选 `?kind=body` 等单一分类 |
| GET | `catalog/{id}/` | 单个图鉴条目；不存在为 404 |
| GET | `catalog/{id}/image/` | 公开图片字节，使用实际图片 MIME 类型；不存在为 404 |
| GET | `brands/`、`projects/`、`dolls/` | 公开关系目录；各资源均可追加 `{id}/` 读取单条 |
| GET | `me/` | 当前会话；游客也可取 CSRF 令牌 |
| POST | `login/` | `{"username":"…","password":"…"}`；成功返回新会话和新令牌，凭据错误返回 400 |
| POST | `logout/` | 退出并返回访客会话信息 |
| GET, POST | `plans/` | 列出本人方案；创建方案返回 201 |
| GET, PATCH, DELETE | `plans/{id}/` | 本人方案的读取、局部更新、删除（204）；别人的 ID 和不存在均为 404 |

## 会话与权限

- 请求 `me/`，返回 `{"user":null,"csrf_token":"…"}` 或 `{"user":{"username":"…","is_staff":false},"csrf_token":"…"}`。保留 Django Set-Cookie；会话 Cookie 和 CSRF Cookie 不由前端 JS 读取。会话与个人搭配响应不应由代理缓存。
- 登录、退出、创建、更新、删除需发送 Cookie 和 `X-CSRFToken`；登录轮换令牌，之后使用登录响应的令牌。未登录访问个人搭配、CSRF 或权限不通过为 403（Django CSRF 中间件拒绝时可能为 HTML）；校验错误一般为 400。
- 方案归属按 Session 用户确定，客户端不能指定拥有者；普通用户不得修改图鉴。Admin 需要 staff 身份和 Django 模型权限（或超级用户），不是仅凭 API 响应里的 `is_staff`。

## 图鉴资源

部件字段：`id`、`kind`（`body | special | skin | rooted | sculpted | face`）、`series`（原表标签 / 展示名，**不是关系字段**）、`name`（款名，可空字符串）、`details`（按分类，可缺省字段）、`image_url`（同源路径或 null）、`source_project`（已核实来源企划或 null）、`legacy_identifiers`（`[{"source":"phase1_uuid"|"old_site","key":"…"}]`，仅供恢复历史引用）。`image_url` 直接读取 SQLite BLOB，不引用构建目录、文件路径或图床。

品牌为 `{id,name}`；企划为 `{id,name,brand}`，`brand` 可为 null；人偶为 `{id,name,project,stock_items}`，`project` 可为 null。`stock_items` 每项为 `{slot,position,part}`，其中 `part` 是当前部件整数 ID，表示原装配置而非来源。暂无整娃配置的可证种子，空数组不是部件数据缺失。

| 分组 | details 字段 |
| --- | --- |
| 素体、特体、特殊肤色 | `size, mechanism, gender, special, skin, parts, material, head, note` 为文本或 null；`metrics` 为对象，键为 `height, heightWithHead, neck, neckWidth, shoulder, arm, armWithHand, hand, wrist, armCircumference, chest, waist, hip, thighCircumference, calfCircumference, leg, thighLength, calfLength, foot, footWidth`。数值单位 cm；原表多口径用斜线分隔，如 `"3/2.2"`。缺失测量请省略，腿长比不入库。 |
| 头部 | `color, front, back` 为文本数组；`size, colorDetail` 为文本或 null；`head` 为头围数字（cm）或 null；`headReference, blankHead` 为布尔或 null；`source` 为可选 HTTP(S) 链接，`sourceRow` 只保留旧档案来源。 |
| 面妆 | `type` 为「印妆」或「开眼」，`eye, note, hair` 为文本或 null。 |

## 方案资源

示例：`{"name":"蓝发搭配","items":[{"slot":"body","position":0,"part":42}]}`。`name` 去除首尾空白后为 1–100 字符。每个提交项都须提供三个字段；`part` 为当前部件整数 ID。列表按最近保存排序。响应附只读整数 `id` 和 ISO 8601 `updated_at`。

- PATCH 省略 `items` 则保留原选择；提交 `items` 表示完整的选择集合，`[]` 表示清空。以事务更新方案和部件项，不接受 v1 的顶层槽位字段。
- `body` 接受素体、特体或特殊肤色，`head` 接受头部，`face` 接受面妆。四个单选槽位的 `position` 必须为 0，且每方案每槽位最多一项。机械适配不保证。
- `eye` 引用可用作眼片的**开眼面妆**，不是眼片实体。新选项要求脸壳与引用同来源企划；若两者均无已知来源，则沿用相同原表标签的旧兼容规则（不据此认定归属）。两条都须开眼，引用条目须记录眼色。已迁方案的原脸壳 / 眼部组合若后来不再满足规则，仍可读取和原样保存。全部仓库种子为印妆，暂无此类可选条目。
- `accessory` 只在关系结构中预留多选与顺序；不提供配件目录或新增选择。
