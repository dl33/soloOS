# 第三方开源许可与致谢（NOTICE）

`soloOS` 采用 MIT 协议开源，在设计理念与高阶可选 Obsidian 技能规范上受到以下开源项目的启发与复用，特此致谢并完整保留上游许可声明（本目录全部文件随所有发布包一同分发）：

## 1. kepano/obsidian-skills

- **项目地址**：[kepano/obsidian-skills](https://github.com/kepano/obsidian-skills)
- **版权与协议**：Copyright (c) 2026 Steph Ango (@kepano)，MIT License
- **完整许可文本**：见同目录 `obsidian-skills-LICENSE.txt`
- **复用与适配部分**：
  - `.agents/skills/obsidian-markdown/SKILL.md`（Obsidian Flavored Markdown 语法技能）；
  - `.agents/skills/obsidian-bases/SKILL.md`（Obsidian Bases `.base` 看板语法技能）；
  - `.agents/skills/json-canvas/SKILL.md`（JSON Canvas 1.0 画布语法技能）。
  - 以上三项高阶可选 Obsidian 技能均已按 `soloOS` 中文目录与规则补充适配说明，并完整保留原作者 MIT 许可。

## 2. MarsZ42/OrbitOS

- **项目地址**：[MarsZ42/OrbitOS](https://github.com/MarsZ42/OrbitOS)
- **版权与协议**：Copyright (c) 2025 OrbitOS，MIT License
- **完整许可文本**：见同目录 `OrbitOS-LICENSE.txt`
- **借鉴与改编部分**：
  - 将本地 Markdown 知识库作为 AI 长期记忆底座的「个人操作系统」架构灵感；
  - `99_系统/数据库/` 下三份 `.base` 视图文件的结构启发（已按 `soloOS` 中文目录重写，补齐安全判空、排除模板与示例目录，并修复上游硬编码 `mcp` 标签过滤问题）。

## 3. Obsidian 官方规范参考

- Obsidian Flavored Markdown、Obsidian Bases 与 JSON Canvas Spec 1.0 相关语法规范参考自 [Obsidian Help](https://help.obsidian.md/) 与 [JSON Canvas](https://jsoncanvas.org/)。
