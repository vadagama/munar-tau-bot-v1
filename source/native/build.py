"""Локальная сборка приложения macOS из его веб-интерфейса."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import plistlib
import subprocess
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT.parent
NAMES = {"resident": "Мунар Тау — Житель", "staff": "Мунар Тау — Сотрудник"}


def run(*args, cwd=ROOT, env=None):
    subprocess.run(args, cwd=cwd, env=env, check=True)


def frontend(product, scheme):
    env = os.environ.copy()
    public_env = SOURCE / "admin/.env.local"
    if public_env.exists():
        values = subprocess.check_output([
            "node", "--env-file", public_env, "-p",
            "JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([k]) => "
            "['VITE_SUPABASE_URL','VITE_SUPABASE_PUBLISHABLE_KEY','VITE_SUPABASE_FUNCTION_REGION'].includes(k))))",
        ], text=True)
        env.update(json.loads(values))
    origin = env.get("VITE_SUPABASE_URL", "").rstrip("/")
    url = urlsplit(origin)
    if url.scheme != "https" or not url.hostname or url.username or url.password or url.path or url.query or url.fragment or not env.get("VITE_SUPABASE_PUBLISHABLE_KEY"):
        raise ValueError("Укажите облачный HTTPS origin и публичный ключ в source/admin/.env.local")
    env.update(VITE_NATIVE_SCHEME=scheme, VITE_SUPABASE_URL=origin)
    workspace = "admin" if product == "staff" else "resident"
    run("npm", "run", "build", "-w", workspace, "--", "--outDir",
        ROOT / product / "dist", "--emptyOutDir", cwd=SOURCE, env=env)
    # The WebView carries a native bridge. Only bundled pages may host frames/scripts.
    index = ROOT / product / "dist/index.html"
    policy = "frame-src 'none'; object-src 'none'; base-uri 'self'; script-src 'self'"
    index.write_text(index.read_text().replace("<head>", '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">'))
    return origin


def macos(product, scheme, flags):
    name = NAMES[product]
    contents = ROOT / "bin" / (name + ".app") / "Contents"
    binary = contents / "MacOS" / product
    binary.parent.mkdir(parents=True, exist_ok=True)
    run("go", "build", "-trimpath", "-tags", "production", "-ldflags", flags,
        "-o", binary, "./" + product)
    resources = contents / "Resources"
    resources.mkdir(exist_ok=True)
    run("sips", "-s", "format", "icns", ROOT / "icons" / (product + ".png"),
        "--out", resources / "Munar.icns")
    with (contents / "Info.plist").open("wb") as stream:
        plistlib.dump(dict(CFBundleExecutable=product, CFBundleName=name,
                           CFBundleIdentifier=scheme, CFBundlePackageType="APPL", CFBundleIconFile="Munar.icns",
                           CFBundleVersion="1", CFBundleShortVersionString="0.1",
                           NSHighResolutionCapable=True,
                           CFBundleURLTypes=[{"CFBundleURLSchemes": [scheme]}]), stream)
    run("codesign", "--force", "--sign", "-", contents.parent)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("product", choices=NAMES)
    parser.add_argument("platform", choices=["macos"])
    args = parser.parse_args()
    scheme = "kz.munartau." + args.product
    output = ROOT / "bin"
    output.mkdir(exist_ok=True)
    with (output / (args.product + ".lock")).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        origin = frontend(args.product, scheme)
        flags = "-s -w -X munartau.local/client/shell.AuthOrigin=" + origin
        macos(args.product, scheme, flags)
