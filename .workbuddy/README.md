# WorkBuddy 适配说明（soloOS）

- 本工作区为 WorkBuddy / CodeBuddy 同时维护 `.workbuddy/skills/` 与 `.codebuddy/skills/` 两个真实文件镜像目录（零软链接，保留用户自装技能）。
- 请优先阅读并遵循根目录 `AGENTS.md` 与 `CODEBUDDY.md`。
- 如需装卸扩展包，修改 `.agents/skills/` 后有 Node 环境可运行 `node 99_系统/同步工具/sync-agents.mjs`，没有 Node 环境时直接复制同步对应技能目录即可。
