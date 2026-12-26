## 改动目的

<!-- 这个 PR 解决了什么问题？关联的 Issue 编号（如 #12）。 -->

-

## 涉及模块

<!-- 勾选本次改到的模块 -->

- [ ] `src/app.ts`（界面与状态）
- [ ] `src/types.ts` / `schema.json`（数据模型）
- [ ] `src/crypto/vaultCrypto.ts`（加密）
- [ ] `src/storage/vaultDb.ts`（IndexedDB 存储）
- [ ] `src/print/cards.ts`（打印模板）
- [ ] `src/export/readonlyHtml.ts`（只读 HTML 包）
- [ ] `src/i18n/messages.ts`（中英文文案）
- [ ] `src/styles/main.css`（样式 / 无障碍）
- [ ] `standalone/index.html`（单文件版）
- [ ] 文档（README / THREAT_MODEL / CONTRIBUTING 等）
- [ ] 其他：

## 是否涉及加密 / 打印 / 导出 / 只读包

- [ ] 加密（密钥派生、AES-GCM、盐 / IV 处理）
- [ ] 打印（钱包卡 / 冰箱卡 / 急救卡模板）
- [ ] 导出（加密备份、只读 HTML 包）
- [ ] 只读包解密与渲染
- [ ] 以上都不涉及

如涉及，请简述变更点与影响范围：

-

## 是否新增网络请求

- [ ] 否，仍然零网络请求（DevTools → Network 面板为 0 条业务请求）
- [ ] 否，仅同源静态资源（Service Worker 缓存 `public/sw.js`）
- [ ] 是（请说明原因，并确认符合 CONTRIBUTING.md 的安全红线）：

## 测试方式

<!-- 写清楚别人怎么复现你的验证 -->

1.
2.

- [ ] `npm run test` 通过
- [ ] 手动在浏览器验证过主流程（创建档案 → 填写 → 锁定 / 解锁 → 刷新后仍可解密）

## 截图

<!-- 如涉及界面 / 打印排版变化，请附截图或打印预览；请先脱敏，不要出现真实个人信息。 -->

## 隐私与安全自查

- [ ] 没有提交真实姓名、电话、住址、证件号、真实账号等个人信息
- [ ] 没有提交密钥、口令、`.env`、token 或含隐私的截图
- [ ] 没有引入明文密码存储字段，没有把主密码写入 localStorage / sessionStorage / IndexedDB / URL
- [ ] 没有引入外部脚本、字体 CDN、统计、广告或远程 API
- [ ] 导出 / 只读包渲染仍使用 `textContent` 或转义，未新增 XSS 风险
- [ ] 未引入医疗诊断、用药剂量推荐或正式遗嘱承诺类表述

## 是否更新 README / THREAT_MODEL

- [ ] 已更新 `README.md`（功能清单 / 已知限制 / 运行方式）
- [ ] 已更新 `THREAT_MODEL.md`（加密参数、安全边界或威胁变化）
- [ ] 已更新 `schema.json`（数据结构有变化时）
- [ ] 以上均不需要更新，原因：
