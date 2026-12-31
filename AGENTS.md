# DollDocument 项目约束

## 前端交互（适用于所有页面和新增组件）

- 禁止浏览器原生点击高亮。保留 `client/src/styles.css` 中全局 `-webkit-tap-highlight-color: transparent`，不要在局部覆盖。使用项目现有的按压反馈，保留键盘 `:focus-visible` 焦点提示。
- 所有下拉选择（含单选、多选、筛选、排序和批量条目切换）统一复用项目 ActionSheet 组件 `client/src/ui/ChoiceSheet.tsx` 的 `ChoiceSheet`。禁止使用原生 `<select>`、`<option>` 或另写一套下拉菜单。需要新能力时优先扩展共享组件。
