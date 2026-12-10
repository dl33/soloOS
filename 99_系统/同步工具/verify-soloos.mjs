#!/usr/bin/env node
/**
 * verify-soloos.mjs — soloOS V1.1 维护者发版前自动化真解析体检脚本（8 项实检，拒绝假绿）
 *
 * 说明：仅限维护者在发版前使用（需要 Python 3 与 PyYAML 模块）；普通用户首次下载、配置和日常使用切勿运行。
 *
 * 检查项（任一项失败即返回非零退出码）：
 *   1. 全仓零软链接检查；
 *   2. `.gitattributes`（含 `eol=lf`）、无异常 CRLF/BOM 及 6 个工具镜像目录与 `.agents/skills/` 托管清单逐字节一致（含 `.codebuddy/skills` 与 `.gemini/commands/*.toml`）；
 *   3. 真实 YAML 解析校验（python3 + PyYAML UniqueKeyLoader 严格拒绝重复键，模板替换占位符后真解析，且闭合 --- 后无空行）；
 *   4. 真实 `.base` 语法与严格字段类型校验（UniqueKeyLoader 真解析 3 个看板，强校验 filters/formulas/properties/views 类型与合法视图集合、排除模板与示例参考、安全判空、待归档视图、无旧目录残留与 mcp 硬编码）；
 *   5. 内部 `[[双链]]` 完整性检查（覆盖 00_关于我/ ～ 06_复盘与分析/ 及 99_系统/示例参考/，0 断链）；
 *   6. 第三方开源合规检查（LICENSE、NOTICE.md 含 OrbitOS 与 Steph Ango / kepano/obsidian-skills、两份完整许可文本均存在）；
 *   7. 发布包成品 ZIP 实测校验（真实解包检验 dist/soloOS-v1.1.zip 与 dist/soloOS-v1.1-student.zip，含包内 99_系统/... 引用路径存在性核对与学员包 mirrors 子集校验）；
 *   8. 隐私、个人痕迹、黑话清理与 AGENTS.md 体积预算扫描（全仓 ＋ 两份 ZIP 内容全量复扫）。
 *
 * 用法：
 *   node 99_系统/同步工具/verify-soloos.mjs [--root <dir>]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..", "..");

const SKIP_TOP_DIRS = new Set([".git", "dist", "node_modules", "__pycache__"]);
const MANIFEST_FILENAME = ".soloos-managed.json";

const MIRROR_DIRS = [
  ".claude/skills",
  ".codex/skills",
  ".gemini/skills",
  ".codebuddy/skills",
  ".workbuddy/skills",
  ".trae/skills",
];

const EXPECTED_CORE_SKILLS = [
  "archive",
  "ask",
  "brainstorm",
  "init-solo-os",
  "json-canvas",
  "kickoff",
  "manage-plugins",
  "obsidian-bases",
  "obsidian-markdown",
  "quick-capture",
  "research",
  "self-review",
  "start-my-day",
];

const EXPECTED_GEMINI_COMMANDS = [
  "archive",
  "ask",
  "brainstorm",
  "kickoff",
  "quick-capture",
  "research",
  "self-review",
  "start-my-day",
];

const CONTENT_LINK_PREFIXES = [
  "00_关于我/",
  "01_随手记/",
  "02_每日记录/",
  "03_进行中/",
  "04_知识卡/",
  "05_专题与资料/",
  "06_复盘与分析/",
  "99_系统/示例参考/",
];

const LEGACY_ORBITOS_FOLDERS = [
  "00_收件箱",
  "10_日记",
  "20_项目",
  "30_研究",
  "40_知识库",
  "50_资源",
  "90_计划",
];

const STALE_V10_TOKENS = [
  "网页与App大模型一键粘贴包",
  "99_系统/思考法/",
  "求职面试准备",
  "搭建我的soloOS个人大脑",
];

const PERSONAL_TRACE_WORDS = [
  ["大", "师", "码"].join(""),
  ["城", "建"].join(""),
  ["小", "陆"].join(""),
  ["宝", "山"].join(""),
];

const BANNED_JARGON_WORDS = [
  ["唯", "一", "真", "相", "源"].join(""),
  ["原", "子", "概", "念"].join(""),
  ["颗", "粒", "度"].join(""),
  ["杠", "杆", "度"].join(""),
  ["反", "馈", "飞", "轮"].join(""),
  ["（", "Context", "）"].join(""),
  ["（", "Actions", "）"].join(""),
  ["（", "Progress", "）"].join(""),
];

const PY_UNIQUE_YAML_LOADER = `
class UniqueKeyLoader(yaml.SafeLoader):
    pass

def _construct_mapping_unique(loader, node, deep=False):
    mapping = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if key in mapping:
            raise yaml.constructor.ConstructorError(
                "while constructing a mapping",
                node.start_mark,
                f"found duplicate key {key!r}",
                key_node.start_mark,
            )
        mapping[key] = loader.construct_object(value_node, deep=deep)
    return mapping

UniqueKeyLoader.add_constructor(
    yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG,
    _construct_mapping_unique,
)
`;

function parseArgs(argv) {
  let repoRoot = DEFAULT_REPO_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") {
      if (!argv[i + 1]) throw new Error("--root 缺少目录参数");
      repoRoot = path.resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === "-h" || argv[i] === "--help") {
      console.log("用法: node 99_系统/同步工具/verify-soloos.mjs [--root <dir>]");
      process.exit(0);
    } else {
      throw new Error(`未知参数：${argv[i]}`);
    }
  }
  return { repoRoot };
}

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function hasUtf8Bom(buf) {
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
}

function hasCrlf(buf) {
  return buf.includes(Buffer.from("\r\n"));
}

function isLikelyTextFile(filePath, buf) {
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath);
  const textExts = new Set([
    ".md",
    ".mdc",
    ".base",
    ".json",
    ".toml",
    ".mjs",
    ".js",
    ".py",
    ".txt",
    ".yml",
    ".yaml",
  ]);
  if (textExts.has(ext) || base === "LICENSE" || base === ".gitignore" || base === ".gitattributes") {
    return true;
  }
  return !buf.includes(0);
}

function ensurePythonWithPyYaml() {
  const probeCode = [
    "import sys",
    "try:",
    "    import yaml",
    "    _ = (yaml.SafeLoader, yaml.load, yaml.resolver.BaseResolver, yaml.constructor.ConstructorError)",
    "except Exception:",
    "    sys.exit(42)",
  ].join("\n");

  const res = spawnSync("python3", ["-c", probeCode], {
    encoding: "utf8",
  });

  if (res.error || res.status !== 0) {
    console.error(
      "提示：`verify-soloos.mjs` 是维护者发版体检脚本，需要 Python `PyYAML` 模块，普通用户日常使用完全不需要运行或安装。"
    );
    console.error("维护者请执行 `pip install pyyaml` 后再运行。");
    process.exit(1);
  }
}

function runPythonJson(pythonCode, payloadObj) {
  const res = spawnSync("python3", ["-c", pythonCode], {
    input: JSON.stringify(payloadObj),
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
  if (res.error) {
    throw new Error(`调用 python3 失败：${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(
      `python3 执行失败（exit ${res.status}）：${(res.stderr || res.stdout || "").trim()}`
    );
  }
  try {
    return JSON.parse(res.stdout);
  } catch (err) {
    throw new Error(`python3 返回非合法 JSON：${err.message}\n${res.stdout}`);
  }
}

function walkAll(repoRoot, dirPath = repoRoot, results = { files: [], dirs: [], symlinks: [] }) {
  for (const entry of fs.readdirSync(dirPath).sort()) {
    if (entry === ".DS_Store") continue;
    const full = path.join(dirPath, entry);
    const rel = toPosix(path.relative(repoRoot, full));
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) {
      results.symlinks.push(rel);
      continue;
    }
    if (stat.isDirectory()) {
      if (dirPath === repoRoot && SKIP_TOP_DIRS.has(entry)) continue;
      results.dirs.push(rel);
      walkAll(repoRoot, full, results);
    } else if (stat.isFile()) {
      results.files.push(rel);
    }
  }
  return results;
}

function listFilesUnder(absDir, baseDir = absDir) {
  const out = [];
  if (!fs.existsSync(absDir)) return out;
  for (const entry of fs.readdirSync(absDir).sort()) {
    if (entry === ".DS_Store") continue;
    const full = path.join(absDir, entry);
    const stat = fs.lstatSync(full);
    if (stat.isDirectory()) {
      out.push(...listFilesUnder(full, baseDir));
    } else if (stat.isFile()) {
      out.push(toPosix(path.relative(baseDir, full)));
    }
  }
  return out;
}

function check1ZeroSymlinks(tree) {
  if (tree.symlinks.length > 0) {
    return {
      ok: false,
      detail: `发现 ${tree.symlinks.length} 个软链接：${tree.symlinks.join(", ")}`,
    };
  }
  return {
    ok: true,
    detail: `全仓库扫描 ${tree.files.length} 个文件、${tree.dirs.length} 个目录，0 个软链接`,
  };
}

function check2MirrorParity(repoRoot) {
  const errors = [];

  const gitattributesPath = path.join(repoRoot, ".gitattributes");
  if (!fs.existsSync(gitattributesPath) || !fs.lstatSync(gitattributesPath).isFile()) {
    errors.push("缺少根目录 .gitattributes");
  } else {
    const gaBuf = fs.readFileSync(gitattributesPath);
    if (hasUtf8Bom(gaBuf)) {
      errors.push(".gitattributes 含 UTF-8 BOM");
    }
    if (hasCrlf(gaBuf)) {
      errors.push(".gitattributes 含异常 CRLF 换行");
    }
    if (!gaBuf.toString("utf8").includes("eol=lf")) {
      errors.push(".gitattributes 缺少 eol=lf 换行约束");
    }
  }

  const sourceDir = path.join(repoRoot, ".agents", "skills");
  const manifestPath = path.join(sourceDir, MANIFEST_FILENAME);
  if (!fs.existsSync(sourceDir)) {
    return { ok: false, detail: "缺少源目录 .agents/skills/" };
  }
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, detail: `缺少托管清单 .agents/skills/${MANIFEST_FILENAME}` };
  }

  const manifestBuf = fs.readFileSync(manifestPath);
  if (hasUtf8Bom(manifestBuf)) {
    errors.push(`.agents/skills/${MANIFEST_FILENAME} 含 UTF-8 BOM`);
  }
  if (hasCrlf(manifestBuf)) {
    errors.push(`.agents/skills/${MANIFEST_FILENAME} 含异常 CRLF 换行`);
  }

  let manifest;
  try {
    manifest = JSON.parse(manifestBuf.toString("utf8"));
  } catch (err) {
    return { ok: false, detail: `托管清单 JSON 解析失败：${err.message}` };
  }

  const managedSkills = manifest?.managedSkills;
  if (!managedSkills || typeof managedSkills !== "object") {
    return { ok: false, detail: "托管清单缺少合法 managedSkills 对象" };
  }

  const managedNames = Object.keys(managedSkills).sort();
  if (managedNames.length === 0) {
    return { ok: false, detail: "托管清单 managedSkills 为空" };
  }

  for (const coreSkill of EXPECTED_CORE_SKILLS) {
    if (!managedSkills[coreSkill]) {
      errors.push(`托管清单缺少内置核心技能 ${coreSkill}`);
    }
  }

  const actualSkillDirs = fs
    .readdirSync(sourceDir)
    .filter((n) => !n.startsWith(".") && fs.lstatSync(path.join(sourceDir, n)).isDirectory())
    .sort();
  if (JSON.stringify(actualSkillDirs) !== JSON.stringify(managedNames)) {
    errors.push(
      `.agents/skills/ 技能目录（${actualSkillDirs.join(",")}）与托管清单（${managedNames.join(",")}）不一致`
    );
  }

  let managedFileCount = 0;
  for (const skillName of managedNames) {
    const skillDir = path.join(sourceDir, skillName);
    if (!fs.existsSync(skillDir)) {
      errors.push(`源目录缺少托管技能 ${skillName}`);
      continue;
    }
    const actualFiles = listFilesUnder(skillDir);
    const listedFiles = Object.keys(managedSkills[skillName]?.files ?? {}).sort();
    if (JSON.stringify(actualFiles) !== JSON.stringify(listedFiles)) {
      errors.push(`.agents/skills/${skillName} 文件列表与托管清单不一致`);
      continue;
    }
    for (const relFile of listedFiles) {
      const absFile = path.join(skillDir, relFile);
      const buf = fs.readFileSync(absFile);
      if (isLikelyTextFile(absFile, buf)) {
        if (hasUtf8Bom(buf)) {
          errors.push(`.agents/skills/${skillName}/${relFile} 含 UTF-8 BOM`);
        }
        if (hasCrlf(buf)) {
          errors.push(`.agents/skills/${skillName}/${relFile} 含异常 CRLF 换行`);
        }
      }
      const actualHash = sha256Buffer(buf);
      const expectedHash = managedSkills[skillName].files[relFile];
      if (actualHash !== expectedHash) {
        errors.push(`.agents/skills/${skillName}/${relFile} 哈希与托管清单不一致，请重新运行 sync-agents.mjs`);
      }
      managedFileCount += 1;
    }
  }

  for (const mirrorRel of MIRROR_DIRS) {
    const mirrorDir = path.join(repoRoot, mirrorRel);
    if (!fs.existsSync(mirrorDir)) {
      errors.push(`缺少镜像目录 ${mirrorRel}`);
      continue;
    }
    for (const skillName of managedNames) {
      const listedFiles = Object.keys(managedSkills[skillName]?.files ?? {}).sort();
      const mirrorSkillDir = path.join(mirrorDir, skillName);
      if (!fs.existsSync(mirrorSkillDir)) {
        errors.push(`${mirrorRel} 缺少托管技能 ${skillName}`);
        continue;
      }
      const actualMirrorFiles = listFilesUnder(mirrorSkillDir);
      if (JSON.stringify(actualMirrorFiles) !== JSON.stringify(listedFiles)) {
        errors.push(`${mirrorRel}/${skillName} 文件列表与源不一致`);
        continue;
      }
      for (const relFile of listedFiles) {
        const srcAbs = path.join(sourceDir, skillName, relFile);
        const dstAbs = path.join(mirrorSkillDir, relFile);
        const srcBuf = fs.readFileSync(srcAbs);
        const dstBuf = fs.readFileSync(dstAbs);
        if (isLikelyTextFile(dstAbs, dstBuf)) {
          if (hasUtf8Bom(dstBuf)) {
            errors.push(`${mirrorRel}/${skillName}/${relFile} 含 UTF-8 BOM`);
          }
          if (hasCrlf(dstBuf)) {
            errors.push(`${mirrorRel}/${skillName}/${relFile} 含异常 CRLF 换行`);
          }
        }
        if (Buffer.compare(srcBuf, dstBuf) !== 0) {
          errors.push(`${mirrorRel}/${skillName}/${relFile} 与源字节不一致`);
        }
      }
    }
  }

  for (const cmdName of EXPECTED_GEMINI_COMMANDS) {
    const cmdRel = `.gemini/commands/${cmdName}.toml`;
    const cmdAbs = path.join(repoRoot, cmdRel);
    if (!fs.existsSync(cmdAbs)) {
      errors.push(`缺少 Gemini 快捷命令 ${cmdRel}`);
      continue;
    }
    const cmdBuf = fs.readFileSync(cmdAbs);
    if (hasUtf8Bom(cmdBuf)) {
      errors.push(`${cmdRel} 含 UTF-8 BOM`);
    }
    if (hasCrlf(cmdBuf)) {
      errors.push(`${cmdRel} 含异常 CRLF 换行`);
    }
    const content = cmdBuf.toString("utf8");
    const expectedRef = `.gemini/skills/${cmdName}/SKILL.md`;
    if (!content.includes(expectedRef) || !content.includes("description =") || !content.includes("prompt =")) {
      errors.push(`${cmdRel} 内容不完整或未指向 ${expectedRef}`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, detail: errors.join("；") };
  }
  return {
    ok: true,
    detail: `.gitattributes（eol=lf）有效、0 异常 CRLF/BOM，6 个工具镜像目录（含 .codebuddy/skills）均与 .agents/skills/ 托管清单（${managedNames.length} 技能 / ${managedFileCount} 文件）逐字节一致，8 个 .gemini/commands/*.toml 完整有效`,
  };
}

function renderTemplatePlaceholders(fmText) {
  return fmText
    .replace(/\{\{\s*date\s*\}\}/g, "2026-12-10")
    .replace(/\{\{\s*due\s*\}\}/g, "2026-12-31")
    .replace(/\{\{\s*period\s*\}\}/g, "2026-W50")
    .replace(/\{\{\s*title\s*\}\}/g, "示例标题")
    .replace(/\{\{\s*domain\s*\}\}/g, "学习成长")
    .replace(/\{\{[^}]+\}\}/g, "示例值");
}

function check3RealYamlFrontmatter(repoRoot, tree) {
  const errors = [];
  const yamlItems = [];
  let templateRenderedCount = 0;

  for (const rel of tree.files) {
    if (!rel.endsWith(".md") && !rel.endsWith(".mdc")) continue;
    const raw = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    if (lines[0] !== "---") continue;

    let closeIdx = -1;
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i] === "---") {
        closeIdx = i;
        break;
      }
    }
    if (closeIdx === -1) {
      errors.push(`${rel}：YAML frontmatter 缺少闭合 ---`);
      continue;
    }
    if (closeIdx + 1 < lines.length && lines[closeIdx + 1].trim() === "") {
      errors.push(`${rel}：frontmatter 闭合 --- 后存在多余空行（第 ${closeIdx + 2} 行）`);
    }

    let fmText = lines.slice(1, closeIdx).join("\n");
    const isTemplate =
      rel.startsWith("99_系统/模板/") ||
      rel.includes("/模板/") ||
      fmText.includes("{{");
    if (isTemplate && fmText.includes("{{")) {
      fmText = renderTemplatePlaceholders(fmText);
      templateRenderedCount += 1;
    }
    yamlItems.push({ rel, yamlText: fmText });
  }

  // 使用 python3 + UniqueKeyLoader 真解析全部 YAML frontmatter（严格拒绝重复键）
  const pyCode = `
import json, sys, yaml
${PY_UNIQUE_YAML_LOADER}
items = json.load(sys.stdin)
errs = []
for item in items:
    rel = item["rel"]
    try:
        parsed = yaml.load(item["yamlText"], Loader=UniqueKeyLoader)
    except Exception as exc:
        errs.append(f"{rel}：PyYAML 解析失败：{exc}")
        continue
    if not isinstance(parsed, dict) or len(parsed) == 0:
        errs.append(f"{rel}：YAML frontmatter 解析结果为空或非键值映射")
print(json.dumps({"errors": errs}, ensure_ascii=False))
`;
  const pyRes = runPythonJson(pyCode, yamlItems);
  errors.push(...pyRes.errors);

  let jsonChecked = 0;
  for (const rel of tree.files) {
    if (!rel.endsWith(".json")) continue;
    jsonChecked += 1;
    try {
      JSON.parse(fs.readFileSync(path.join(repoRoot, rel), "utf8"));
    } catch (err) {
      errors.push(`${rel}：JSON 语法错误（${err.message}）`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, detail: errors.join("；") };
  }
  return {
    ok: true,
    detail: `UniqueKeyLoader 真解析 ${yamlItems.length} 个含 frontmatter 的 .md/.mdc（含 ${templateRenderedCount} 份渲染后模板）无语法错/无重复键/无多余空行；校验 ${jsonChecked} 个 .json 全部合法`,
  };
}

function check4RealBases(repoRoot, tree) {
  const errors = [];
  const baseFiles = tree.files.filter((rel) => rel.endsWith(".base")).sort();
  const expectedBases = [
    "99_系统/数据库/历史归档.base",
    "99_系统/数据库/知识卡总览.base",
    "99_系统/数据库/进行中总看板.base",
  ];
  for (const exp of expectedBases) {
    if (!baseFiles.includes(exp)) {
      errors.push(`缺少必需看板文件 ${exp}`);
    }
  }

  const basePayload = baseFiles.map((rel) => ({
    rel,
    content: fs.readFileSync(path.join(repoRoot, rel), "utf8"),
  }));

  const pyCode = `
import json, re, sys, yaml
${PY_UNIQUE_YAML_LOADER}

items = json.load(sys.stdin)
errs = []

ALLOWED_VIEW_TYPES = {"table", "cards", "list", "map"}
ALLOWED_FILTER_KEYS = {"and", "or", "not"}
ALLOWED_DIRECTIONS = {"ASC", "DESC"}

def collect_strings(obj):
    out = []
    if isinstance(obj, str):
        out.append(obj)
    elif isinstance(obj, list):
        for v in obj:
            out.extend(collect_strings(v))
    elif isinstance(obj, dict):
        for v in obj.values():
            out.extend(collect_strings(v))
    return out

def validate_filter_node(node, path_label):
    if isinstance(node, str):
        if not node.strip():
            errs.append(f"{path_label} 不可为空字符串")
        return
    if isinstance(node, dict):
        if len(node) == 0:
            errs.append(f"{path_label} 不可为空对象")
            return
        for k, v in node.items():
            if k not in ALLOWED_FILTER_KEYS:
                errs.append(f"{path_label} 包含非法过滤逻辑键 {k!r}（仅允许 and/or/not）")
                continue
            if not isinstance(v, list) or len(v) == 0:
                errs.append(f"{path_label}.{k} 必须为非空列表")
                continue
            for idx, sub in enumerate(v):
                validate_filter_node(sub, f"{path_label}.{k}[{idx}]")
        return
    errs.append(f"{path_label} 必须为非空 dict 或 str（实际：{type(node).__name__}）")

def has_not_folder(filter_obj, folder_name):
    if isinstance(filter_obj, dict):
        if "not" in filter_obj:
            not_strs = collect_strings(filter_obj["not"])
            if any(f'file.inFolder("{folder_name}")' in s or f"file.inFolder('{folder_name}')" in s for s in not_strs):
                return True
        for v in filter_obj.values():
            if has_not_folder(v, folder_name):
                return True
    elif isinstance(filter_obj, list):
        for v in filter_obj:
            if has_not_folder(v, folder_name):
                return True
    return False

bare_empty_re = re.compile(r'\\b(?:due|domain|tags|title)\\s*!=\\s*(?:""|\\x27\\x27)')
mcp_re = re.compile(r'\\b(?:contains|hasTag)\\(\\s*["\\x27]mcp["\\x27]\\s*\\)', re.I)

for item in items:
    rel = item["rel"]
    content = item["content"]
    try:
        data = yaml.load(content, Loader=UniqueKeyLoader)
    except Exception as exc:
        errs.append(f"{rel}：PyYAML 解析失败：{exc}")
        continue

    if not isinstance(data, dict):
        errs.append(f"{rel}：顶层结构不是 YAML 对象")
        continue
    for req_key in ("filters", "formulas", "properties", "views"):
        if req_key not in data:
            errs.append(f"{rel}：缺少必要顶层字段 {req_key}")

    # 严格类型校验：filters
    if "filters" in data:
        validate_filter_node(data["filters"], f"{rel}:filters")

    # 严格类型校验：formulas（必须为 dict 且键值均为非空 str）
    formulas = data.get("formulas")
    if not isinstance(formulas, dict):
        errs.append(f"{rel}：formulas 必须为 dict（实际：{type(formulas).__name__}）")
    else:
        for fk, fv in formulas.items():
            if not isinstance(fk, str) or not fk.strip():
                errs.append(f"{rel}：formulas 存在非法键 {fk!r}")
            if not isinstance(fv, str) or not fv.strip():
                errs.append(f"{rel}：formulas.{fk} 值必须为非空 str（实际：{type(fv).__name__}）")

    # 严格类型校验：properties（必须为 dict 且每个值均为 dict）
    properties = data.get("properties")
    if not isinstance(properties, dict):
        errs.append(f"{rel}：properties 必须为 dict（实际：{type(properties).__name__}）")
    else:
        for pk, pv in properties.items():
            if not isinstance(pk, str) or not pk.strip():
                errs.append(f"{rel}：properties 存在非法键 {pk!r}")
            if not isinstance(pv, dict):
                errs.append(f"{rel}：properties.{pk} 值必须为 dict（实际：{type(pv).__name__}）")

    # 严格类型校验：views（必须为非空 list，严格校验 type/name/order/groupBy/sort/filters/columnSize）
    views = data.get("views")
    if not isinstance(views, list) or len(views) == 0:
        errs.append(f"{rel}：views 必须为非空 list")
    else:
        for idx, v in enumerate(views):
            vpath = f"{rel}:views[{idx}]"
            if not isinstance(v, dict):
                errs.append(f"{vpath} 必须为 dict")
                continue
            vtype = v.get("type")
            if not isinstance(vtype, str) or vtype not in ALLOWED_VIEW_TYPES:
                errs.append(
                    f"{vpath}.type 非法（实际：{vtype!r}，仅允许 {sorted(ALLOWED_VIEW_TYPES)}）"
                )
            vname = v.get("name")
            if not isinstance(vname, str) or not vname.strip():
                errs.append(f"{vpath}.name 必须为非空 str")
            if "filters" in v:
                validate_filter_node(v["filters"], f"{vpath}.filters")
            if "order" in v:
                order = v["order"]
                if not isinstance(order, list) or len(order) == 0 or not all(isinstance(x, str) and x.strip() for x in order):
                    errs.append(f"{vpath}.order 必须为非空 list[str]")
            if "groupBy" in v:
                gb = v["groupBy"]
                if not isinstance(gb, dict) or not isinstance(gb.get("property"), str) or not gb["property"].strip():
                    errs.append(f"{vpath}.groupBy 必须为含非空 property(str) 的 dict")
                elif "direction" in gb and gb["direction"] not in ALLOWED_DIRECTIONS:
                    errs.append(f"{vpath}.groupBy.direction 非法（仅允许 ASC/DESC）")
            if "sort" in v:
                sort_list = v["sort"]
                if not isinstance(sort_list, list):
                    errs.append(f"{vpath}.sort 必须为 list")
                else:
                    for sidx, sitem in enumerate(sort_list):
                        if not isinstance(sitem, dict) or not isinstance(sitem.get("property"), str) or not sitem["property"].strip():
                            errs.append(f"{vpath}.sort[{sidx}] 必须为含非空 property(str) 的 dict")
                        elif "direction" in sitem and sitem["direction"] not in ALLOWED_DIRECTIONS:
                            errs.append(f"{vpath}.sort[{sidx}].direction 非法（仅允许 ASC/DESC）")
            if "columnSize" in v:
                cs = v["columnSize"]
                if not isinstance(cs, dict):
                    errs.append(f"{vpath}.columnSize 必须为 dict")
                else:
                    for ck, cv in cs.items():
                        if not isinstance(ck, str) or isinstance(cv, bool) or not isinstance(cv, (int, float)) or cv <= 0:
                            errs.append(f"{vpath}.columnSize.{ck} 必须为正数")

    # 检查排除 99_系统/模板 与 99_系统/示例参考
    if not has_not_folder(data.get("filters"), "99_系统/模板"):
        errs.append(f"{rel}：全局 filters 未排除 99_系统/模板")
    if not has_not_folder(data.get("filters"), "99_系统/示例参考"):
        errs.append(f"{rel}：全局 filters 未排除 99_系统/示例参考")

    # 检查禁止裸 != "" 易错判空与 mcp 硬编码
    all_strs = collect_strings(data)
    for s in all_strs:
        if bare_empty_re.search(s):
            errs.append(f"{rel}：存在易错判空写法（{s}），请改用安全判空 if(field, ...)")
        if mcp_re.search(s):
            errs.append(f"{rel}：检测到硬编码 mcp 过滤条件")

    # 历史归档.base 必须包含「待归档」视图
    if rel.endswith("历史归档.base") and isinstance(views, list):
        has_pending = any("待归档" in str(v.get("name", "")) for v in views if isinstance(v, dict))
        if not has_pending:
            errs.append(f"{rel}：缺少「待归档」视图")

print(json.dumps({"errors": errs}, ensure_ascii=False))
`;

  const pyRes = runPythonJson(pyCode, basePayload);
  errors.push(...pyRes.errors);

  for (const rel of tree.files) {
    if (!rel.endsWith(".base") && !rel.endsWith(".md") && !rel.endsWith(".mdc")) continue;
    if (rel.startsWith("99_系统/第三方许可/")) continue;
    const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    for (const legacy of LEGACY_ORBITOS_FOLDERS) {
      if (content.includes(legacy)) {
        errors.push(`${rel}：包含旧版 OrbitOS 目录名 ${legacy}`);
      }
    }
    for (const stale of STALE_V10_TOKENS) {
      if (content.includes(stale)) {
        errors.push(`${rel}：包含已清理的 V1.0 残留引用 ${stale}`);
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, detail: errors.join("；") };
  }
  return {
    ok: true,
    detail: `UniqueKeyLoader 真解析 ${baseFiles.length} 个 .base 看板全部合法（类型与视图集合强校验、排除模板与示例参考、安全判空、含待归档视图、0 旧目录与 mcp 残留）`,
  };
}

function stripCodeBlocksAndInlineCode(markdown) {
  const withoutFences = markdown.replace(/(^|\n)(`{3,})[^\n]*\n[\s\S]*?\n\2(?=\n|$)/g, "\n");
  return withoutFences.replace(/`[^`\n]+`/g, "");
}

function check5Wikilinks(repoRoot, tree) {
  const noteBasenames = new Set();
  const noteRelPaths = new Set();

  for (const rel of tree.files) {
    if (!rel.endsWith(".md")) continue;
    const noExt = rel.slice(0, -3);
    const base = path.posix.basename(noExt);
    noteBasenames.add(base);
    noteRelPaths.add(noExt);
  }

  const broken = [];
  let totalLinks = 0;

  for (const rel of tree.files) {
    if (!rel.endsWith(".md")) continue;
    if (!CONTENT_LINK_PREFIXES.some((prefix) => rel.startsWith(prefix))) continue;

    const raw = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    const cleaned = stripCodeBlocksAndInlineCode(raw);
    const regex = /(!?)\[\[([^\]\n]+)\]\]/g;
    let match;
    while ((match = regex.exec(cleaned)) !== null) {
      const inner = match[2].trim();
      if (!inner || inner.includes("{{")) continue;
      let target = inner.split("|")[0].split("#")[0].trim();
      if (!target) continue;
      if (target.endsWith(".md")) target = target.slice(0, -3);
      totalLinks += 1;

      if (!noteBasenames.has(target) && !noteRelPaths.has(target)) {
        broken.push(`${rel} -> [[${inner}]]`);
      }
    }
  }

  if (broken.length > 0) {
    return {
      ok: false,
      detail: `发现 ${broken.length} 处断链：${broken.join("；")}`,
    };
  }
  return {
    ok: true,
    detail: `内容目录与示例参考区共校验 ${totalLinks} 处内部 [[双向链接]]，全部有效解析，0 断链`,
  };
}

function check6OpenSourceCompliance(repoRoot) {
  const errors = [];
  const mustExist = [
    ["LICENSE", ["MIT License"]],
    ["99_系统/第三方许可/OrbitOS-LICENSE.txt", ["MIT License", "OrbitOS"]],
    ["99_系统/第三方许可/obsidian-skills-LICENSE.txt", ["MIT License", "Steph Ango"]],
    ["99_系统/第三方许可/NOTICE.md", ["MarsZ42/OrbitOS", "kepano/obsidian-skills", "Steph Ango"]],
  ];

  for (const [rel, tokens] of mustExist) {
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs)) {
      errors.push(`缺少许可/声明文件 ${rel}`);
      continue;
    }
    const text = fs.readFileSync(abs, "utf8");
    for (const token of tokens) {
      if (!text.includes(token)) {
        errors.push(`${rel} 缺少必要声明关键字「${token}」`);
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, detail: errors.join("；") };
  }
  return {
    ok: true,
    detail: "根 LICENSE、NOTICE.md（含 OrbitOS 与 Steph Ango / kepano/obsidian-skills）及两份上游 MIT 许可全文完整齐备",
  };
}

function check7ReleaseZips(repoRoot) {
  const openZip = path.join(repoRoot, "dist", "soloOS-v1.1.zip");
  const studentZip = path.join(repoRoot, "dist", "soloOS-v1.1-student.zip");
  const baselineFile = path.join(repoRoot, "99_系统", "同步工具", "release-clean-baselines.json");

  const pyCode = `
import hashlib, json, re, sys, zipfile, yaml
from pathlib import Path
${PY_UNIQUE_YAML_LOADER}

cfg = json.load(sys.stdin)
repo_root = Path(cfg["repoRoot"])
errs = []
summary = []

REQUIRED_BASELINES = [
    "00_关于我/关于我.md",
    "00_关于我/协作偏好.md",
    "00_关于我/已启用扩展包.md",
    "99_系统/对话版快捷包/豆包与网页大模型快捷卡.md",
]

# 校验仓库内 release-clean-baselines.json 与 4 份基线文件逐字节一致
baseline_path = Path(cfg["baselineFile"])
if not baseline_path.is_file():
    errs.append("缺少基线清单 99_系统/同步工具/release-clean-baselines.json")
else:
    try:
        bdoc = json.loads(baseline_path.read_text(encoding="utf-8"))
        bmap = bdoc.get("baselines") if isinstance(bdoc, dict) else None
        if not isinstance(bmap, dict) or set(bmap.keys()) != set(REQUIRED_BASELINES):
            errs.append("release-clean-baselines.json 未精确包含 4 份基线文件指纹")
        else:
            for rel in REQUIRED_BASELINES:
                fp = repo_root / rel
                if not fp.is_file():
                    errs.append(f"基线校验缺少文件 {rel}")
                    continue
                norm = fp.read_bytes().decode("utf-8-sig").replace("\\r\\n", "\\n").replace("\\r", "\\n").encode("utf-8")
                actual_sha = hashlib.sha256(norm).hexdigest()
                if actual_sha != bmap[rel]:
                    errs.append(f"基线指纹失配：{rel} 与 release-clean-baselines.json 不一致")
    except Exception as exc:
        errs.append(f"release-clean-baselines.json 解析失败：{exc}")

TEXT_EXTS = {".md", ".mdc", ".base", ".txt", ".json", ".toml", ".mjs", ".js", ".py", ".yml", ".yaml", ".gitignore"}
CONCRETE_FILE_EXTS = (".md", ".mjs", ".py", ".json", ".base", ".toml", ".txt")
RUNTIME_SKIP_PREFIXES = ("99_系统/初始备份/", "99_系统/课程预装/")
CLEAN_ONLY_GITKEEP_DIRS = [
    "soloOS/01_随手记/",
    "soloOS/02_每日记录/",
    "soloOS/03_进行中/",
    "soloOS/05_专题与资料/专题研究/",
    "soloOS/06_复盘与分析/",
]
STUDENT_FORBIDDEN_PREFIXES = [
    "soloOS/.claude/",
    "soloOS/.codex/",
    "soloOS/.gemini/",
    "soloOS/.trae/",
    "soloOS/.cursor/",
    "soloOS/CLAUDE.md",
    "soloOS/GEMINI.md",
    "soloOS/99_系统/同步工具/build-release-zip.py",
    "soloOS/99_系统/同步工具/verify-soloos.mjs",
    "soloOS/99_系统/同步工具/release-clean-baselines.json",
    "soloOS/.gitattributes",
]
OPEN_REQUIRED_PREFIXES = [
    "soloOS/.gitattributes",
    "soloOS/.claude/skills/",
    "soloOS/.codex/skills/",
    "soloOS/.gemini/skills/",
    "soloOS/.gemini/commands/",
    "soloOS/.codebuddy/skills/",
    "soloOS/.workbuddy/skills/",
    "soloOS/.trae/skills/",
    "soloOS/.obsidian/app.json",
    "soloOS/.obsidian/templates.json",
    "soloOS/00_先点我开始.md",
    "soloOS/99_系统/对话版快捷包/豆包与网页大模型快捷卡.md",
    "soloOS/99_系统/同步工具/sync-agents.mjs",
    "soloOS/99_系统/同步工具/build-release-zip.py",
    "soloOS/99_系统/同步工具/verify-soloos.mjs",
    "soloOS/99_系统/同步工具/release-clean-baselines.json",
]
STUDENT_REQUIRED_PREFIXES = [
    "soloOS/00_先点我开始.md",
    "soloOS/AGENTS.md",
    "soloOS/CODEBUDDY.md",
    "soloOS/.agents/skills/",
    "soloOS/.workbuddy/skills/",
    "soloOS/.codebuddy/skills/",
    "soloOS/99_系统/同步工具/sync-agents.mjs",
    "soloOS/99_系统/对话版快捷包/豆包与网页大模型快捷卡.md",
]
COMMON_REQUIRED_LICENSES = [
    "soloOS/LICENSE",
    "soloOS/99_系统/第三方许可/NOTICE.md",
    "soloOS/99_系统/第三方许可/OrbitOS-LICENSE.txt",
    "soloOS/99_系统/第三方许可/obsidian-skills-LICENSE.txt",
]

ref_pattern = re.compile(r'99_系统/[^\\s\\x60"\\x27()（）\\[\\]，。；：、|]+')

def in_ref_scan_scope(fn):
    return (
        fn in {"soloOS/00_先点我开始.md", "soloOS/AGENTS.md", "soloOS/CODEBUDDY.md"}
        or (fn.startswith("soloOS/00_关于我/") and fn.endswith(".md"))
        or (fn.startswith("soloOS/.agents/skills/") and fn.endswith("/SKILL.md"))
        or (fn.startswith("soloOS/99_系统/对话版快捷包/") and fn.endswith(".md"))
        or (fn.startswith("soloOS/99_系统/扩展包/") and fn.endswith(".md") and fn.count("/") == 3)
    )

for spec in cfg["zips"]:
    label = spec["label"]
    zip_path = Path(spec["path"])
    mode = spec["mode"]
    if not zip_path.is_file():
        errs.append(f"缺少发布包 {label}（{zip_path}）")
        continue
    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            bad_crc = zf.testzip()
            if bad_crc is not None:
                errs.append(f"{label}：CRC 校验损坏文件 {bad_crc}")
            infos = zf.infolist()
            names = [zi.filename for zi in infos]
            name_set = set(names)

            if not infos:
                errs.append(f"{label}：ZIP 为空")
                continue

            for zi in infos:
                fn = zi.filename
                if not fn.startswith("soloOS/"):
                    errs.append(f"{label}：存在非 soloOS/ 顶层条目 {fn}")
                if ((zi.external_attr >> 16) & 0o170000) == 0o120000:
                    errs.append(f"{label}：检测到软链接条目 {fn}")
                parts = fn.split("/")
                if any(p.startswith(".env") for p in parts):
                    errs.append(f"{label}：检测到禁止打包的 .env 条目 {fn}")
                if "初始备份" in fn:
                    errs.append(f"{label}：检测到禁止打包的初始备份条目 {fn}")
                if any(p in {".DS_Store", "Thumbs.db", ".git", "node_modules"} for p in parts):
                    errs.append(f"{label}：检测到噪音条目 {fn}")
                if ".obsidian/workspace" in fn or ".obsidian/cache" in fn:
                    errs.append(f"{label}：检测到 Obsidian 本地状态文件 {fn}")
                if ".workbuddy/memory" in fn or ".codebuddy/memory" in fn:
                    errs.append(f"{label}：检测到禁止打包的客户端自动记忆条目 {fn}")
                if not fn.isascii() and (zi.flag_bits & 0x800) == 0:
                    errs.append(f"{label}：非 ASCII 文件名缺少 UTF-8 标志（0x800）：{fn}")

                base_name = parts[-1]
                ext = Path(base_name).suffix.lower()
                if not fn.endswith("/") and (ext in TEXT_EXTS or base_name in {"LICENSE", ".gitignore", ".gitattributes"}):
                    raw = zf.read(zi)
                    if raw.startswith(b"\\xef\\xbb\\xbf"):
                        errs.append(f"{label}：文件含 UTF-8 BOM：{fn}")
                    if b"\\r\\n" in raw:
                        errs.append(f"{label}：文件含 CRLF 换行：{fn}")

            for req in COMMON_REQUIRED_LICENSES:
                if req not in name_set:
                    errs.append(f"{label}：缺少许可文件 {req}")

            prof_arc = "soloOS/00_关于我/关于我.md"
            if prof_arc not in name_set:
                errs.append(f"{label}：缺少 {prof_arc}")
            else:
                prof_text = zf.read(prof_arc).decode("utf-8")
                lines = prof_text.split("\\n")
                close_idx = lines.index("---", 1) if len(lines) > 1 and lines[0] == "---" and "---" in lines[1:] else -1
                if close_idx == -1:
                    errs.append(f"{label}：{prof_arc} 缺少合法 frontmatter")
                else:
                    fm = yaml.load("\\n".join(lines[1:close_idx]), Loader=UniqueKeyLoader)
                    if not isinstance(fm, dict) or fm.get("status") != "uninitialized":
                        errs.append(f"{label}：{prof_arc} 状态不是 uninitialized（实际：{fm.get('status') if isinstance(fm, dict) else fm}）")

            for clean_dir in CLEAN_ONLY_GITKEEP_DIRS:
                in_dir = [n for n in names if n.startswith(clean_dir) and not n.endswith("/")]
                bad_examples = [n for n in in_dir if not n.endswith("/.gitkeep")]
                if bad_examples:
                    errs.append(f"{label}：{clean_dir} 混入非 .gitkeep 文件：{', '.join(bad_examples)}")

            # 全范围扫描包内 99_系统/... 文件路径与目录路径（含以 / 结尾的目录引用）
            ref_checked_count = 0
            for fn in sorted(names):
                if not in_ref_scan_scope(fn):
                    continue
                content = zf.read(fn).decode("utf-8")
                for m in ref_pattern.finditer(content):
                    ref = m.group(0).rstrip(".,;:")
                    if any(tok in ref for tok in ("<", ">", "YYYY", "xxx", "*")):
                        continue
                    if any(ref == p or ref.startswith(p) or (ref + "/") == p for p in RUNTIME_SKIP_PREFIXES):
                        continue
                    ref_checked_count += 1
                    if ref.endswith("/"):
                        dir_pref = f"soloOS/{ref}"
                        if not any(n.startswith(dir_pref) for n in names):
                            errs.append(f"{label}：{fn} 引用了包内不存在的目录路径 {ref}")
                    elif ref.endswith(CONCRETE_FILE_EXTS):
                        target_arc = f"soloOS/{ref}"
                        if target_arc not in name_set:
                            errs.append(f"{label}：{fn} 引用了包内不存在的文件路径 {ref}")
                    else:
                        target_arc = f"soloOS/{ref}"
                        dir_pref = f"soloOS/{ref}/"
                        if target_arc not in name_set and not any(n.startswith(dir_pref) for n in names):
                            errs.append(f"{label}：{fn} 引用了包内不存在的路径 {ref}")

            if mode == "open":
                for pref in OPEN_REQUIRED_PREFIXES:
                    if not any(n == pref or n.startswith(pref) for n in names):
                        errs.append(f"{label}：缺少开源版必备项 {pref}")
            elif mode == "student":
                for pref in STUDENT_REQUIRED_PREFIXES:
                    if not any(n == pref or n.startswith(pref) for n in names):
                        errs.append(f"{label}：缺少学员版必备项 {pref}")
                for forb in STUDENT_FORBIDDEN_PREFIXES:
                    leaked = [n for n in names if n == forb or n.startswith(forb)]
                    if leaked:
                        errs.append(f"{label}：学员版未隐藏开发工具噪音：{leaked[0]}")
                # 校验学员包已启用扩展包页不包含缺失的课程扩展包模板行
                reg_arc = "soloOS/00_关于我/已启用扩展包.md"
                if reg_arc in name_set:
                    reg_content = zf.read(reg_arc).decode("utf-8")
                    if "课程扩展包模板" in reg_content:
                        errs.append(f"{label}：{reg_arc} 仍残留包内不存在的「课程扩展包模板」行")
                    if "99_系统/扩展包/每日资讯抓取/" not in reg_content:
                        errs.append(f"{label}：{reg_arc} 缺少内置扩展包 99_系统/扩展包/每日资讯抓取/")
                m_arc = "soloOS/.agents/skills/.soloos-managed.json"
                if m_arc in name_set:
                    m_obj = json.loads(zf.read(m_arc).decode("utf-8"))
                    if m_obj.get("mirrors") != [".codebuddy/skills", ".workbuddy/skills"]:
                        errs.append(f"{label}：学员包 mirrors 不是精确双目录子集（实际：{m_obj.get('mirrors')}）")

            summary.append(f"{label}（{len(infos)} 文件 / {zip_path.stat().st_size:,} 字节 / 校验文件与目录引用 {ref_checked_count} 处）")
    except Exception as exc:
        errs.append(f"{label}：解包校验异常：{exc}")

print(json.dumps({"errors": errs, "summary": summary}, ensure_ascii=False))
`;

  const pyRes = runPythonJson(pyCode, {
    repoRoot,
    baselineFile,
    zips: [
      { label: "dist/soloOS-v1.1.zip", path: openZip, mode: "open" },
      { label: "dist/soloOS-v1.1-student.zip", path: studentZip, mode: "student" },
    ],
  });

  if (pyRes.errors.length > 0) {
    return { ok: false, detail: pyRes.errors.join("；") };
  }
  return {
    ok: true,
    detail: `基线指纹 4/4 一致 ＋ 实测解包通过：${pyRes.summary.join(" ＋ ")}（0 软链接、0 .env、0 初始备份、0 .workbuddy/.codebuddy memory、UTF-8 标志完备、uninitialized、无假示例、包内文件与目录引用 100% 存在）`,
  };
}

function scanTextForIssues(label, text, hits) {
  const secretRules = [
    { label: "API 密钥（sk-）", regex: /\bsk-[A-Za-z0-9]{16,}\b/ },
    { label: "GitHub Token", regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
    { label: "Slack Token", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
    { label: "AWS Key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
    { label: "私钥块", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
    { label: "中国大陆手机号", regex: /(?<![0-9])1[3-9]\d{9}(?![0-9])/ },
    {
      label: "18 位身份证号",
      regex: /(?<![0-9])[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?![0-9])/,
    },
    {
      label: "疑似个人邮箱",
      regex: /\b[A-Za-z0-9._%+-]+@(?!example\.com\b|users\.noreply\.github\.com\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
    },
  ];

  for (const rule of secretRules) {
    if (rule.regex.test(text)) {
      hits.push(`${label} 命中 ${rule.label}`);
    }
  }
  for (const word of PERSONAL_TRACE_WORDS) {
    if (text.includes(word)) {
      hits.push(`${label} 命中个人痕迹词「${word}」`);
    }
  }
  for (const jargon of BANNED_JARGON_WORDS) {
    if (text.includes(jargon)) {
      hits.push(`${label} 命中禁用黑话/英文括号「${jargon}」`);
    }
  }
}

function check8PrivacyJargonAndBudget(repoRoot, tree) {
  const hits = [];

  const agentsPath = path.join(repoRoot, "AGENTS.md");
  let agentsInfo = "";
  if (!fs.existsSync(agentsPath)) {
    hits.push("缺少根目录 AGENTS.md");
  } else {
    const rawBuf = fs.readFileSync(agentsPath);
    const text = rawBuf.toString("utf8");
    const lineCount = text.replace(/\r\n/g, "\n").split("\n").length - (text.endsWith("\n") ? 1 : 0);
    const byteCount = rawBuf.length;
    agentsInfo = `AGENTS.md ${lineCount} 行 / ${(byteCount / 1024).toFixed(2)} KB`;
    if (lineCount > 65) {
      hits.push(`AGENTS.md 超出 65 行上限（实际 ${lineCount} 行）`);
    }
    if (byteCount > 4608) {
      hits.push(`AGENTS.md 超出 4.5 KB 上限（实际 ${byteCount} 字节）`);
    }
  }

  const textExts = new Set([
    ".md",
    ".mdc",
    ".base",
    ".txt",
    ".mjs",
    ".js",
    ".py",
    ".json",
    ".toml",
    ".yml",
    ".yaml",
  ]);
  let repoScanned = 0;
  for (const rel of tree.files) {
    if (rel === "99_系统/同步工具/verify-soloos.mjs") continue;
    const ext = path.extname(rel).toLowerCase();
    const base = path.basename(rel);
    if (!textExts.has(ext) && base !== "LICENSE" && base !== ".gitignore" && base !== ".gitattributes") continue;
    repoScanned += 1;
    const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    scanTextForIssues(rel, content, hits);
  }

  const pyCode = `
import json, sys, zipfile
from pathlib import Path

cfg = json.load(sys.stdin)
TEXT_EXTS = {".md", ".mdc", ".base", ".txt", ".mjs", ".js", ".py", ".json", ".toml", ".yml", ".yaml"}
out = []
for zip_path_str in cfg["zips"]:
    zp = Path(zip_path_str)
    if not zp.is_file():
        continue
    with zipfile.ZipFile(zp, "r") as zf:
        for zi in zf.infolist():
            fn = zi.filename
            if fn.endswith("/") or fn.endswith("99_系统/同步工具/verify-soloos.mjs"):
                continue
            base = fn.split("/")[-1]
            ext = Path(base).suffix.lower()
            if ext not in TEXT_EXTS and base not in {"LICENSE", ".gitignore", ".gitattributes"}:
                continue
            out.append({"label": f"{zp.name}:{fn}", "text": zf.read(zi).decode("utf-8", errors="replace")})
print(json.dumps(out, ensure_ascii=False))
`;

  const zipTexts = runPythonJson(pyCode, {
    zips: [
      path.join(repoRoot, "dist", "soloOS-v1.1.zip"),
      path.join(repoRoot, "dist", "soloOS-v1.1-student.zip"),
    ],
  });
  for (const item of zipTexts) {
    scanTextForIssues(item.label, item.text, hits);
  }

  if (hits.length > 0) {
    return { ok: false, detail: hits.join("；") };
  }
  return {
    ok: true,
    detail: `全仓 ${repoScanned} 文件 ＋ 两份 ZIP 内 ${zipTexts.length} 文件复扫通过（0 密钥/隐私、0 个人痕迹、0 禁用黑话与英文括号；${agentsInfo}）`,
  };
}

function main() {
  const { repoRoot } = parseArgs(process.argv.slice(2));
  ensurePythonWithPyYaml();
  const tree = walkAll(repoRoot);

  const checks = [
    ["1. 零软链接检查", check1ZeroSymlinks(tree)],
    ["2. 6 镜像与托管清单一致性", check2MirrorParity(repoRoot)],
    ["3. UniqueKeyLoader Frontmatter 真解析", check3RealYamlFrontmatter(repoRoot, tree)],
    ["4. UniqueKeyLoader .base 语法与类型校验", check4RealBases(repoRoot, tree)],
    ["5. 内部 [[双链]] 完整性", check5Wikilinks(repoRoot, tree)],
    ["6. 第三方开源合规检查", check6OpenSourceCompliance(repoRoot)],
    ["7. 两份成品 ZIP 解包与包内引用实测", check7ReleaseZips(repoRoot)],
    ["8. 隐私、黑话与体积预算复扫", check8PrivacyJargonAndBudget(repoRoot, tree)],
  ];

  console.log("=== soloOS V1.1 自动化体检报告（8 项真解析） ===");
  let allPass = true;
  for (const [name, result] of checks) {
    const icon = result.ok ? "PASS" : "FAIL";
    console.log(`[${icon}] ${name}：${result.detail}`);
    if (!result.ok) allPass = false;
  }

  if (!allPass) {
    console.error("\n自检未通过，请根据上方 FAIL 项修复后重新运行。");
    process.exit(1);
  }
  console.log("\n全部 8 项检查 100% 真实通过！");
}

try {
  main();
} catch (err) {
  console.error(`自检异常中止：${err.message}`);
  process.exit(1);
}
