#!/usr/bin/env python3
"""
build-release-zip.py — soloOS V1.1 严格发布白名单打包脚本（零软链接、防隐私与个性化残留安全门）

默认单次运行同时生成两份发布成品包：
  1. dist/soloOS-v1.1.zip          （开源母仓完整版：含 6 大工具镜像、.gemini/commands、.obsidian、全部同步/打包/自检工具等）
  2. dist/soloOS-v1.1-student.zip  （干净学员版：保留 00_先点我开始.md、AGENTS.md、CODEBUDDY.md、
                                    .agents/.workbuddy/.codebuddy 技能、零依赖 sync-agents.mjs、豆包快捷卡、第三方许可与干净开箱目录，
                                    隐藏 .claude/.codex/.gemini/.trae/.cursor/CLAUDE.md/GEMINI.md 及构建/自检开发脚本）

支持按课程预装扩展包：
  python3 99_系统/同步工具/build-release-zip.py --mode student --pack 课程扩展包模板

安全红线：
  - 仅使用显式发布白名单，绝不做黑名单全仓扫描；
  - 彻底排除 .env*、99_系统/初始备份/、用户个人笔记、.git/、dist/、node_modules/、.obsidian/workspace*、.obsidian/cache、.workbuddy/memory/、.codebuddy/memory/；
  - 打包前使用 UniqueKeyLoader 严查 YAML 重复键，并全量检验 00_关于我/（关于我/协作偏好/已启用扩展包）与豆包状态接力卡均处于干净未初始化占位态、无隐私/个人化残留；
  - 所有文本文件统一 UTF-8 无 BOM、LF 换行；所有非 ASCII 文件名显式带 UTF-8 标志位（0x800）；零软链接。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import zipfile
from datetime import date
from pathlib import Path

import yaml

VERSION = "v1.1"
TOP_DIR_NAME = "soloOS"
DEFAULT_REPO_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_FILENAME = ".soloos-managed.json"

ALL_MIRRORS = [
    ".claude/skills",
    ".codex/skills",
    ".gemini/skills",
    ".codebuddy/skills",
    ".workbuddy/skills",
    ".trae/skills",
]

STUDENT_MIRRORS = [
    ".codebuddy/skills",
    ".workbuddy/skills",
]

GEMINI_COMMANDS = [
    ".gemini/commands/archive.toml",
    ".gemini/commands/ask.toml",
    ".gemini/commands/brainstorm.toml",
    ".gemini/commands/kickoff.toml",
    ".gemini/commands/quick-capture.toml",
    ".gemini/commands/research.toml",
    ".gemini/commands/self-review.toml",
    ".gemini/commands/start-my-day.toml",
]

COMMON_ROOT_FILES = [
    "00_先点我开始.md",
    "AGENTS.md",
    "CODEBUDDY.md",
    "LICENSE",
]

OPEN_EXTRA_ROOT_FILES = [
    "README.md",
    "BOOTSTRAP.md",
    "CLAUDE.md",
    "GEMINI.md",
    ".gitignore",
    ".gitattributes",
]

OPEN_TOOL_CONFIG_FILES = [
    ".cursor/rules/soloos.mdc",
    ".trae/rules/project_rules.md",
    ".workbuddy/README.md",
    ".obsidian/app.json",
    ".obsidian/templates.json",
]

STUDENT_TOOL_CONFIG_FILES = [
    ".workbuddy/README.md",
    ".obsidian/app.json",
    ".obsidian/templates.json",
]

PROFILE_FILES = [
    "00_关于我/关于我.md",
    "00_关于我/协作偏好.md",
    "00_关于我/已启用扩展包.md",
]

CLEAN_GITKEEP_DIRS = [
    "01_随手记",
    "02_每日记录",
    "03_进行中",
    "05_专题与资料/专题研究",
    "05_专题与资料/收藏资料",
    "06_复盘与分析",
    "99_系统/归档/项目",
    "99_系统/归档/随手记",
]

STARTER_KNOWLEDGE_CARDS = [
    "04_知识卡/如何让AI一次听懂需求.md",
    "04_知识卡/怎么用真实记录做周复盘.md",
]

CORE_TEMPLATES = [
    "99_系统/模板/每日记录模板.md",
    "99_系统/模板/进行中项目模板.md",
    "99_系统/模板/知识卡模板.md",
    "99_系统/模板/随手记模板.md",
    "99_系统/模板/专题研究模板.md",
    "99_系统/模板/周期复盘模板.md",
]

BASE_FILES = [
    "99_系统/数据库/进行中总看板.base",
    "99_系统/数据库/知识卡总览.base",
    "99_系统/数据库/历史归档.base",
]

SAMPLE_REFERENCE_FILES = [
    "99_系统/示例参考/示例-每日记录-项目周报日.md",
    "99_系统/示例参考/示例-进行中项目-准备求职与作品集.md",
]

DOUBAO_SHORTCUT_FILES = [
    "99_系统/对话版快捷包/豆包与网页大模型快捷卡.md",
]

OPEN_SYNC_TOOL_FILES = [
    "99_系统/同步工具/sync-agents.mjs",
    "99_系统/同步工具/build-release-zip.py",
    "99_系统/同步工具/verify-soloos.mjs",
    "99_系统/同步工具/release-clean-baselines.json",
]

STUDENT_SYNC_TOOL_FILES = [
    "99_系统/同步工具/sync-agents.mjs",
]

BASELINE_MANIFEST_REL = "99_系统/同步工具/release-clean-baselines.json"
REQUIRED_BASELINE_FILES = (
    "00_关于我/关于我.md",
    "00_关于我/协作偏好.md",
    "00_关于我/已启用扩展包.md",
    "99_系统/对话版快捷包/豆包与网页大模型快捷卡.md",
)

THIRD_PARTY_LICENSE_FILES = [
    "99_系统/第三方许可/NOTICE.md",
    "99_系统/第三方许可/OrbitOS-LICENSE.txt",
    "99_系统/第三方许可/obsidian-skills-LICENSE.txt",
]

OPEN_PACK_FILES = [
    "99_系统/扩展包/扩展包规范.md",
    "99_系统/扩展包/每日资讯抓取/manifest.json",
    "99_系统/扩展包/每日资讯抓取/README.md",
    "99_系统/扩展包/每日资讯抓取/SKILL.md",
    "99_系统/扩展包/每日资讯抓取/模板/资讯日报模板.md",
    "99_系统/扩展包/课程扩展包模板/manifest.json",
    "99_系统/扩展包/课程扩展包模板/README.md",
    "99_系统/扩展包/课程扩展包模板/skills/lesson-practice/SKILL.md",
    "99_系统/扩展包/课程扩展包模板/模板/课后实操卡模板.md",
    "99_系统/扩展包/课程扩展包模板/脱敏练习样例/样例-会议纪要原文.md",
    "99_系统/扩展包/课程扩展包模板/分课验货单.md",
    "99_系统/扩展包/课程扩展包模板/本课豆包复制卡.md",
]

STUDENT_PACK_FILES = [
    "99_系统/扩展包/扩展包规范.md",
    "99_系统/扩展包/每日资讯抓取/manifest.json",
    "99_系统/扩展包/每日资讯抓取/README.md",
    "99_系统/扩展包/每日资讯抓取/SKILL.md",
    "99_系统/扩展包/每日资讯抓取/模板/资讯日报模板.md",
]

TEXT_EXTENSIONS = {
    ".md",
    ".mdc",
    ".base",
    ".txt",
    ".json",
    ".toml",
    ".mjs",
    ".js",
    ".py",
    ".yml",
    ".yaml",
    ".gitignore",
}

FORBIDDEN_PATH_TOKENS = (
    ".git/",
    "dist/",
    "node_modules/",
    "__pycache__/",
    "99_系统/初始备份",
    ".obsidian/workspace",
    ".obsidian/cache",
    ".workbuddy/memory",
    ".codebuddy/memory",
)

PRIVACY_PATTERNS = [
    ("API 密钥（sk-）", re.compile(r"\bsk-[A-Za-z0-9]{16,}\b")),
    ("GitHub Token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b")),
    ("Slack Token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b")),
    ("AWS Key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("私钥块", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("中国大陆手机号", re.compile(r"(?<![0-9])1[3-9]\d{9}(?![0-9])")),
    (
        "18 位身份证号",
        re.compile(
            r"(?<![0-9])[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?![0-9])"
        ),
    ),
    (
        "疑似个人邮箱",
        re.compile(
            r"\b[A-Za-z0-9._%+-]+@(?!example\.com\b|users\.noreply\.github\.com\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"
        ),
    ),
]

PERSONAL_TRACE_WORDS = [
    "".join(["大", "师", "码"]),
    "".join(["城", "建"]),
    "".join(["小", "陆"]),
    "".join(["宝", "山"]),
]


class UniqueKeyLoader(yaml.SafeLoader):
    """严格拒绝重复 YAML 键的安全加载器。"""


def _construct_mapping_unique(loader: UniqueKeyLoader, node: yaml.MappingNode, deep: bool = False):
    mapping = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if key in mapping:
            raise yaml.constructor.ConstructorError(
                "while constructing a mapping",
                node.start_mark,
                f"发现重复 YAML 键 {key!r}",
                key_node.start_mark,
            )
        mapping[key] = loader.construct_object(value_node, deep=deep)
    return mapping


UniqueKeyLoader.add_constructor(
    yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG,
    _construct_mapping_unique,
)


def parse_frontmatter_unique(text: str, rel_posix: str) -> tuple[dict, str]:
    lines = text.split("\n")
    if not lines or lines[0] != "---":
        raise RuntimeError(f"防隐私安全门中止：{rel_posix} 缺少合法 YAML frontmatter")
    close_idx = -1
    for idx in range(1, len(lines)):
        if lines[idx] == "---":
            close_idx = idx
            break
    if close_idx == -1:
        raise RuntimeError(f"防隐私安全门中止：{rel_posix} frontmatter 未闭合")

    fm_text = "\n".join(lines[1:close_idx])
    try:
        fm = yaml.load(fm_text, Loader=UniqueKeyLoader)
    except yaml.YAMLError as exc:
        raise RuntimeError(f"防隐私安全门中止：{rel_posix} YAML 解析失败（含重复键拦截）：{exc}") from exc

    if not isinstance(fm, dict) or not fm:
        raise RuntimeError(f"防隐私安全门中止：{rel_posix} frontmatter 不是非空键值映射")

    body = "\n".join(lines[close_idx + 1 :])
    return fm, body


def scan_privacy_residual(text: str, rel_posix: str) -> None:
    for label, pattern in PRIVACY_PATTERNS:
        if pattern.search(text):
            raise RuntimeError(f"防隐私安全门中止：{rel_posix} 命中敏感隐私信息（{label}）")
    for word in PERSONAL_TRACE_WORDS:
        if word in text:
            raise RuntimeError(f"防隐私安全门中止：{rel_posix} 命中个人痕迹词（{word}）")


def assert_no_symlink_chain(repo_root: Path, rel_posix: str) -> Path:
    parts = Path(rel_posix).parts
    cursor = repo_root
    for part in parts:
        cursor = cursor / part
        if cursor.is_symlink():
            raise RuntimeError(f"打包中止：发现不允许的软链接 {cursor.relative_to(repo_root)}")
    if not cursor.exists() or not cursor.is_file():
        raise RuntimeError(f"打包中止：缺少白名单必需文件 {rel_posix}")
    return cursor


def assert_safe_arcname(rel_posix: str) -> None:
    parts = Path(rel_posix).parts
    for part in parts:
        if part.startswith(".env") or part in {".DS_Store", "Thumbs.db", ".git", "node_modules"}:
            raise RuntimeError(f"安全门拦截：禁止打包路径 {rel_posix}")
    for token in FORBIDDEN_PATH_TOKENS:
        if token in rel_posix:
            raise RuntimeError(f"安全门拦截：禁止打包路径 {rel_posix}")
    full_arc = f"{TOP_DIR_NAME}/{rel_posix}"
    if len(full_arc) > 180 or len(full_arc.encode("utf-8")) > 240:
        raise RuntimeError(f"路径过长（Windows 兼容风险）：{full_arc}")


def read_normalized_bytes(abs_path: Path, rel_posix: str) -> bytes:
    raw = abs_path.read_bytes()
    name = abs_path.name
    ext = abs_path.suffix.lower()
    if ext in TEXT_EXTENSIONS or name in {"LICENSE", ".gitignore", ".gitattributes", ".gitkeep"}:
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise RuntimeError(f"文件不是合法 UTF-8：{rel_posix}（{exc}）") from exc
        normalized = text.replace("\r\n", "\n").replace("\r", "\n")
        return normalized.encode("utf-8")
    return raw


def verify_clean_release_state(repo_root: Path) -> None:
    # 0. 加载并校验 4 份未初始化基线 SHA-256 清单
    baseline_path = assert_no_symlink_chain(repo_root, BASELINE_MANIFEST_REL)
    try:
        baseline_doc = json.loads(
            read_normalized_bytes(baseline_path, BASELINE_MANIFEST_REL).decode("utf-8")
        )
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"防隐私安全门中止：{BASELINE_MANIFEST_REL} JSON 损坏：{exc}") from exc

    baselines = baseline_doc.get("baselines") if isinstance(baseline_doc, dict) else None
    if not isinstance(baselines, dict) or set(baselines.keys()) != set(REQUIRED_BASELINE_FILES):
        raise RuntimeError(
            f"防隐私安全门中止：{BASELINE_MANIFEST_REL} 必须精确包含 4 份未初始化基线文件指纹"
        )

    raw_bytes_map: dict[str, bytes] = {}
    for rel in REQUIRED_BASELINE_FILES:
        expected_sha = baselines.get(rel)
        if not isinstance(expected_sha, str) or not re.fullmatch(r"[0-9a-f]{64}", expected_sha):
            raise RuntimeError(f"防隐私安全门中止：{BASELINE_MANIFEST_REL} 中 {rel} 的 SHA-256 格式非法")
        norm_bytes = read_normalized_bytes(assert_no_symlink_chain(repo_root, rel), rel)
        raw_bytes_map[rel] = norm_bytes

    # 1. 校验 00_关于我/关于我.md（UniqueKeyLoader 防重复 status + 占位正文校验）
    profile_rel = "00_关于我/关于我.md"
    profile_text = raw_bytes_map[profile_rel].decode("utf-8")
    profile_fm, profile_body = parse_frontmatter_unique(profile_text, profile_rel)
    status = profile_fm.get("status")
    if status != "uninitialized":
        raise RuntimeError(
            f"防隐私安全门中止：检测到 {profile_rel} 为 status: {status!r}（非 uninitialized），"
            "拒绝将已初始化的个人档案打进发布包！"
        )
    if "未初始化" not in profile_body or profile_body.count("（待初始化") < 2:
        raise RuntimeError(
            f"防隐私安全门中止：{profile_rel} 正文缺少未初始化占位标识（（待初始化），疑似已填入个人信息！"
        )
    scan_privacy_residual(profile_text, profile_rel)

    # 2. 校验 00_关于我/协作偏好.md（UniqueKeyLoader + 默认占位校验）
    pref_rel = "00_关于我/协作偏好.md"
    pref_text = raw_bytes_map[pref_rel].decode("utf-8")
    pref_fm, pref_body = parse_frontmatter_unique(pref_text, pref_rel)
    if pref_fm.get("type") != "preference":
        raise RuntimeError(f"防隐私安全门中止：{pref_rel} frontmatter type 必须为 preference")
    if "直接称呼「你」（可改为你喜欢的称呼）" not in pref_body or (
        "（待补充" not in pref_body and "（待初始化" not in pref_body
    ):
        raise RuntimeError(
            f"防隐私安全门中止：{pref_rel} 疑似已被个性化改写，缺少默认占位标识，拒绝打包！"
        )
    scan_privacy_residual(pref_text, pref_rel)

    # 3. 校验 00_关于我/已启用扩展包.md（「当前已启用」表格仍为未启用占位行）
    reg_rel = "00_关于我/已启用扩展包.md"
    reg_text = raw_bytes_map[reg_rel].decode("utf-8")
    reg_fm, reg_body = parse_frontmatter_unique(reg_text, reg_rel)
    if reg_fm.get("type") != "registry":
        raise RuntimeError(f"防隐私安全门中止：{reg_rel} frontmatter type 必须为 registry")
    enabled_match = re.search(r"## 当前已启用\s*\n([\s\S]*?)(?:\n## |\Z)", reg_body)
    if not enabled_match:
        raise RuntimeError(f"防隐私安全门中止：{reg_rel} 缺少「## 当前已启用」表格区块")
    table_rows = [
        line.strip()
        for line in enabled_match.group(1).splitlines()
        if line.strip().startswith("|")
    ]
    data_rows = table_rows[2:] if len(table_rows) >= 2 else []
    expected_placeholder = "| （暂未启用任何扩展包） | — | — | 按需安装，保持主干轻巧 | — |"
    if data_rows != [expected_placeholder]:
        raise RuntimeError(
            f"防隐私安全门中止：{reg_rel}「当前已启用」区块不是干净占位行（实际：{data_rows}），拒绝打包！"
        )
    scan_privacy_residual(reg_text, reg_rel)

    # 4. 校验 99_系统/对话版快捷包/豆包与网页大模型快捷卡.md 顶部状态接力卡仍为未初始化占位态
    doubao_rel = "99_系统/对话版快捷包/豆包与网页大模型快捷卡.md"
    doubao_text = raw_bytes_map[doubao_rel].decode("utf-8")
    card_match = re.search(
        r"## 我的状态接力卡[^\n]*\n+```[^\n]*\n([\s\S]*?)\n```", doubao_text
    )
    if not card_match:
        raise RuntimeError(f"防隐私安全门中止：{doubao_rel} 缺少顶部「我的状态接力卡」区块")
    card_block = card_match.group(1)
    for marker in ("尚未初始化", "（填写最近 1～2 件要紧事）", "（暂无）"):
        if marker not in card_block:
            raise RuntimeError(
                f"防隐私安全门中止：{doubao_rel} 状态接力卡缺少未初始化占位符「{marker}」，"
                "疑似已被写入个人信息，拒绝打包！"
            )
    scan_privacy_residual(doubao_text, doubao_rel)

    # 5. 逐字节 SHA-256 基线硬比对：4 份个人区任何 1 字节微改或末尾备注追加均直接中止
    for rel in REQUIRED_BASELINE_FILES:
        actual_sha = hashlib.sha256(raw_bytes_map[rel]).hexdigest()
        expected_sha = baselines[rel]
        if actual_sha != expected_sha:
            raise RuntimeError(
                f"防隐私安全门中止：{rel} 与干净未初始化基线 SHA-256 不一致"
                f"（期望 {expected_sha[:12]}…，实际 {actual_sha[:12]}…），"
                "疑似写入了个人备注或局部改写，拒绝打包！"
            )


def load_managed_manifest(repo_root: Path) -> dict:
    manifest_rel = f".agents/skills/{MANIFEST_FILENAME}"
    manifest_path = assert_no_symlink_chain(repo_root, manifest_rel)
    data = json.loads(read_normalized_bytes(manifest_path, manifest_rel).decode("utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("managedSkills"), dict):
        raise RuntimeError("打包中止：.agents/skills/.soloos-managed.json 缺少合法 managedSkills")
    if not data["managedSkills"]:
        raise RuntimeError("打包中止：.soloos-managed.json 中托管技能为空")
    return data


def add_repo_file(entries: dict[str, bytes], repo_root: Path, rel_posix: str) -> None:
    assert_safe_arcname(rel_posix)
    abs_path = assert_no_symlink_chain(repo_root, rel_posix)
    entries[rel_posix] = read_normalized_bytes(abs_path, rel_posix)


def collect_pack_files(repo_root: Path, pack_dir: Path, sub_rel: Path) -> list[Path]:
    target = pack_dir / sub_rel
    if target.is_symlink():
        raise RuntimeError(f"扩展包存在软链接：{target.relative_to(repo_root)}")
    if not target.exists():
        raise RuntimeError(f"扩展包缺少声明路径：{target.relative_to(repo_root)}")
    if target.is_file():
        return [target]
    collected: list[Path] = []
    for root, dirs, files in os.walk(target, followlinks=False):
        root_p = Path(root)
        kept_dirs = []
        for d in sorted(dirs):
            full_d = root_p / d
            if full_d.is_symlink():
                raise RuntimeError(f"扩展包存在目录软链接：{full_d.relative_to(repo_root)}")
            if d in {"__pycache__", "node_modules"} or d.startswith("."):
                continue
            kept_dirs.append(d)
        dirs[:] = kept_dirs
        for f in sorted(files):
            full_f = root_p / f
            if full_f.is_symlink():
                raise RuntimeError(f"扩展包存在文件软链接：{full_f.relative_to(repo_root)}")
            if f in {".DS_Store", "Thumbs.db"} or f.startswith(".env"):
                continue
            collected.append(full_f)
    return collected


def apply_course_pack(
    entries: dict[str, bytes],
    repo_root: Path,
    pack_name: str,
    mirrors: list[str],
    managed_manifest: dict,
) -> None:
    pack_dir = repo_root / "99_系统" / "扩展包" / pack_name
    manifest_path = pack_dir / "manifest.json"
    if not manifest_path.is_file() or manifest_path.is_symlink():
        raise RuntimeError(f"未找到扩展包清单：99_系统/扩展包/{pack_name}/manifest.json")

    pack_meta = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
    pack_skills = pack_meta.get("skills", [])
    if not isinstance(pack_skills, list) or not pack_skills:
        raise RuntimeError(f"扩展包 {pack_name} 的 manifest.json 缺少有效 skills 列表")

    updated_managed = json.loads(json.dumps(managed_manifest))
    skill_names_added: list[str] = []

    for skill_item in pack_skills:
        skill_name = skill_item["name"]
        source_sub = skill_item.get("source", ".")
        entry_file = skill_item.get("entry", "SKILL.md")

        if skill_name in updated_managed["managedSkills"]:
            raise RuntimeError(f"扩展包技能名与内置核心技能冲突：{skill_name}")

        skill_files_map: dict[str, str] = {}
        if source_sub == ".":
            src_abs = pack_dir / entry_file
            if src_abs.is_symlink() or not src_abs.is_file():
                raise RuntimeError(f"扩展包缺少技能入口：{src_abs.relative_to(repo_root)}")
            content = read_normalized_bytes(src_abs, src_abs.relative_to(repo_root).as_posix())
            rel_in_skill = entry_file
            skill_files_map[rel_in_skill] = hashlib.sha256(content).hexdigest()
            for base_dir in [".agents/skills", *mirrors]:
                dst_rel = f"{base_dir}/{skill_name}/{rel_in_skill}"
                assert_safe_arcname(dst_rel)
                entries[dst_rel] = content
        else:
            src_root = pack_dir / source_sub
            for abs_f in collect_pack_files(repo_root, pack_dir, Path(source_sub)):
                rel_in_skill = abs_f.relative_to(src_root).as_posix()
                content = read_normalized_bytes(abs_f, abs_f.relative_to(repo_root).as_posix())
                skill_files_map[rel_in_skill] = hashlib.sha256(content).hexdigest()
                for base_dir in [".agents/skills", *mirrors]:
                    dst_rel = f"{base_dir}/{skill_name}/{rel_in_skill}"
                    assert_safe_arcname(dst_rel)
                    entries[dst_rel] = content

        updated_managed["managedSkills"][skill_name] = {"files": dict(sorted(skill_files_map.items()))}
        skill_names_added.append(skill_name)

    updated_managed["mirrors"] = list(mirrors)
    updated_managed["managedSkills"] = dict(sorted(updated_managed["managedSkills"].items()))
    entries[f".agents/skills/{MANIFEST_FILENAME}"] = (
        json.dumps(updated_managed, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8")

    for tmpl_rel in pack_meta.get("templates") or []:
        abs_t = pack_dir / tmpl_rel
        if abs_t.is_symlink() or not abs_t.is_file():
            raise RuntimeError(f"扩展包缺少模板：{abs_t.relative_to(repo_root)}")
        dst_rel = f"99_系统/模板/{abs_t.name}"
        assert_safe_arcname(dst_rel)
        entries[dst_rel] = read_normalized_bytes(abs_t, abs_t.relative_to(repo_root).as_posix())

    course_dir = f"99_系统/课程预装/{pack_name}"
    for sample_rel in pack_meta.get("samples") or []:
        abs_s = pack_dir / sample_rel
        if abs_s.is_symlink() or not abs_s.is_file():
            raise RuntimeError(f"扩展包缺少样例：{abs_s.relative_to(repo_root)}")
        dst_rel = f"{course_dir}/脱敏练习样例/{abs_s.name}"
        assert_safe_arcname(dst_rel)
        entries[dst_rel] = read_normalized_bytes(abs_s, abs_s.relative_to(repo_root).as_posix())

    for extra_key in ("checklist", "doubaoCard"):
        extra_rel = pack_meta.get(extra_key)
        if not extra_rel:
            continue
        abs_e = pack_dir / extra_rel
        if abs_e.is_symlink() or not abs_e.is_file():
            raise RuntimeError(f"扩展包缺少文件：{abs_e.relative_to(repo_root)}")
        dst_rel = f"{course_dir}/{abs_e.name}"
        assert_safe_arcname(dst_rel)
        entries[dst_rel] = read_normalized_bytes(abs_e, abs_e.relative_to(repo_root).as_posix())

    reg_rel = "00_关于我/已启用扩展包.md"
    reg_text = entries[reg_rel].decode("utf-8")
    today_str = date.today().isoformat()
    placeholder_row = "| （暂未启用任何扩展包） | — | — | 按需安装，保持主干轻巧 | — |"
    installed_row = (
        f"| {pack_meta.get('name', pack_name)} | `{', '.join(skill_names_added)}` | "
        f"{today_str} | {pack_meta.get('description', '预装课程扩展包')} | 已预装 |"
    )
    if placeholder_row in reg_text:
        reg_text = reg_text.replace(placeholder_row, installed_row, 1)
    else:
        reg_text = reg_text.rstrip() + f"\n{installed_row}\n"
    entries[reg_rel] = reg_text.encode("utf-8")


def collect_entries_for_mode(
    repo_root: Path, mode: str, pack_name: str | None
) -> dict[str, bytes]:
    managed_manifest = load_managed_manifest(repo_root)
    managed_skills: dict = managed_manifest["managedSkills"]

    if mode == "open":
        mirrors = list(ALL_MIRRORS)
        root_files = [*COMMON_ROOT_FILES, *OPEN_EXTRA_ROOT_FILES]
        tool_configs = [*OPEN_TOOL_CONFIG_FILES, *GEMINI_COMMANDS]
        pack_files = list(OPEN_PACK_FILES)
        sync_tool_files = list(OPEN_SYNC_TOOL_FILES)
    elif mode == "student":
        mirrors = list(STUDENT_MIRRORS)
        root_files = list(COMMON_ROOT_FILES)
        tool_configs = list(STUDENT_TOOL_CONFIG_FILES)
        pack_files = list(STUDENT_PACK_FILES)
        sync_tool_files = list(STUDENT_SYNC_TOOL_FILES)
    else:
        raise ValueError(f"不支持的打包模式：{mode}")

    entries: dict[str, bytes] = {}

    # 1. 根目录、工具入口与配置
    for rel in [*root_files, *tool_configs]:
        add_repo_file(entries, repo_root, rel)

    # 2. 托管技能（.agents/skills + 当前模式对应镜像，绝不带入用户自装私技能）
    for skill_name in sorted(managed_skills.keys()):
        files_map = managed_skills[skill_name].get("files", {})
        for rel_in_skill in sorted(files_map.keys()):
            src_rel = f".agents/skills/{skill_name}/{rel_in_skill}"
            add_repo_file(entries, repo_root, src_rel)
            src_bytes = entries[src_rel]
            for mirror_rel in mirrors:
                mirror_file_rel = f"{mirror_rel}/{skill_name}/{rel_in_skill}"
                assert_safe_arcname(mirror_file_rel)
                mirror_abs = assert_no_symlink_chain(repo_root, mirror_file_rel)
                mirror_bytes = read_normalized_bytes(mirror_abs, mirror_file_rel)
                if mirror_bytes != src_bytes:
                    raise RuntimeError(
                        f"镜像未同步：{mirror_file_rel} 与 {src_rel} 内容不一致，请先运行 sync-agents.mjs"
                    )
                entries[mirror_file_rel] = mirror_bytes

    # 写入适配当前模式的 .soloos-managed.json（学员包 mirrors 明确限定为 .codebuddy/skills 与 .workbuddy/skills）
    mode_manifest = json.loads(json.dumps(managed_manifest))
    mode_manifest["mirrors"] = mirrors
    entries[f".agents/skills/{MANIFEST_FILENAME}"] = (
        json.dumps(mode_manifest, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8")

    # 3. 干净开箱目录（00_关于我 + 空目录 .gitkeep + 2 张内置实用知识卡）
    for rel in PROFILE_FILES:
        add_repo_file(entries, repo_root, rel)

    # 学员包内 00_关于我/已启用扩展包.md 移除未随包分发的「课程扩展包模板」行并调整区块标题
    if mode == "student":
        reg_rel = "00_关于我/已启用扩展包.md"
        reg_lines = entries[reg_rel].decode("utf-8").splitlines()
        filtered_lines = []
        for line in reg_lines:
            if "课程扩展包模板" in line:
                continue
            if line == "## 仓库内置扩展包与脚手架（位于 `99_系统/扩展包/`）":
                filtered_lines.append("## 内置可选扩展包（位于 `99_系统/扩展包/`）")
            else:
                filtered_lines.append(line)
        student_reg = "\n".join(filtered_lines) + "\n"
        if "课程扩展包模板" in student_reg or "99_系统/扩展包/每日资讯抓取/" not in student_reg:
            raise RuntimeError("学员包 00_关于我/已启用扩展包.md 裁剪校验失败")
        entries[reg_rel] = student_reg.encode("utf-8")

    for empty_dir in CLEAN_GITKEEP_DIRS:
        gitkeep_rel = f"{empty_dir}/.gitkeep"
        assert_safe_arcname(gitkeep_rel)
        entries[gitkeep_rel] = b""
    for rel in STARTER_KNOWLEDGE_CARDS:
        add_repo_file(entries, repo_root, rel)

    # 4. 系统底座（模板、看板、示例参考、豆包快捷卡、扩展包、对应模式同步工具、第三方许可）
    for rel in [
        *CORE_TEMPLATES,
        *BASE_FILES,
        *SAMPLE_REFERENCE_FILES,
        *DOUBAO_SHORTCUT_FILES,
        *pack_files,
        *sync_tool_files,
        *THIRD_PARTY_LICENSE_FILES,
    ]:
        add_repo_file(entries, repo_root, rel)

    # 5. 可选：预装指定课程/场景扩展包
    if pack_name:
        apply_course_pack(entries, repo_root, pack_name, mirrors, mode_manifest)

    return entries


def write_zip_atomic(output_zip: Path, entries: dict[str, bytes]) -> tuple[int, int]:
    output_zip.parent.mkdir(parents=True, exist_ok=True)
    tmp_zip = output_zip.with_suffix(".zip.tmp")
    if tmp_zip.exists():
        tmp_zip.unlink()

    try:
        with zipfile.ZipFile(
            tmp_zip, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=9
        ) as zf:
            for rel_posix in sorted(entries.keys()):
                assert_safe_arcname(rel_posix)
                arcname = f"{TOP_DIR_NAME}/{rel_posix}"
                zinfo = zipfile.ZipInfo(filename=arcname, date_time=(2026, 12, 10, 0, 0, 0))
                zinfo.compress_type = zipfile.ZIP_DEFLATED
                zinfo.external_attr = (0o100644 & 0xFFFF) << 16
                if not arcname.isascii():
                    zinfo.flag_bits |= 0x800
                zf.writestr(
                    zinfo,
                    entries[rel_posix],
                    compress_type=zipfile.ZIP_DEFLATED,
                    compresslevel=9,
                )
        os.replace(tmp_zip, output_zip)
    except Exception:
        if tmp_zip.exists():
            tmp_zip.unlink()
        raise

    return len(entries), output_zip.stat().st_size


def resolve_output_path(dist_dir: Path, mode: str, pack_name: str | None) -> Path:
    if mode == "open":
        stem = f"soloOS-{VERSION}" if not pack_name else f"soloOS-{VERSION}-{pack_name}"
    else:
        stem = (
            f"soloOS-{VERSION}-student"
            if not pack_name
            else f"soloOS-{VERSION}-student-{pack_name}"
        )
    return dist_dir / f"{stem}.zip"


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="soloOS V1.1 严格发布白名单打包工具"
    )
    parser.add_argument(
        "--mode",
        choices=["both", "open", "student"],
        default="both",
        help="打包模式：both（默认同时产出完整版与学员版）、open（开源完整版）、student（干净学员版）",
    )
    parser.add_argument(
        "--pack",
        default=None,
        help="可选：预装 99_系统/扩展包/<扩展包名> 产出「底座＋课程预装成品包」",
    )
    parser.add_argument(
        "--root",
        default=str(DEFAULT_REPO_ROOT),
        help="可选：指定 soloOS 仓库根目录（默认自动定位）",
    )
    parser.add_argument(
        "--output-dir",
        default=None,
        help="可选：指定 ZIP 输出目录（默认为 <root>/dist）",
    )
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args(sys.argv[1:])
    repo_root = Path(args.root).resolve()
    dist_dir = Path(args.output_dir).resolve() if args.output_dir else (repo_root / "dist")

    # 强制前置：UniqueKeyLoader 重复键防绕过 ＋ 全量未初始化与防隐私残留安全门
    verify_clean_release_state(repo_root)

    modes = ["open", "student"] if args.mode == "both" else [args.mode]
    for mode in modes:
        entries = collect_entries_for_mode(repo_root, mode, args.pack)
        out_zip = resolve_output_path(dist_dir, mode, args.pack)
        count, size_bytes = write_zip_atomic(out_zip, entries)
        label = "开源母仓完整版" if mode == "open" else "干净学员版"
        pack_suffix = f"（预装扩展包：{args.pack}）" if args.pack else ""
        print(f"构建成功 [{label}{pack_suffix}]：{out_zip}")
        print(
            f"  包含文件：{count} 个 | 大小：{size_bytes:,} 字节（{size_bytes / 1024.0:.1f} KB） | 顶层目录：{TOP_DIR_NAME}/ | 0 软链接"
        )


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"构建失败：{exc}", file=sys.stderr)
        sys.exit(1)
