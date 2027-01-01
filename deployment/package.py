#!/usr/bin/env python3
"""Build a self-contained Linux x64 Zoho AppSail deployment ZIP."""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APPS = {
    "sastranidhi-oauth": (
        "sastranidhi", ["src", "scripts", "keys"], "node src/server.js",
        ["src/server.js", "keys/private.pem", "keys/public.pem"], False,
    ),
    "vedic-ebook-library-backend": (
        "svadhyaya", ["src", "utils"], "node src/server.js",
        ["src/server.js", "utils/optimizedContentCache.js"], False,
    ),
    "hindu-qna-server": (
        "pariprashna",
        ["config", "middleware", "models", "routes", "scraper", "services", "utils", "index.js", ".puppeteerrc.cjs", "Procfile"],
        "node index.js", ["index.js", "routes/donations.js"], False,
    ),
    "server": (
        "vislesaka", [], "node dist/server.js",
        ["dist/server.js", "node_modules/bcrypt/prebuilds/linux-x64/bcrypt.glibc.node"], True,
    ),
}


def walk_error(error):
    raise error


def files_below(base):
    for folder, dirs, files in os.walk(base, followlinks=False, onerror=walk_error):
        folder = Path(folder)
        dirs[:] = [d for d in dirs if d != ".bin" and d != ".git" and not d.lower().startswith(".env")]
        for name in dirs + files:
            path = folder / name
            if path.is_symlink():
                raise ValueError(f"Unexpected symlink: {path}")
        for name in files:
            if not name.lower().startswith(".env"):
                yield folder / name


def copy_source(source, destination):
    if source.is_symlink() or not source.exists():
        raise ValueError(f"Missing or symlinked source: {source}")
    files = [source] if source.is_file() else files_below(source)
    for file in files:
        target = destination if source.is_file() else destination / file.relative_to(source)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(file, target)


def check_native_modules(stage):
    prebuilds = "node_modules/bcrypt/prebuilds/"
    for file in files_below(stage / "node_modules"):
        if file.suffix != ".node":
            continue
        name = file.relative_to(stage).as_posix()
        if name.startswith(prebuilds) and not name.startswith(prebuilds + "linux-x64/"):
            continue
        with file.open("rb") as binary:
            header = binary.read(20)
        if len(header) < 20 or header[:5] != b"\x7fELF\x02" or header[5] != 1 or int.from_bytes(header[18:20], "little") != 62:
            raise ValueError(f"Not a Linux x64 ELF binary: {name}")


def build(output):
    with (ROOT / "package.json").open(encoding="utf-8") as file:
        name = json.load(file)["name"]
    if name not in APPS:
        raise ValueError(f"Unsupported backend package: {name}")
    app, parts, start, required, compile_typescript = APPS[name]
    npm = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm:
        raise ValueError("npm not found. Install Node.js and npm first.")
    if output is None:
        output = ROOT / "deployment" / f"{app}-backend-{datetime.now():%Y%m%d-%H%M%S}.zip"
    output = output.resolve()
    if output.suffix.lower() != ".zip":
        raise ValueError(f"Output must be a .zip file: {output}")
    if output.exists():
        raise FileExistsError(f"Output already exists: {output}")
    if not output.parent.is_dir():
        raise ValueError(f"Output directory does not exist: {output.parent}")

    with tempfile.TemporaryDirectory(prefix=f"{app}-appsail-") as temp:
        stage = Path(temp) / "stage"
        stage.mkdir()
        for part in ["package.json", "package-lock.json", *parts]:
            copy_source(ROOT / part, stage / part)
        if compile_typescript:
            subprocess.run([npm, "run", "build", "--", "--outDir", str(stage / "dist")], cwd=ROOT, check=True)
        env = os.environ.copy()
        env["PUPPETEER_SKIP_DOWNLOAD"] = "true"
        env["PUPPETEER_SKIP_CHROMIUM_DOWNLOAD"] = "true"
        subprocess.run(
            [npm, "ci", "--omit=dev", "--include=optional", "--ignore-scripts",
             "--os=linux", "--cpu=x64", "--no-audit", "--no-fund"],
            cwd=stage, env=env, check=True,
        )
        if not (stage / "node_modules").is_dir():
            raise ValueError("npm did not create node_modules")
        for path in required:
            if not (stage / path).is_file():
                raise ValueError(f"Missing deployment file: {path}")
        check_native_modules(stage)
        staged_zip = Path(temp) / "deployment.zip"
        with zipfile.ZipFile(staged_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True) as archive:
            for file in files_below(stage):
                archive.write(file, file.relative_to(stage).as_posix())
        with zipfile.ZipFile(staged_zip) as archive:
            bad = archive.testzip()
            if bad:
                raise ValueError(f"ZIP integrity check failed: {bad}")
            names = set(archive.namelist())
            if not set(required).issubset(names) or "package.json" not in names:
                raise ValueError("ZIP is missing required files")
            if any(part.lower().startswith(".env") for name in names for part in name.split("/")):
                raise ValueError("ZIP contains an environment file")
        target = output.open("xb")
        complete = False
        try:
            with target, staged_zip.open("rb") as source:
                shutil.copyfileobj(source, target)
            complete = True
        finally:
            if not complete:
                output.unlink()
    print(f"\nCreated: {output}\nStartup command: {start}")
    print("Configure all environment variables in the Catalyst console.")
    if app == "sastranidhi":
        print("PRIVATE: this ZIP contains the existing signing keys. Do not share or commit it.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="ZIP path; must not already exist")
    args = parser.parse_args()
    try:
        build(args.output)
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError, zipfile.BadZipFile) as error:
        print(f"Deployment packaging failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
