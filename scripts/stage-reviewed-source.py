#!/usr/bin/env python3
"""Safely stage reviewed V14/V15 source from an extracted archive.

This script NEVER commits, pushes, deploys or imports runtime/model data.
Run from the repository root on feat/import-v14-v15-app.
"""
from __future__ import annotations
import argparse
import pathlib
import re
import shutil
import subprocess
import sys

ALLOW_DIRS = {"src", "public", "tests", "test", "scripts", "docs", "benchmarks", "bench", "config", "app"}
ALLOW_ROOT = {"package.json", "package-lock.json", "README.md", "AGENTS.md", "CLAUDE.md"}
PROTECTED = {"src/v15-policy.js", "src/v15-usage-meter.js", "tests/v15-policy.test.js",
             "tests/v15-usage-meter.test.js"}
DENY_PARTS = {"node_modules", ".git", "data", "models", "model", "private", "secrets",
              "dist", "build", "coverage", "__pycache__", ".env", ".next"}
DENY_EXT = {".sqlite", ".sqlite3", ".db", ".bin", ".gguf", ".onnx", ".pt", ".pth",
            ".safetensors", ".dll", ".exe", ".pfx", ".pem", ".key", ".zip", ".tar", ".gz"}
SECRET = re.compile(r"(?i)(?:sk-[a-z0-9_-]{20,}|gh[pousr]_[a-z0-9]{20,}|"
                    r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)")
MAX_FILE = 2 * 1024 * 1024

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=pathlib.Path, help="Extracted source directory")
    parser.add_argument("--apply", action="store_true", help="Copy reviewed files; default is dry run")
    args = parser.parse_args()
    root = pathlib.Path.cwd().resolve()
    src = args.source.resolve()
    if not (root / ".git").exists() or not src.is_dir() or src == root:
        parser.error("Run from a Git checkout and provide a different extracted source directory")
    branch = subprocess.run(["git", "branch", "--show-current"], capture_output=True, text=True, check=True).stdout.strip()
    if branch != "feat/import-v14-v15-app":
        parser.error("Wrong branch: checkout feat/import-v14-v15-app first")
    if subprocess.run(["git", "status", "--porcelain"], capture_output=True, text=True, check=True).stdout.strip():
        parser.error("Working tree must be clean before importing")
    planned = []
    for file in src.rglob("*"):
        if file.is_symlink():
            raise ValueError(f"Symlink prohibited: {file}")
        if not file.is_file():
            continue
        rel = file.relative_to(src)
        parts = rel.parts
        if any(p.lower() in DENY_PARTS or p.lower().startswith(".env") for p in parts):
            continue
        posix = rel.as_posix()
        if posix in PROTECTED or posix.startswith(".github/"):
            continue
        if not ((len(parts) == 1 and posix in ALLOW_ROOT) or
                (len(parts) > 1 and parts[0] in ALLOW_DIRS)):
            continue
        if file.suffix.lower() in DENY_EXT or file.stat().st_size > MAX_FILE:
            continue
        try:
            data = file.read_bytes()
            text = data.decode("utf-8")
        except (UnicodeError, OSError):
            continue
        if b"\x00" in data or SECRET.search(text):
            raise ValueError(f"Potential secret or binary in {posix}; manual review required")
        planned.append((file, root / rel))
    if not planned:
        parser.error("No importable source files found. Check the extracted directory level.")
    print(f"Reviewed source files: {len(planned)}; apply={args.apply}")
    for source, target in planned:
        print(f"  {source.relative_to(src)}")
        if args.apply:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
    print("Next: review git diff; run npm ci --ignore-scripts && npm test; stage explicitly.")
    print("Do not stage data/, model weights, credentials or SQLite databases.")
    return 0

if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        print(f"Import aborted: {exc}", file=sys.stderr)
        sys.exit(1)
