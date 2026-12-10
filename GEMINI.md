# Gemini CLI / Antigravity 入口说明（soloOS）

请完整读取并遵循根目录 `AGENTS.md` 中的全部规范（首次运行检测、8 大目录职责、日常自然说话不套八股、核心技能只读不改、安全隐私红线与技能路由）。

- 工作区技能位于 `.gemini/skills/`，快捷命令位于 `.gemini/commands/*.toml`（与 `.agents/skills/` 保持真实文件一致，零软链接）。
- 按用户自然语言意图读取对应技能目录中的 `SKILL.md` 执行；初始化时只更新 `00_关于我/` 与豆包状态卡，严禁改写核心技能文件。
- 如装卸扩展包修改了 `.agents/skills/`，有 Node 环境时运行 `node 99_系统/同步工具/sync-agents.mjs`，无 Node 环境时直接用文件工具同步对应镜像目录。
- 全程使用自然、清晰的简体中文交流与生成文档。
