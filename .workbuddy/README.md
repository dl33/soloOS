# WorkBuddy 适配说明（soloOS）

- 本工作区为 WorkBuddy / CodeBuddy 同时维护 `.workbuddy/skills/` 与 `.codebuddy/skills/` 两个真实文件镜像目录（零软链接，保留用户自装技能）。
- 请优先阅读并遵循根目录 `AGENTS.md` 与 `CODEBUDDY.md`。
- **首次下载/配置切勿运行维护脚本**：`verify-soloos.mjs` 与 `build-release-zip.py` 仅限维护者在发版前使用（需要 Python `PyYAML`），普通用户首次下载、配置和日常使用切勿运行，也不必安装任何 Python 依赖。AI 收到「下载并完成初始配置」类请求时，只需读完 `00_先点我开始.md`、`AGENTS.md` 和 `CODEBUDDY.md` 确认技能目录已在即可，切勿主动运行维护者体检脚本或往用户环境安装依赖，直接引导用户发「认识一下我」建档。
- **日常记录只记一本账**：日常记录与初始化进展请直接写入 `02_每日记录/`，不要在 `.workbuddy/memory/` 另记第二本账（即便客户端自动生成 `.workbuddy/memory/`，也已由 `.gitignore` 忽略，绝不会进入仓库或发布包）。
- 如需装卸扩展包，修改 `.agents/skills/` 后有 Node 环境可运行 `node 99_系统/同步工具/sync-agents.mjs`，没有 Node 环境时直接复制同步对应技能目录即可。
