#!/usr/bin/env node
/**
 * sync-agents.mjs — soloOS V1.1 跨平台多 AI 工具技能同步脚本（零依赖，零软链接）
 *
 * 核心能力：
 *   1. 支持全部 6 个工具镜像目录（若 `.soloos-managed.json` 声明了合法 `mirrors` 子集，如学员包仅含
 *      `.codebuddy/skills` 与 `.workbuddy/skills`，则自动尊重该子集，绝不凭空创建多余开发目录）：
 *        - .claude/skills
 *        - .codex/skills
 *        - .gemini/skills
 *        - .codebuddy/skills
 *        - .workbuddy/skills
 *        - .trae/skills
 *   2. 拒空源防误删：源目录缺失或无有效 SKILL.md 时直接报错退出，绝不清零镜像；
 *   3. 托管清单保护与路径安全校验：在 `.agents/skills/.soloos-managed.json` 记录托管技能与 SHA-256 哈希，
 *      强校验 `mirrors` 白名单以及所有 `skillName`/`relFile` 不含 `..`、非绝对路径、不越界；
 *      完整保留用户在镜像目录里自装的非托管技能；
 *   4. 全面冲突拦截与动态回滚：未传 `--force` 时拦截（a）托管文件手工修改、（b）同名自装/非托管文件冲突、
 *      （c）同名自装目录含源外额外文件；写入前留存内存快照，任一步失败自动清理新建目录并逐字节回滚；
 *      支持 `--snapshot` 落盘快照到 `99_系统/初始备份/YYYY-MM-DD-HHMMSS-sync/`；
 *   5. 全程零软链接强校验（源与目标均不允许软链接）；
 *   6. Windows 换行符/BOM 免疫：文本文件统一去 UTF-8 BOM 并把 CRLF/CR 归一化为 LF 后计算 SHA-256，
 *      写入镜像时直接写出无 BOM LF 字节（二进制文件保持原字节不变），杜绝 `core.autocrlf=true` 误报冲突。
 *
 * 用法：
 *   node 99_系统/同步工具/sync-agents.mjs [--force] [--snapshot] [--root <dir>]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..", "..");

const MANIFEST_FILENAME = ".soloos-managed.json";

const ALL_MIRRORS = Object.freeze([
  ".claude/skills",
  ".codex/skills",
  ".gemini/skills",
  ".codebuddy/skills",
  ".workbuddy/skills",
  ".trae/skills",
]);
const ALL_MIRRORS_SET = new Set(ALL_MIRRORS);

const TEXT_FILE_EXTS = new Set([
  ".md",
  ".mdc",
  ".base",
  ".json",
  ".toml",
  ".mjs",
  ".js",
  ".cjs",
  ".ts",
  ".py",
  ".txt",
  ".yml",
  ".yaml",
  ".sh",
  ".ps1",
  ".css",
  ".html",
  ".xml",
  ".csv",
  ".canvas",
]);

const TEXT_FILE_NAMES = new Set([
  "LICENSE",
  "NOTICE",
  ".gitignore",
  ".gitattributes",
  ".gitkeep",
]);

const BINARY_FILE_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".pdf",
  ".zip",
  ".gz",
  ".tar",
  ".7z",
  ".rar",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".mp3",
  ".mp4",
  ".wav",
  ".mov",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".wasm",
]);

const STRICT_UTF8_DECODER = new TextDecoder("utf-8", {
  fatal: true,
  ignoreBOM: true,
});

function parseArgs(argv) {
  let force = false;
  let snapshot = false;
  let repoRoot = DEFAULT_REPO_ROOT;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--force") {
      force = true;
    } else if (arg === "--snapshot") {
      snapshot = true;
    } else if (arg === "--root") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("参数 --root 缺少目录路径");
      }
      repoRoot = path.resolve(next);
      i += 1;
    } else if (arg === "-h" || arg === "--help") {
      console.log(
        "用法: node 99_系统/同步工具/sync-agents.mjs [--force] [--snapshot] [--root <dir>]"
      );
      process.exit(0);
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }

  return { force, snapshot, repoRoot };
}

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function normalizeFileBytes(filePath, rawBuf) {
  if (!Buffer.isBuffer(rawBuf) || rawBuf.length === 0) {
    return rawBuf;
  }
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath);
  const isKnownText = TEXT_FILE_EXTS.has(ext) || TEXT_FILE_NAMES.has(base);
  if (!isKnownText && BINARY_FILE_EXTS.has(ext)) {
    return rawBuf;
  }
  // 含 NUL 字节的一律视作二进制文件，保持原字节不变
  if (rawBuf.includes(0)) {
    return rawBuf;
  }
  const hasBom =
    rawBuf.length >= 3 &&
    rawBuf[0] === 0xef &&
    rawBuf[1] === 0xbb &&
    rawBuf[2] === 0xbf;
  const payload = hasBom ? rawBuf.subarray(3) : rawBuf;
  let text;
  try {
    text = STRICT_UTF8_DECODER.decode(payload);
  } catch {
    // 非合法 UTF-8 视作二进制文件，保持原字节不变
    return rawBuf;
  }
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!hasBom && normalized === text) {
    return rawBuf;
  }
  return Buffer.from(normalized, "utf8");
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  const rawBuf = fs.readFileSync(filePath);
  return sha256Buffer(normalizeFileBytes(filePath, rawBuf));
}

function formatTimestampMs(date = new Date()) {
  const pad = (n, len = 2) => String(n).padStart(len, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-` +
    `${pad(date.getMilliseconds(), 3)}`
  );
}

function allocateUniqueSnapshotDir(repoRoot) {
  const backupParent = path.join(repoRoot, "99_系统", "初始备份");
  fs.mkdirSync(backupParent, { recursive: true });
  const baseName = `${formatTimestampMs()}-sync`;

  for (let seq = 1; seq <= 1000; seq += 1) {
    const dirName = seq === 1 ? baseName : `${baseName}-${seq}`;
    const candidate = path.join(backupParent, dirName);
    try {
      // 原子独占创建叶目录（不传 recursive: true），杜绝同秒/同毫秒连跑覆盖旧快照
      fs.mkdirSync(candidate);
      return candidate;
    } catch (err) {
      if (err && err.code === "EEXIST") {
        continue;
      }
      throw err;
    }
  }
  throw new Error("无法分配唯一快照目录：同毫秒快照冲突次数超过上限");
}

function assertContainedPath(rootDir, candidatePath, label) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(candidatePath);
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(resolvedRoot + path.sep)
  ) {
    throw new Error(`路径越界拦截：${label} 试图越出安全根目录`);
  }
}

function assertSafeSkillName(skillName, contextLabel) {
  if (typeof skillName !== "string" || skillName.length === 0) {
    throw new Error(`${contextLabel} 存在空技能名`);
  }
  if (
    skillName === "." ||
    skillName === ".." ||
    skillName.startsWith(".") ||
    skillName.includes("/") ||
    skillName.includes("\\") ||
    skillName.includes("..") ||
    skillName.includes("\0") ||
    path.isAbsolute(skillName)
  ) {
    throw new Error(`路径安全拦截：${contextLabel} 中技能名非法（${skillName}）`);
  }
}

function assertSafeRelFile(relFile, contextLabel) {
  if (typeof relFile !== "string" || relFile.length === 0) {
    throw new Error(`${contextLabel} 存在空文件路径`);
  }
  if (
    relFile.includes("\\") ||
    relFile.includes("\0") ||
    relFile.startsWith("/") ||
    path.isAbsolute(relFile)
  ) {
    throw new Error(`路径安全拦截：${contextLabel} 中相对路径非法（${relFile}）`);
  }
  const segments = relFile.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      throw new Error(`路径安全拦截：${contextLabel} 包含越界片段（${relFile}）`);
    }
  }
}

function assertPathNotSymlinkChain(repoRoot, targetPath) {
  const rel = path.relative(repoRoot, targetPath);
  const parts = rel.split(path.sep).filter(Boolean);
  let cursor = repoRoot;
  for (const part of parts) {
    cursor = path.join(cursor, part);
    if (!fs.existsSync(cursor)) {
      try {
        const stat = fs.lstatSync(cursor);
        if (stat.isSymbolicLink()) {
          throw new Error(`检测到不允许的软链接：${toPosix(path.relative(repoRoot, cursor))}`);
        }
      } catch (err) {
        if (err && err.code === "ENOENT") {
          break;
        }
        throw err;
      }
      break;
    }
    const stat = fs.lstatSync(cursor);
    if (stat.isSymbolicLink()) {
      throw new Error(`检测到不允许的软链接：${toPosix(path.relative(repoRoot, cursor))}`);
    }
  }
}

function assertNoSymlinks(repoRoot, dirPath) {
  assertPathNotSymlinkChain(repoRoot, dirPath);
  if (!fs.existsSync(dirPath)) return;
  const rootStat = fs.lstatSync(dirPath);
  if (rootStat.isSymbolicLink()) {
    throw new Error(`检测到不允许的软链接：${toPosix(path.relative(repoRoot, dirPath))}`);
  }
  if (!rootStat.isDirectory()) return;

  for (const entry of fs.readdirSync(dirPath)) {
    if (entry === ".DS_Store") continue;
    const full = path.join(dirPath, entry);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) {
      throw new Error(`检测到不允许的软链接：${toPosix(path.relative(repoRoot, full))}`);
    }
    if (stat.isDirectory()) {
      assertNoSymlinks(repoRoot, full);
    }
  }
}

function listRelativeFiles(repoRoot, rootDir, currentDir = rootDir) {
  const result = [];
  if (!fs.existsSync(currentDir)) return result;
  for (const entry of fs.readdirSync(currentDir).sort()) {
    if (entry === ".DS_Store") continue;
    const full = path.join(currentDir, entry);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) {
      throw new Error(`检测到不允许的软链接：${toPosix(path.relative(repoRoot, full))}`);
    }
    if (stat.isDirectory()) {
      result.push(...listRelativeFiles(repoRoot, rootDir, full));
    } else if (stat.isFile()) {
      result.push(toPosix(path.relative(rootDir, full)));
    }
  }
  return result;
}

function collectSourceSkills(repoRoot, sourceDir) {
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`拒空源保护触发：未找到技能源目录 ${toPosix(path.relative(repoRoot, sourceDir))}`);
  }
  assertNoSymlinks(repoRoot, sourceDir);

  const stat = fs.lstatSync(sourceDir);
  if (!stat.isDirectory()) {
    throw new Error(`技能源路径不是目录：${toPosix(path.relative(repoRoot, sourceDir))}`);
  }

  const skills = {};
  let totalFiles = 0;

  for (const entry of fs.readdirSync(sourceDir).sort()) {
    if (entry === ".DS_Store" || entry === MANIFEST_FILENAME || entry.startsWith(".")) continue;
    assertSafeSkillName(entry, ".agents/skills/");
    const skillDir = path.join(sourceDir, entry);
    assertContainedPath(sourceDir, skillDir, `.agents/skills/${entry}`);
    const entryStat = fs.lstatSync(skillDir);
    if (!entryStat.isDirectory()) continue;

    const skillMd = path.join(skillDir, "SKILL.md");
    if (!fs.existsSync(skillMd) || !fs.lstatSync(skillMd).isFile()) {
      throw new Error(`技能目录缺少 SKILL.md：.agents/skills/${entry}`);
    }
    const skillMdBuf = normalizeFileBytes(skillMd, fs.readFileSync(skillMd));
    if (skillMdBuf.toString("utf8").trim().length === 0) {
      throw new Error(`技能文件为空：.agents/skills/${entry}/SKILL.md`);
    }

    const relFiles = listRelativeFiles(repoRoot, skillDir);
    const filesMap = {};
    for (const relFile of relFiles) {
      assertSafeRelFile(relFile, `.agents/skills/${entry}`);
      const absFile = path.join(skillDir, relFile);
      assertContainedPath(skillDir, absFile, `.agents/skills/${entry}/${relFile}`);
      filesMap[relFile] = sha256File(absFile);
      totalFiles += 1;
    }
    skills[entry] = { files: filesMap };
  }

  const skillNames = Object.keys(skills).sort();
  if (skillNames.length === 0) {
    throw new Error(
      "拒空源保护触发：.agents/skills/ 中未找到任何包含 SKILL.md 的有效技能目录，已中止同步（镜像原样保留）。"
    );
  }

  return { skills, skillNames, totalFiles };
}

function loadPreviousManifest(repoRoot, sourceDir, manifestPath) {
  if (!fs.existsSync(manifestPath)) return null;
  const raw = normalizeFileBytes(manifestPath, fs.readFileSync(manifestPath)).toString("utf8");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`托管清单 JSON 损坏，无法解析：${manifestPath}（${err.message}）`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`托管清单顶层必须为 JSON 对象：${manifestPath}`);
  }
  if (
    !parsed.managedSkills ||
    typeof parsed.managedSkills !== "object" ||
    Array.isArray(parsed.managedSkills)
  ) {
    throw new Error(`托管清单缺少合法 managedSkills 对象：${manifestPath}`);
  }

  // 校验 mirrors 白名单（若存在）
  let validatedMirrors = null;
  if (parsed.mirrors !== undefined) {
    if (!Array.isArray(parsed.mirrors) || parsed.mirrors.length === 0) {
      throw new Error(`托管清单 mirrors 必须为非空数组：${manifestPath}`);
    }
    const seen = new Set();
    validatedMirrors = [];
    for (const mirrorRel of parsed.mirrors) {
      if (typeof mirrorRel !== "string" || !ALL_MIRRORS_SET.has(mirrorRel)) {
        throw new Error(
          `路径安全拦截：托管清单 mirrors 包含白名单之外的目标（${String(mirrorRel)}）`
        );
      }
      if (seen.has(mirrorRel)) {
        throw new Error(`托管清单 mirrors 存在重复项：${mirrorRel}`);
      }
      seen.add(mirrorRel);
      assertContainedPath(repoRoot, path.join(repoRoot, mirrorRel), mirrorRel);
      validatedMirrors.push(mirrorRel);
    }
  }

  // 校验所有 skillName 与 relFile 路径安全性
  for (const [skillName, skillObj] of Object.entries(parsed.managedSkills)) {
    assertSafeSkillName(skillName, MANIFEST_FILENAME);
    assertContainedPath(sourceDir, path.join(sourceDir, skillName), `${MANIFEST_FILENAME}:${skillName}`);
    if (
      !skillObj ||
      typeof skillObj !== "object" ||
      !skillObj.files ||
      typeof skillObj.files !== "object" ||
      Array.isArray(skillObj.files)
    ) {
      throw new Error(`托管清单技能项结构非法：${skillName}`);
    }
    for (const [relFile, hashVal] of Object.entries(skillObj.files)) {
      assertSafeRelFile(relFile, `${MANIFEST_FILENAME}:${skillName}`);
      assertContainedPath(
        path.join(sourceDir, skillName),
        path.join(sourceDir, skillName, relFile),
        `${MANIFEST_FILENAME}:${skillName}/${relFile}`
      );
      if (typeof hashVal !== "string" || !/^[0-9a-f]{64}$/i.test(hashVal)) {
        throw new Error(`托管清单哈希值格式非法：${skillName}/${relFile}`);
      }
    }
  }

  return {
    ...parsed,
    mirrors: validatedMirrors,
  };
}

function captureDirContents(repoRoot, dirPath) {
  if (!fs.existsSync(dirPath)) {
    return { existed: false, isDir: false, files: {} };
  }
  const stat = fs.lstatSync(dirPath);
  if (!stat.isDirectory()) {
    return { existed: true, isDir: false, raw: fs.readFileSync(dirPath), files: {} };
  }
  const files = {};
  for (const relFile of listRelativeFiles(repoRoot, dirPath)) {
    files[relFile] = fs.readFileSync(path.join(dirPath, relFile));
  }
  return { existed: true, isDir: true, files };
}

function pruneEmptyDirs(rootDir, currentDir = rootDir) {
  if (!fs.existsSync(currentDir)) return;
  for (const entry of fs.readdirSync(currentDir)) {
    const full = path.join(currentDir, entry);
    if (fs.lstatSync(full).isDirectory()) {
      pruneEmptyDirs(rootDir, full);
    }
  }
  if (currentDir !== rootDir && fs.readdirSync(currentDir).length === 0) {
    fs.rmdirSync(currentDir);
  }
}

function restoreDirContentsSmart(repoRoot, dirPath, snapshot) {
  if (!snapshot.existed) {
    if (fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
    return;
  }

  if (!snapshot.isDir) {
    if (fs.existsSync(dirPath) && fs.lstatSync(dirPath).isDirectory()) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
    if (!fs.existsSync(dirPath) || Buffer.compare(fs.readFileSync(dirPath), snapshot.raw) !== 0) {
      fs.writeFileSync(dirPath, snapshot.raw);
    }
    return;
  }

  fs.mkdirSync(dirPath, { recursive: true });
  const currentFiles = listRelativeFiles(repoRoot, dirPath);
  for (const relFile of currentFiles) {
    if (!(relFile in snapshot.files)) {
      fs.rmSync(path.join(dirPath, relFile), { force: true });
    }
  }
  pruneEmptyDirs(dirPath);

  for (const [relFile, origBuf] of Object.entries(snapshot.files)) {
    const absFile = path.join(dirPath, relFile);
    fs.mkdirSync(path.dirname(absFile), { recursive: true });
    if (fs.existsSync(absFile)) {
      const currBuf = fs.readFileSync(absFile);
      if (Buffer.compare(currBuf, origBuf) === 0) {
        continue;
      }
    }
    fs.writeFileSync(absFile, origBuf);
  }
}

function writeDiskSnapshot(repoRoot, manifestPath, activeMirrors, managedNames) {
  const backupRoot = allocateUniqueSnapshotDir(repoRoot);

  if (fs.existsSync(manifestPath)) {
    const dst = path.join(backupRoot, ".agents", "skills", MANIFEST_FILENAME);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(manifestPath, dst);
  }

  for (const mirrorRel of activeMirrors) {
    const mirrorDir = path.join(repoRoot, mirrorRel);
    if (!fs.existsSync(mirrorDir)) continue;
    for (const skillName of managedNames) {
      const skillDir = path.join(mirrorDir, skillName);
      if (!fs.existsSync(skillDir) || !fs.lstatSync(skillDir).isDirectory()) continue;
      for (const relFile of listRelativeFiles(repoRoot, skillDir)) {
        const src = path.join(skillDir, relFile);
        const dst = path.join(backupRoot, mirrorRel, skillName, relFile);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      }
    }
  }

  return backupRoot;
}

function detectConflicts(repoRoot, activeMirrors, prevManagedSkills, currentManagedSkills, managedNames) {
  const conflicts = [];
  for (const mirrorRel of activeMirrors) {
    const mirrorDir = path.join(repoRoot, mirrorRel);
    if (!fs.existsSync(mirrorDir)) continue;

    for (const skillName of managedNames) {
      const prevSkill = prevManagedSkills[skillName];
      const currSkill = currentManagedSkills[skillName];
      const prevFiles = prevSkill?.files ?? {};
      const currFiles = currSkill?.files ?? {};
      const mirrorSkillDir = path.join(mirrorDir, skillName);

      if (!fs.existsSync(mirrorSkillDir)) continue;
      const dirStat = fs.lstatSync(mirrorSkillDir);
      if (!dirStat.isDirectory()) {
        conflicts.push(`${mirrorRel}/${skillName}（同名非目录文件冲突）`);
        continue;
      }

      const trackedFiles = new Set([...Object.keys(prevFiles), ...Object.keys(currFiles)]);
      for (const relFile of [...trackedFiles].sort()) {
        const mirrorFile = path.join(mirrorSkillDir, relFile);
        if (!fs.existsSync(mirrorFile)) continue;
        const mirrorHash = sha256File(mirrorFile);
        const prevHash = prevFiles[relFile];
        const srcHash = currFiles[relFile];

        if (prevHash) {
          if (mirrorHash !== prevHash && mirrorHash !== srcHash) {
            conflicts.push(`${mirrorRel}/${skillName}/${relFile}（托管文件被手工修改）`);
          }
        } else if (mirrorHash !== srcHash) {
          conflicts.push(`${mirrorRel}/${skillName}/${relFile}（存在同名自装/非托管文件且内容与源不同）`);
        }
      }

      // 拦截同名自装目录中含有源技能之外的额外文件
      const existingMirrorFiles = listRelativeFiles(repoRoot, mirrorSkillDir);
      if (!prevSkill) {
        for (const existingRel of existingMirrorFiles) {
          if (!(existingRel in currFiles)) {
            conflicts.push(
              `${mirrorRel}/${skillName}/${existingRel}（同名自装技能目录含源外额外文件）`
            );
          }
        }
      } else if (!currSkill) {
        // 卸载旧托管技能时，若镜像目录内存在用户额外放入的非托管文件，也拦截保护
        for (const existingRel of existingMirrorFiles) {
          if (!(existingRel in prevFiles)) {
            conflicts.push(
              `${mirrorRel}/${skillName}/${existingRel}（待清理托管目录含用户新增非托管文件）`
            );
          }
        }
      }
    }
  }
  return conflicts;
}

function buildManifestJson(activeMirrors, currentManagedSkills) {
  const ordered = {};
  for (const skillName of Object.keys(currentManagedSkills).sort()) {
    const orderedFiles = {};
    for (const relFile of Object.keys(currentManagedSkills[skillName].files).sort()) {
      orderedFiles[relFile] = currentManagedSkills[skillName].files[relFile];
    }
    ordered[skillName] = { files: orderedFiles };
  }
  return (
    JSON.stringify(
      {
        schemaVersion: 1,
        generatedBy: "99_系统/同步工具/sync-agents.mjs",
        mirrors: activeMirrors,
        managedSkills: ordered,
      },
      null,
      2
    ) + "\n"
  );
}

function main() {
  const { force, snapshot, repoRoot } = parseArgs(process.argv.slice(2));
  const sourceDir = path.join(repoRoot, ".agents", "skills");
  const manifestPath = path.join(sourceDir, MANIFEST_FILENAME);

  // 1. 强校验源目录（拒空源 + 零软链接 + 路径安全）
  const { skills: currentManagedSkills, skillNames, totalFiles } = collectSourceSkills(
    repoRoot,
    sourceDir
  );

  // 2. 读取并强校验上次托管清单（含路径越界与 mirrors 白名单检查）
  const prevManifest = loadPreviousManifest(repoRoot, sourceDir, manifestPath);
  const prevManagedSkills = prevManifest?.managedSkills ?? {};
  const activeMirrors = prevManifest?.mirrors ? [...prevManifest.mirrors] : [...ALL_MIRRORS];

  // 3. 强校验全部目标镜像无软链接
  for (const mirrorRel of activeMirrors) {
    assertNoSymlinks(repoRoot, path.join(repoRoot, mirrorRel));
  }

  const managedNames = [
    ...new Set([...Object.keys(prevManagedSkills), ...Object.keys(currentManagedSkills)]),
  ].sort();

  // 4. 冲突检查（托管修改 + 同名自装文件/额外文件均拦截，除非 --force）
  const conflicts = detectConflicts(
    repoRoot,
    activeMirrors,
    prevManagedSkills,
    currentManagedSkills,
    managedNames
  );
  if (conflicts.length > 0 && !force) {
    console.error("同步中止：检测到以下冲突项，拒绝静默覆盖或删除：");
    for (const item of conflicts) {
      console.error(`  - ${item}`);
    }
    console.error("如需确认以 `.agents/skills/` 覆盖，请附加 `--force`（建议同时加 `--snapshot` 留存快照）。");
    process.exit(1);
  }

  // 5. 写入前准备内存回滚快照（以及可选的磁盘快照）
  const memorySnapshot = {
    manifestExisted: fs.existsSync(manifestPath),
    manifestRaw: fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath) : null,
    mirrors: {},
  };

  for (const mirrorRel of activeMirrors) {
    const mirrorDir = path.join(repoRoot, mirrorRel);
    const parentDir = path.dirname(mirrorDir);
    const mirrorSnap = {
      existed: fs.existsSync(mirrorDir),
      parentExisted: fs.existsSync(parentDir),
      skills: {},
    };
    for (const skillName of managedNames) {
      mirrorSnap.skills[skillName] = captureDirContents(
        repoRoot,
        path.join(mirrorDir, skillName)
      );
    }
    memorySnapshot.mirrors[mirrorRel] = mirrorSnap;
  }

  let diskSnapshotDir = null;
  if (snapshot) {
    diskSnapshotDir = writeDiskSnapshot(repoRoot, manifestPath, activeMirrors, managedNames);
  }

  console.log(
    `soloOS 技能同步开始：源目录 .agents/skills/ 共 ${skillNames.length} 个托管技能、${totalFiles} 个文件（目标镜像 ${activeMirrors.length} 个）`
  );
  if (diskSnapshotDir) {
    console.log(`  ✓ 已落盘同步前快照：${toPosix(path.relative(repoRoot, diskSnapshotDir))}`);
  }

  // 6. 执行同步，任一步失败自动清理新建目录并逐字节回滚
  try {
    let totalMirroredFiles = 0;

    for (const mirrorRel of activeMirrors) {
      const mirrorDir = path.join(repoRoot, mirrorRel);
      fs.mkdirSync(mirrorDir, { recursive: true });

      let copiedCount = 0;
      let removedManaged = 0;

      // 统计该镜像中用户自装的非托管技能，确保绝不触碰
      const unmanagedEntries = fs
        .readdirSync(mirrorDir)
        .filter((entry) => entry !== ".DS_Store" && !managedNames.includes(entry));

      // 清理已从源移除的旧托管技能
      for (const oldSkill of Object.keys(prevManagedSkills)) {
        if (currentManagedSkills[oldSkill]) continue;
        const oldDir = path.join(mirrorDir, oldSkill);
        assertContainedPath(mirrorDir, oldDir, `${mirrorRel}/${oldSkill}`);
        if (fs.existsSync(oldDir)) {
          fs.rmSync(oldDir, { recursive: true, force: true });
          removedManaged += 1;
        }
      }

      // 同步当前全部托管技能
      for (const skillName of skillNames) {
        const srcSkillDir = path.join(sourceDir, skillName);
        const dstSkillDir = path.join(mirrorDir, skillName);
        assertContainedPath(mirrorDir, dstSkillDir, `${mirrorRel}/${skillName}`);
        if (fs.existsSync(dstSkillDir) && !fs.lstatSync(dstSkillDir).isDirectory()) {
          fs.rmSync(dstSkillDir, { force: true });
        }
        fs.mkdirSync(dstSkillDir, { recursive: true });

        const prevFiles = prevManagedSkills[skillName]?.files ?? {};
        const currFiles = currentManagedSkills[skillName].files;

        // 清理该托管技能下已删除的旧托管子文件
        for (const oldRel of Object.keys(prevFiles)) {
          if (!currFiles[oldRel]) {
            const stalePath = path.join(dstSkillDir, oldRel);
            assertContainedPath(dstSkillDir, stalePath, `${mirrorRel}/${skillName}/${oldRel}`);
            if (fs.existsSync(stalePath)) {
              fs.rmSync(stalePath, { force: true });
              removedManaged += 1;
            }
          }
        }
        pruneEmptyDirs(dstSkillDir);

        // 复制真实文件（文本文件直接写出归一化后的无 BOM LF 字节，二进制文件保持原字节）
        for (const relFile of Object.keys(currFiles).sort()) {
          const srcFile = path.join(srcSkillDir, relFile);
          const dstFile = path.join(dstSkillDir, relFile);
          assertContainedPath(dstSkillDir, dstFile, `${mirrorRel}/${skillName}/${relFile}`);
          fs.mkdirSync(path.dirname(dstFile), { recursive: true });
          const outBuf = normalizeFileBytes(srcFile, fs.readFileSync(srcFile));
          fs.writeFileSync(dstFile, outBuf);
          copiedCount += 1;
        }
      }

      totalMirroredFiles += copiedCount;
      const extraNote = [];
      if (removedManaged > 0) extraNote.push(`清理旧托管项 ${removedManaged} 个`);
      if (unmanagedEntries.length > 0) {
        extraNote.push(`原样保留自装技能 ${unmanagedEntries.length} 个（${unmanagedEntries.join(", ")}）`);
      }
      console.log(
        `  ✓ ${mirrorRel.padEnd(20)} 已同步 ${copiedCount} 个真实文件${
          extraNote.length > 0 ? `（${extraNote.join("；")}）` : ""
        }`
      );
    }

    // 写入托管清单
    const manifestJson = buildManifestJson(activeMirrors, currentManagedSkills);
    fs.writeFileSync(manifestPath, manifestJson, "utf8");

    // 最终再确认零软链接
    for (const mirrorRel of activeMirrors) {
      assertNoSymlinks(repoRoot, path.join(repoRoot, mirrorRel));
    }

    console.log(
      `同步完成：共覆盖 ${activeMirrors.length} 个工具镜像目录，写入 ${totalMirroredFiles} 个真实文件副本，并更新 .agents/skills/${MANIFEST_FILENAME}（零软链接）。`
    );
  } catch (err) {
    console.error(`同步过程中出现错误，正在回滚至同步前状态：${err.message}`);
    const rollbackErrors = [];
    for (const [mirrorRel, mirrorSnap] of Object.entries(memorySnapshot.mirrors)) {
      const mirrorDir = path.join(repoRoot, mirrorRel);
      for (const [skillName, skillSnap] of Object.entries(mirrorSnap.skills)) {
        try {
          restoreDirContentsSmart(repoRoot, path.join(mirrorDir, skillName), skillSnap);
        } catch (rbErr) {
          rollbackErrors.push(`${mirrorRel}/${skillName}: ${rbErr.message}`);
        }
      }
      try {
        if (!mirrorSnap.existed && fs.existsSync(mirrorDir) && fs.readdirSync(mirrorDir).length === 0) {
          fs.rmdirSync(mirrorDir);
        }
        const parentDir = path.dirname(mirrorDir);
        if (!mirrorSnap.parentExisted && fs.existsSync(parentDir) && fs.readdirSync(parentDir).length === 0) {
          fs.rmdirSync(parentDir);
        }
      } catch (rbErr) {
        rollbackErrors.push(`${mirrorRel}: ${rbErr.message}`);
      }
    }
    try {
      if (memorySnapshot.manifestExisted && memorySnapshot.manifestRaw) {
        fs.writeFileSync(manifestPath, memorySnapshot.manifestRaw);
      } else if (!memorySnapshot.manifestExisted && fs.existsSync(manifestPath)) {
        fs.rmSync(manifestPath, { force: true });
      }
    } catch (rbErr) {
      rollbackErrors.push(`${MANIFEST_FILENAME}: ${rbErr.message}`);
    }

    if (rollbackErrors.length > 0) {
      console.error(`回滚存在未完全恢复项：${rollbackErrors.join("；")}`);
    } else {
      console.error("已完成全量回滚：已写入的镜像目录与托管清单均已逐字节恢复至同步前状态。");
    }
    process.exit(1);
  }
}

try {
  main();
} catch (err) {
  console.error(`同步失败：${err.message}`);
  process.exit(1);
}
