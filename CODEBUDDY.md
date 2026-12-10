# WorkBuddy / CodeBuddy 入口说明（soloOS）

本工作区已为 **WorkBuddy / CodeBuddy** 完成开箱预适配，同时兼容其他主流本地 AI 工具。

1. **最高准则**：请完整读取并遵循根目录 `AGENTS.md`（首次运行检测、8 大目录职责、自然沟通不套八股、核心技能只读不改、安全隐私红线与 10 ＋ 3 技能路由）。
2. **首次下载/初始配置原则（切勿运行维护脚本）**：`verify-soloos.mjs` 与 `build-release-zip.py` **仅限维护者在发版前使用**（需要 Python `PyYAML`），普通用户首次下载、配置和日常使用**切勿运行，也不必安装任何 Python 依赖**。AI 收到「下载并完成初始配置」类请求时，只需读完 `00_先点我开始.md`、`AGENTS.md` 和本页确认技能目录已在即可，**切勿主动运行维护者体检脚本或往用户环境安装依赖**，直接引导用户发「认识一下我」建档。
3. **双技能目录说明**：本工作区同时提供真实文件副本目录 `.workbuddy/skills/` 与 `.codebuddy/skills/`（均从 `.agents/skills/` 同步，零软链接，Windows 与 macOS 开箱即用）。请按任务需要读取对应 `SKILL.md`。
4. **日常记录只记一本账**：日常记录与初始化进展请直接写入 `02_每日记录/`，**不要在 `.workbuddy/memory/` 另记第二本账**（即便客户端自动生成 `.workbuddy/memory/`，也已由 `.gitignore` 忽略，绝不会进入仓库或发布包）。
5. **同步约定（无 Node 硬依赖）**：安装、卸载或更新扩展包修改 `.agents/skills/` 后，有 Node 环境可运行 `node 99_系统/同步工具/sync-agents.mjs`；没有 Node 环境时，由 AI 直接用文件读写工具同步到 `.workbuddy/skills/` 与 `.codebuddy/skills/`（保留用户自装技能、严禁创建软链接）。
6. **Windows PowerShell 5.1 读写 UTF-8 提示**：
   - 读写中文 `.md` / `.json` 文件时，优先使用工具自带的 UTF-8 文件读写能力；
   - 如必须在 Windows PowerShell 5.1 终端中读写，先执行 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`，并在 `Get-Content` / `Set-Content` 时显式指定 `-Encoding UTF8`（避免默认 GBK 导致中文乱码）。
7. **语言约定**：全程使用自然、清晰的简体中文交流与写作，日常问答直接给结论，不硬套四段模板。
