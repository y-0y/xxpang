# xxpang 0.5.3 恢复工程

GitHub 仓库 y-0y/xxpang 的 main 分支在恢复时为 6648f50（0.3.9）。本工程结合该版本、找回的部分 TypeScript 和 Svelte 源码，以及本机 0.5.3 安装包的应用代码重建，保留 0.5.1 的界面。

## 构建和启动

在项目根目录使用 Node.js 24、npm 和 Git。首次运行 `npm ci`，随后运行 `npm run dev` 构建并启动。改动后需重新启动，没有热更新。`npm start` 直接使用上次生成的 out。运行时使用 xxpang 的正常用户配置。测试脚本 `node scripts/e2e-release.mjs` 使用临时配置和合成笔记。

- `npm run check` 执行类型检查、单元测试和构建。
- `npm run verify` 校验现有 out 中的文件及 SHA-256，基准是 0.5.3 安装包。修改功能后出现差异是预期结果。
- `npm run dist` 在 Windows 生成 NSIS 安装包。

## 恢复范围和后续维护

文件命名、移动撤销、阅读模式历史保护、批量关闭、备忘录删除恢复和导出校验等逻辑已放在 src 下。原始 0.5.3 TypeScript 和 Svelte 工程没有完整找回，工具栏、提示卡、部分样式和主进程逻辑等仍依赖构建后补丁。单独执行 electron-vite 会跳过补丁。

scripts/restore-053.mjs 根据 assets.json 对齐 Vite 资源名和引用，应用 release.patch，并从 katex-export.css 插入原版离线公式样式。sha256.json 记录发布版 out 全部 274 个文件的摘要。构建不读取本机已安装的 xxpang，也不需要临时恢复目录。

如要修改补丁涉及的模块，先定位 release.patch 对应的上下文，将目标改动迁回 src，再调整对应补丁。Vite、Svelte 或第三方依赖版本变化也可能使补丁无法应用，建议保持 package-lock.json 的依赖版本。补丁失败时构建会终止，不要运行未完成的 out。单元测试覆盖源码，发布版行为需在完整构建后用 Electron 验证。
