#!/usr/bin/env python3
"""
build-release-zip.py — soloOS V1.1 严格发布白名单打包脚本（零软链接、防隐私误打包）

默认单次运行同时生成两份发布成品包：
  1. dist/soloOS-v1.1.zip          （开源母仓完整版：含 6 大工具镜像、.gemini/commands、.obsidian、同步工具等）
  2. dist/soloOS-v1.1-student.zip  （干净学员版：保留 00_先点我开始.md、AGENTS.md、CODEBUDDY.md、
                                    .agents/.workbuddy/.codebuddy 技能、豆包快捷卡、第三方许可与干净开箱目录，
                                    隐藏 .claude/.codex/.gemini/.trae/.cursor/CLAUDE.md/GEMINI.md 等开发工具噪音）

支持按课程预装扩展包：
  python3 99_系统/同步工具/build-release-zip.py --mode student --pack 课程扩展包模板

安全红线：
  - 仅使用显式发布白名单，绝不做黑名单全仓扫描；
  - 彻底排除 .env*、99_系统/初始备份/、用户个人笔记、.git/、dist/、node_modules/、.obsidian/workspace*、.obsidian/cache；
  - 打包前强制校验 00_关于我/关于我.md 的 frontmatter 为 status: uninitialized，已初始化（status: active）立即报错中止；
  - 所有文本文件统一 UTF-8 无 BOM、LF 换行；所有非 ASCII 文件名显式带 UTF-8 标志位（0x800）；零软链接。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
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

SYNC_TOOL_FILES = [
    "99_系统/同步工具/sync-agents.mjs",
    "99_系统/同步工具/build-release-zip.py",
    "99_系统/同步工具/verify-soloos.mjs",
]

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
)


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
    if ext in TEXT_EXTENSIONS or name in {"LICENSE", ".gitignore", ".gitkeep"}:
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise RuntimeError(f"文件不是合法 UTF-8：{rel_posix}（{exc}）") from exc
        normalized = text.replace("\r\n", "\n").replace("\r", "\n")
        return normalized.encode("utf-8")
    return raw


def verify_profile_uninitialized(repo_root: Path) -> None:
    profile_rel = "00_关于我/关于我.md"
    profile_path = assert_no_symlink_chain(repo_root, profile_rel)
    text = read_normalized_bytes(profile_path, profile_rel).decode("utf-8")
    lines = text.split("\n")
    if not lines or lines[0] != "---":
        raise RuntimeError("防隐私安全门中止：00_关于我/关于我.md 缺少合法 YAML frontmatter")
    close_idx = -1
    for idx in range(1, len(lines)):
        if lines[idx] == "---":
            close_idx = idx
            break
    if close_idx == -1:
        raise RuntimeError("防隐私安全门中止：00_关于我/关于我.md frontmatter 未闭合")

    fm_text = "\n".join(lines[1:close_idx])
    try:
        fm = yaml.safe_load(fm_text)
    except yaml.YAMLError as exc:
        raise RuntimeError(f"防隐私安全门中止：00_关于我/关于我.md YAML 解析失败：{exc}") from exc

    if not isinstance(fm, dict):
        raise RuntimeError("防隐私安全门中止：00_关于我/关于我.md frontmatter 不是键值对象")

    status = fm.get("status")
    if status != "uninitialized":
        raise RuntimeError(
            f"防隐私安全门中止：检测到 00_关于我/关于我.md 为 status: {status!r}（非 uninitialized），"
            "拒绝将已初始化的个人档案打进发布包！请先还原为干净占位档案后再打包。"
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

    # 更新包内托管清单（按当前模式镜像列表与排序键输出）
    updated_managed["mirrors"] = list(mirrors)
    updated_managed["managedSkills"] = dict(sorted(updated_managed["managedSkills"].items()))
    entries[f".agents/skills/{MANIFEST_FILENAME}"] = (
        json.dumps(updated_managed, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8")

    # 预置配套模板到 99_系统/模板/
    for tmpl_rel in pack_meta.get("templates") or []:
        abs_t = pack_dir / tmpl_rel
        if abs_t.is_symlink() or not abs_t.is_file():
            raise RuntimeError(f"扩展包缺少模板：{abs_t.relative_to(repo_root)}")
        dst_rel = f"99_系统/模板/{abs_t.name}"
        assert_safe_arcname(dst_rel)
        entries[dst_rel] = read_normalized_bytes(abs_t, abs_t.relative_to(repo_root).as_posix())

    # 预置脱敏练习样例、分课验货单、本课豆包复制卡到 99_系统/课程预装/<pack_name>/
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

    # 同步更新包内 00_关于我/已启用扩展包.md，标明已预装该课程包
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
        include_sync_tools = True
    elif mode == "student":
        mirrors = list(STUDENT_MIRRORS)
        root_files = list(COMMON_ROOT_FILES)
        tool_configs = list(STUDENT_TOOL_CONFIG_FILES)
        pack_files = list(STUDENT_PACK_FILES)
        include_sync_tools = False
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
                # 确认本地镜像文件也存在且非软链接且与源一致
                mirror_abs = assert_no_symlink_chain(repo_root, mirror_file_rel)
                mirror_bytes = read_normalized_bytes(mirror_abs, mirror_file_rel)
                if mirror_bytes != src_bytes:
                    raise RuntimeError(
                        f"镜像未同步：{mirror_file_rel} 与 {src_rel} 内容不一致，请先运行 sync-agents.mjs"
                    )
                entries[mirror_file_rel] = mirror_bytes

    # 写入适配当前模式的 .soloos-managed.json
    mode_manifest = json.loads(json.dumps(managed_manifest))
    mode_manifest["mirrors"] = mirrors
    entries[f".agents/skills/{MANIFEST_FILENAME}"] = (
        json.dumps(mode_manifest, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8")

    # 3. 干净开箱目录（00_关于我 + 空目录 .gitkeep + 2 张内置实用知识卡）
    for rel in PROFILE_FILES:
        add_repo_file(entries, repo_root, rel)
    for empty_dir in CLEAN_GITKEEP_DIRS:
        gitkeep_rel = f"{empty_dir}/.gitkeep"
        assert_safe_arcname(gitkeep_rel)
        entries[gitkeep_rel] = b""
    for rel in STARTER_KNOWLEDGE_CARDS:
        add_repo_file(entries, repo_root, rel)

    # 4. 系统底座（模板、看板、示例参考、豆包快捷卡、扩展包、同步工具、第三方许可）
    for rel in [
        *CORE_TEMPLATES,
        *BASE_FILES,
        *SAMPLE_REFERENCE_FILES,
        *DOUBAO_SHORTCUT_FILES,
        *pack_files,
        *THIRD_PARTY_LICENSE_FILES,
    ]:
        add_repo_file(entries, repo_root, rel)

    if include_sync_tools:
        for rel in SYNC_TOOL_FILES:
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

    # 强制前置：防隐私误打包安全门
    verify_profile_uninitialized(repo_root)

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
