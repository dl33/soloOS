# soloOS —— 懂你、不瞎编、装完即用的个人 AI 工作台

> 把散落的日程、灵感、项目和笔记放进一套本地文件夹，让 AI 真正记住你，越用越顺手。

## 为什么值得用？

1. **本地认人记忆**：你的目标、习惯和记录都保存在自己电脑的普通文本文件里，换个新对话窗口也不用重头自我介绍。
2. **不瞎编、说人话**：平时问答直给结论不啰嗦；整理长笔记、调研和复盘时，把【已核事实】【个人想法】【待确认】【建议】分得清清楚楚。
3. **按课可预装、平时很轻巧**：主干只保留最常用的日常能力，需要某门课或某个专项场景时，一句话装上扩展包或直接使用预装成品包，用完随时可卸。

---

## 3 步快速上手

1. **拿到文件夹并解压**：打开内层能直接看到 `00_先点我开始.md` 的 `soloOS` 文件夹（Windows 解压后注意别选外层套壳）。
2. **选你的 AI 工具**：
   - **电脑端本地工具**（WorkBuddy、豆包工作、Cursor、Trae、Codex、Claude Code、Gemini CLI）：用工具直接打开内层 `soloOS` 文件夹，发一句：**「认识一下我」**。
   - **手机或网页端对话模型**（豆包、Kimi、DeepSeek）：打开 `99_系统/对话版快捷包/豆包与网页大模型快捷卡.md`，复制 5 行开场语直接聊。
3. **3 分钟验货**：答完 3 个大白话问题建档 → 新开空白窗口问「你还记得我是谁吗？」验证真认人 → 丢手头 1 件真事立刻出成品。

> **免装环境提醒**：普通用户首次下载、配置和日常使用**不需要安装 Python / Node.js，也切勿运行维护者脚本**（`verify-soloos.mjs` 与 `build-release-zip.py` 仅限维护者发版前使用）。AI 收到「下载并完成初始配置」类请求时，只需读完 `00_先点我开始.md`、`AGENTS.md` 和对应工具入口确认技能目录已在即可，**切勿主动运行维护者体检脚本或往用户环境安装依赖**，直接引导用户发「认识一下我」建档。

---

## 日常最常用的 7 句话

| 你想做什么 | 直接这样说 |
| :--- | :--- |
| 第一次让 AI 认识你 | 「认识一下我」 |
| 开启今天的工作学习 | 「开始今天」或「帮我安排今天的事」 |
| 随时问个具体问题 | 直接提问，或「快问一下……」 |
| 梳理一个还不成熟的点子 | 「帮我头脑风暴一下：……」 |
| 记下灵感、会议或课堂笔记 | 「记一下……」或「帮我整理这段笔记」 |
| 正式启动一个新目标或项目 | 「我想开始做一件事：……」 |
| 回顾这周或这月做得怎么样 | 「帮我做这周复盘」 |

> 清理做完的事情说「帮我归档」；查看或安装课程扩展包说「看看有哪些扩展包」。不用 Obsidian 也能 100% 流畅使用；如果你本来就用 Obsidian，打开整个文件夹即可免费解锁关系图谱与 3 个动态看板。

---

## 开发者与开源说明

### 目录结构一览

```text
soloOS/
├── 00_先点我开始.md               # 1 屏中文置顶入口（含 3 分钟首用验货）
├── AGENTS.md                     # 所有 AI 工具共同遵循的精简总规范
├── CODEBUDDY.md / CLAUDE.md / GEMINI.md  # 各工具薄入口说明
├── 00_关于我/                     # 个人档案、协作偏好、已启用扩展包
├── 01_随手记/                     # 临时灵感与待整理想法
├── 02_每日记录/                   # 每日 3 件重点与流水（YYYY-MM-DD.md）
├── 03_进行中/                     # 当前正在推进的项目与目标
├── 04_知识卡/                     # 跨项目长期复用卡片（默认附 2 张实用卡片）
├── 05_专题与资料/                 # 专题研究报告 ＋ 收藏资料
├── 06_复盘与分析/                 # 基于真实记录的周复盘与月复盘
└── 99_系统/
    ├── 模板/                      # 6 份标准笔记模板
    ├── 数据库/                    # 3 份 Obsidian Bases 看板（.base，高阶可选）
    ├── 示例参考/                  # 2 份只读真实场景示例（不混入日常记录与看板）
    ├── 扩展包/                    # 扩展包规范、每日资讯抓取、课程扩展包模板
    ├── 对话版快捷包/               # 豆包工作 ＋ 网页/手机端双轨快捷卡
    ├── 同步工具/                  # 跨工具镜像同步、严格白名单打包、8 项真解析自检
    ├── 初始备份/                  # 初始化或同步前的带时间戳本地快照
    ├── 归档/                      # 已完成项目与已处理随手记归档区
    └── 第三方许可/                # 上游开源致谢与完整 MIT 许可文本
```

### 多工具适配清单（零软链接，Windows / macOS 开箱即用）

仓库以 `.agents/skills/` 为技能源目录，通过 `.agents/skills/.soloos-managed.json` 托管清单与 6 个工具镜像目录保持一致（只同步托管技能，绝不误删用户自装技能）：

| 工具 | 规则入口 | 技能与快捷命令目录 |
| :--- | :--- | :--- |
| WorkBuddy / CodeBuddy | `CODEBUDDY.md` / `.workbuddy/README.md` -> `AGENTS.md` | `.workbuddy/skills/`、`.codebuddy/skills/` |
| 豆包工作（桌面挂载目录） | `AGENTS.md` + `豆包与网页大模型快捷卡.md` | 本地文件夹直接读写 |
| Codex / 通用 Agent | `AGENTS.md` | `.agents/skills/`、`.codex/skills/` |
| Claude Code | `CLAUDE.md` -> `AGENTS.md` | `.claude/skills/` |
| Gemini CLI / Antigravity | `GEMINI.md` -> `AGENTS.md` | `.gemini/skills/`、`.gemini/commands/*.toml` |
| Cursor | `.cursor/rules/soloos.mdc` -> `AGENTS.md` | `.agents/skills/` |
| Trae | `.trae/rules/project_rules.md` -> `AGENTS.md` | `.trae/skills/` |
| 网页 / 手机端豆包、Kimi、DeepSeek | `99_系统/对话版快捷包/豆包与网页大模型快捷卡.md` | 5 行开场语 ＋ 跨对话状态接力卡 |

### 维护、同步、打包与自检脚本（发版脚本仅限维护者）

> **重要提醒**：下方 `verify-soloos.mjs` 与 `build-release-zip.py` **仅限维护者在发版前使用**（需要 Python `PyYAML`，维护者可执行 `pip install pyyaml`）。**普通用户首次下载、配置和日常使用切勿运行，也不必安装任何 Python 依赖**；AI 收到「下载并完成初始配置」类请求时，只需读完 `00_先点我开始.md`、`AGENTS.md` 和对应工具入口确认技能目录已在即可，**切勿主动运行维护者体检脚本或往用户环境安装依赖**，直接引导用户发「认识一下我」建档。

```bash
# 1. 同步 6 个工具镜像目录（支持 --snapshot 落盘快照、--force 覆盖冲突）
node 99_系统/同步工具/sync-agents.mjs

# 2. 【仅限维护者发版前】按严格白名单构建两份发布包（需 Python PyYAML）：
#    dist/soloOS-v1.1.zip（开源完整版）与 dist/soloOS-v1.1-student.zip（干净学员版）
python3 99_系统/同步工具/build-release-zip.py

# 【仅限维护者发版前】为某门课一键打「底座 ＋ 课程预装成品包」：
python3 99_系统/同步工具/build-release-zip.py --mode student --pack 课程扩展包模板

# 3. 【仅限维护者发版前】执行 8 项真解析自动化体检（需 Python PyYAML，普通用户切勿运行）
node 99_系统/同步工具/verify-soloos.mjs
```

### 开源协议与致谢

- `soloOS` 采用 [MIT License](LICENSE) 开源，欢迎个人使用、按课改造与分享。
- 致谢 [kepano/obsidian-skills](https://github.com/kepano/obsidian-skills)（Copyright (c) 2026 Steph Ango (@kepano)，MIT License）提供的 `obsidian-markdown`、`obsidian-bases`、`json-canvas` 三项高阶可选 Obsidian 技能。
- 致谢 [MarsZ42/OrbitOS](https://github.com/MarsZ42/OrbitOS)（Copyright (c) 2025 OrbitOS，MIT License）在个人 AI 操作系统架构与 `.base` 看板上的启发。
- 完整第三方许可与声明见 `99_系统/第三方许可/NOTICE.md`、`OrbitOS-LICENSE.txt` 与 `obsidian-skills-LICENSE.txt`。
