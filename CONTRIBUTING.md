# 贡献指南 (Contributing Guide)

感谢关注“家庭应急与照护说明书”！本项目面向独居老人、家庭照护者与跨城生活人群，所有贡献都必须坚持**本地优先、零追踪、高无障碍、严格安全边界**四项原则。

## 1. 不可触碰的红线
- 不引入任何默认发起网络请求的外部依赖、CDN、统计代码或广告。
- 不添加明文密码存储字段，不将主密码写入 `localStorage` / `sessionStorage` / IndexedDB / URL。
- 不提供医疗诊断、用药剂量推荐或法律遗嘱效力承诺；相关页面必须保留清晰免责声明。

## 2. 推荐贡献方向
- **模块化迁移**：将单文件原型拆分为 `TypeScript + Vite + PWA (Service Worker)` 结构，建议目录：
  - `src/crypto/`（PBKDF2/Argon2id、AES-GCM 封装与单元测试）
  - `src/storage/`（IndexedDB 封装与彻底清除）
  - `src/schema/`（JSON Schema 校验与版本迁移）
  - `src/print/`（钱包卡、冰箱卡、急救卡打印样式与各国纸张尺寸 A4/Letter）
  - `src/export/`（加密备份与只读 HTML 生成器）
  - `src/i18n/`（多语言字典与 RTL 样式支持）
- **无障碍测试与优化**：屏幕阅读器（NVDA、VoiceOver、TalkBack）实测、键盘焦点管理、色盲与高对比度校准。
- **打印模板打磨**：实机打印测试裁切线、分页断点与黑白激光打印清晰度。
- **加密审计**：审查密钥派生参数、随机数使用、只读包 DOM XSS 防护与内存清理。
- **地区与语言适配**：新增语言翻译，补充不同国家/地区的常见证件与医保字段提示。

## 3. 提交规范与 PR 检查清单
提交 Pull Request 前请确认：
1. 浏览器 DevTools Network 面板在完整流程中为 **0 请求**。
2. 错误主密码和错误只读口令均无法解密且提示清晰。
3. 键盘 `Tab` / `Shift+Tab` / `Enter` / `Space` 可完整走通核心流程。
4. 打印预览下钱包卡、冰箱卡、急救卡排版清晰，不出现重叠或截断。
5. 修改数据结构时同步更新 `schema.json` 并保证向后兼容。

## 4. Issue 分类建议
- `[Bug]` 缺陷报告（见 `.github/ISSUE_TEMPLATE/bug_report.md`）
- `[Feature]` 功能建议（见 `.github/ISSUE_TEMPLATE/feature_request.md`）
- `[A11y / i18n]` 无障碍改进与翻译适配（见 `.github/ISSUE_TEMPLATE/a11y_i18n.md`）
- `[Security]` 安全问题请勿公开披露细节，详见 [`SECURITY.md`](./SECURITY.md)。
