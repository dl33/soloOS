#!/usr/bin/env node
/**
 * sync-agents.mjs — soloOS V1.1 跨平台多 AI 工具技能同步脚本（零依赖，零软链接）
 *
 * 核心能力：
 *   1. 将 `.agents/skills/` 中的托管技能以真实文件副本同步到 6 个镜像目录：
 *        - .claude/skills
 *        - .codex/skills
 *        - .gemini/skills
 *        - .codebuddy/skills
 *        - .workbuddy/skills
 *        - .trae/skills
 *   2. 拒空源防误删：源目录缺失或无有效 SKILL.md 时直接报错退出，绝不清零镜像；
 *   3. 托管清单保护：在 `.agents/skills/.soloos-managed.json` 记录托管技能与 SHA-256 哈希，
 *      只同步/清理托管技能，完整保留用户在镜像目录里自装的非托管技能；
 *   4. 冲突拦截与自动回滚：镜像中托管文件被手工修改且未传 `--force` 时拒绝覆盖并列出冲突；
 *      写入前留存内存快照，任一步失败自动回滚；支持 `--snapshot` 落盘快照到 `99_系统/初始备份/`；
 *   5. 全程零软链接强校验（源与目标均不允许软链接）。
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

const TARGET_MIRRORS = [
  ".claude/skills",
  ".codex/skills",
  ".gemini/skills",
  ".codebuddy/skills",
  ".workbuddy/skills",
  ".trae/skills",
];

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

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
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
    const skillDir = path.join(sourceDir, entry);
    const entryStat = fs.lstatSync(skillDir);
    if (!entryStat.isDirectory()) continue;

    const skillMd = path.join(skillDir, "SKILL.md");
    if (!fs.existsSync(skillMd) || !fs.lstatSync(skillMd).isFile()) {
      throw new Error(`技能目录缺少 SKILL.md：.agents/skills/${entry}`);
    }
    const skillMdBuf = fs.readFileSync(skillMd);
    if (skillMdBuf.toString("utf8").trim().length === 0) {
      throw new Error(`技能文件为空：.agents/skills/${entry}/SKILL.md`);
    }

    const relFiles = listRelativeFiles(repoRoot, skillDir);
    const filesMap = {};
    for (const relFile of relFiles) {
      const absFile = path.join(skillDir, relFile);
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

function loadPreviousManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) return null;
  const raw = fs.readFileSync(manifestPath, "utf8");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`托管清单 JSON 损坏，无法解析：${manifestPath}（${err.message}）`);
  }
  if (!parsed || typeof parsed !== "object" || typeof parsed.managedSkills !== "object") {
    throw new Error(`托管清单缺少合法 managedSkills 字段：${manifestPath}`);
  }
  return parsed;
}

function captureDirContents(repoRoot, dirPath) {
  if (!fs.existsSync(dirPath)) {
    return { existed: false, files: {} };
  }
  const files = {};
  for (const relFile of listRelativeFiles(repoRoot, dirPath)) {
    files[relFile] = fs.readFileSync(path.join(dirPath, relFile));
  }
  return { existed: true, files };
}

function restoreDirContents(dirPath, snapshot) {
  if (fs.existsSync(dirPath)) {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }
  if (!snapshot.existed) return;
  fs.mkdirSync(dirPath, { recursive: true });
  for (const [relFile, buf] of Object.entries(snapshot.files)) {
    const absFile = path.join(dirPath, relFile);
    fs.mkdirSync(path.dirname(absFile), { recursive: true });
    fs.writeFileSync(absFile, buf);
  }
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

function writeDiskSnapshot(repoRoot, manifestPath, managedNames) {
  const backupRoot = path.join(
    repoRoot,
    "99_系统",
    "初始备份",
    `${formatTimestamp()}-sync`
  );
  fs.mkdirSync(backupRoot, { recursive: true });

  if (fs.existsSync(manifestPath)) {
    const dst = path.join(backupRoot, ".agents", "skills", MANIFEST_FILENAME);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(manifestPath, dst);
  }

  for (const mirrorRel of TARGET_MIRRORS) {
    const mirrorDir = path.join(repoRoot, mirrorRel);
    if (!fs.existsSync(mirrorDir)) continue;
    for (const skillName of managedNames) {
      const skillDir = path.join(mirrorDir, skillName);
      if (!fs.existsSync(skillDir)) continue;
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

function detectConflicts(repoRoot, prevManagedSkills, currentManagedSkills, managedNames) {
  const conflicts = [];
  for (const mirrorRel of TARGET_MIRRORS) {
    const mirrorDir = path.join(repoRoot, mirrorRel);
    if (!fs.existsSync(mirrorDir)) continue;

    for (const skillName of managedNames) {
      const prevFiles = prevManagedSkills[skillName]?.files ?? {};
      const currFiles = currentManagedSkills[skillName]?.files ?? {};
      const trackedFiles = new Set([...Object.keys(prevFiles), ...Object.keys(currFiles)]);

      for (const relFile of [...trackedFiles].sort()) {
        const mirrorFile = path.join(mirrorDir, skillName, relFile);
        if (!fs.existsSync(mirrorFile)) continue;
        const mirrorHash = sha256File(mirrorFile);
        const prevHash = prevFiles[relFile];
        const srcHash = currFiles[relFile];

        if (prevHash && mirrorHash !== prevHash && mirrorHash !== srcHash) {
          conflicts.push(`${mirrorRel}/${skillName}/${relFile}`);
        }
      }
    }
  }
  return conflicts;
}

function buildManifestJson(currentManagedSkills) {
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
        mirrors: TARGET_MIRRORS,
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

  // 1. 强校验源目录（拒空源 + 零软链接）
  const { skills: currentManagedSkills, skillNames, totalFiles } = collectSourceSkills(
    repoRoot,
    sourceDir
  );

  // 2. 强校验全部 6 个目标镜像无软链接
  for (const mirrorRel of TARGET_MIRRORS) {
    assertNoSymlinks(repoRoot, path.join(repoRoot, mirrorRel));
  }

  // 3. 读取上次托管清单并计算受管技能集合
  const prevManifest = loadPreviousManifest(manifestPath);
  const prevManagedSkills = prevManifest?.managedSkills ?? {};
  const managedNames = [
    ...new Set([...Object.keys(prevManagedSkills), ...Object.keys(currentManagedSkills)]),
  ].sort();

  // 4. 冲突检查（未传 --force 时拒绝覆盖手工改过的托管文件）
  const conflicts = detectConflicts(
    repoRoot,
    prevManagedSkills,
    currentManagedSkills,
    managedNames
  );
  if (conflicts.length > 0 && !force) {
    console.error("同步中止：检测到以下托管镜像文件被手工修改，与上次同步快照及当前源均不一致：");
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

  for (const mirrorRel of TARGET_MIRRORS) {
    const mirrorDir = path.join(repoRoot, mirrorRel);
    const mirrorSnap = { existed: fs.existsSync(mirrorDir), skills: {} };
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
    diskSnapshotDir = writeDiskSnapshot(repoRoot, manifestPath, managedNames);
  }

  console.log(
    `soloOS 技能同步开始：源目录 .agents/skills/ 共 ${skillNames.length} 个托管技能、${totalFiles} 个文件`
  );
  if (diskSnapshotDir) {
    console.log(`  ✓ 已落盘同步前快照：${toPosix(path.relative(repoRoot, diskSnapshotDir))}`);
  }

  // 6. 执行同步，任一步失败自动回滚
  try {
    let totalMirroredFiles = 0;

    for (const mirrorRel of TARGET_MIRRORS) {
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
        if (fs.existsSync(oldDir)) {
          fs.rmSync(oldDir, { recursive: true, force: true });
          removedManaged += 1;
        }
      }

      // 同步当前全部托管技能
      for (const skillName of skillNames) {
        const srcSkillDir = path.join(sourceDir, skillName);
        const dstSkillDir = path.join(mirrorDir, skillName);
        fs.mkdirSync(dstSkillDir, { recursive: true });

        const prevFiles = prevManagedSkills[skillName]?.files ?? {};
        const currFiles = currentManagedSkills[skillName].files;

        // 清理该托管技能下已删除的旧托管子文件
        for (const oldRel of Object.keys(prevFiles)) {
          if (!currFiles[oldRel]) {
            const stalePath = path.join(dstSkillDir, oldRel);
            if (fs.existsSync(stalePath)) {
              fs.rmSync(stalePath, { force: true });
              removedManaged += 1;
            }
          }
        }
        pruneEmptyDirs(dstSkillDir);

        // 复制真实文件
        for (const relFile of Object.keys(currFiles).sort()) {
          const srcFile = path.join(srcSkillDir, relFile);
          const dstFile = path.join(dstSkillDir, relFile);
          fs.mkdirSync(path.dirname(dstFile), { recursive: true });
          fs.copyFileSync(srcFile, dstFile);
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
    const manifestJson = buildManifestJson(currentManagedSkills);
    fs.writeFileSync(manifestPath, manifestJson, "utf8");

    // 最终再确认零软链接
    for (const mirrorRel of TARGET_MIRRORS) {
      assertNoSymlinks(repoRoot, path.join(repoRoot, mirrorRel));
    }

    console.log(
      `同步完成：共覆盖 ${TARGET_MIRRORS.length} 个工具镜像目录，写入 ${totalMirroredFiles} 个真实文件副本，并更新 .agents/skills/${MANIFEST_FILENAME}（零软链接）。`
    );
  } catch (err) {
    console.error(`同步过程中出现错误，正在回滚至同步前状态：${err.message}`);
    for (const [mirrorRel, mirrorSnap] of Object.entries(memorySnapshot.mirrors)) {
      const mirrorDir = path.join(repoRoot, mirrorRel);
      for (const [skillName, skillSnap] of Object.entries(mirrorSnap.skills)) {
        restoreDirContents(path.join(mirrorDir, skillName), skillSnap);
      }
      if (!mirrorSnap.existed && fs.existsSync(mirrorDir) && fs.readdirSync(mirrorDir).length === 0) {
        fs.rmdirSync(mirrorDir);
      }
    }
    if (memorySnapshot.manifestExisted && memorySnapshot.manifestRaw) {
      fs.writeFileSync(manifestPath, memorySnapshot.manifestRaw);
    } else if (!memorySnapshot.manifestExisted && fs.existsSync(manifestPath)) {
      fs.rmSync(manifestPath, { force: true });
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
