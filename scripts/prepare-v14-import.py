#!/usr/bin/env python3
"""Prepare a reviewed source-only V14/V15 import. Never push automatically."""
import argparse, pathlib, re, shutil, subprocess, tempfile, zipfile
EXCLUDED={".git","node_modules",".env",".venv","venv","__pycache__","evidence","models","model","runtime","data","db","dist"}
SUFFIXES={".gguf",".bin",".dll",".exe",".db",".sqlite",".sqlite3",".pem",".key",".p12",".pfx",".png",".jpg",".jpeg",".webp",".zip",".7z",".tar",".gz"}
SAFE_PREFIXES=("src/","public/","test/","tests/","scripts/","docs/","benchmarks/","bench/","config/",".github/")
SAFE_ROOT={"AGENTS.md","CLAUDE.md","README.md","RELEASE_NOTES.md","INTEGRATION_STATUS.md","package.json","package-lock.json",".gitignore",".gitattributes"}
SECRET=re.compile(r"(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9_-]{32,})")
def allowed(name):
 p=pathlib.PurePosixPath(name)
 return (not p.is_absolute() and ".." not in p.parts and not any(x in EXCLUDED or x.startswith(".env") for x in p.parts)
         and (name.startswith(SAFE_PREFIXES) or name in SAFE_ROOT) and p.suffix.lower() not in SUFFIXES)
def main():
 ap=argparse.ArgumentParser()
 ap.add_argument("archive",type=pathlib.Path)
 ap.add_argument("destination",type=pathlib.Path)
 args=ap.parse_args()
 if not args.archive.is_file():ap.error("archive missing")
 args.destination.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(args.archive) as z:
  infos=[i for i in z.infolist() if not i.is_dir() and allowed(i.filename)]
  if not any(i.filename=="package.json" for i in infos):raise SystemExit("No package.json; wrong archive")
  for i in infos:
   if i.file_size>1_000_000:raise SystemExit(f"Oversize source file: {i.filename}")
   data=z.read(i)
   if SECRET.search(data.decode("utf-8",errors="ignore")):raise SystemExit(f"Possible secret in {i.filename}; review manually")
   out=args.destination.joinpath(*pathlib.PurePosixPath(i.filename).parts)
   out.parent.mkdir(parents=True,exist_ok=True)
   out.write_bytes(data)
 print(f"Staged {len(infos)} source files in {args.destination}; NO git push was performed.")
 print("Review with git status/diff and secret scanner, run tests, then commit to a dedicated import branch.")
if __name__=="__main__":main()
