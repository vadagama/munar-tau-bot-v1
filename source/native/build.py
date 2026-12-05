"""Локальная сборка одного приложения из его веб-интерфейса."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT.parent
NAMES = {"resident": "Мунар Тау — Житель", "staff": "Мунар Тау — Сотрудник"}


def run(*args, cwd=ROOT, env=None):
    subprocess.run(args, cwd=cwd, env=env, check=True)


def frontend(product, scheme, platform):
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
    env["VITE_ANDROID_RETURN_URL"] = ("https://android-return.osi-admin.pages.dev/" + product
                                      if platform == "android" else "")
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


def android(product, scheme, flags):
    env = os.environ.copy()
    sdk = Path(env.get("ANDROID_HOME", Path.home() / "Library/Android/sdk"))
    ndk = Path(env.get("ANDROID_NDK_HOME", sdk / "ndk/29.0.14206865"))
    compiler = next((ndk / "toolchains/llvm/prebuilt").glob("*/bin/aarch64-linux-android21-clang"))
    if subprocess.check_output(["wails3", "version"], text=True, stderr=subprocess.STDOUT).strip() != "v3.1.0":
        raise RuntimeError("Для Android используется генератор Wails v3.1.0")
    build = ROOT / "bin" / product / "build"
    build.mkdir(parents=True, exist_ok=True)
    run("wails3", "generate", "build-assets", "-dir", build, "-name", product,
        "-productidentifier", scheme)
    project = build / "android"
    app = project / "app"
    main = app / "src/main"
    shutil.copyfile(ROOT / "android/ClientActivity.java",
                    main / "java/com/wails/app/ClientActivity.java")
    host = main / "java/com/wails/app/MainActivity.java"
    source = host.read_text()
    anchor = "webView.setWebViewClient(new WebViewClient() {"
    if source.count(anchor) != 1:
        raise RuntimeError("Проверьте обработчик навигации установленной версии Wails")
    source = source.replace(anchor, anchor + """
            private boolean bundledOrigin(Uri uri) {
                return "https".equals(uri.getScheme()) && "wails.localhost".equals(uri.getAuthority());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !bundledOrigin(Uri.parse(url));
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (bundledOrigin(uri)) return false;
                if (request.isForMainFrame() && request.hasGesture() &&
                        ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (android.content.ActivityNotFoundException ignored) { }
                }
                return true;
            }
""")
    source = source.replace("// For regular assets, use the asset loader", """
                    if (request.isForMainFrame() && path != null && !path.contains(".")) {
                        return assetLoader.shouldInterceptRequest(Uri.parse("https://wails.localhost/index.html"));
                    }
                    // For regular assets, use the asset loader""")
    host.write_text(source.replace('Log.d(TAG, "Page loaded: " + url)', 'Log.d(TAG, "Page loaded")'))
    gradle = app / "build.gradle"
    gradle.write_text(gradle.read_text().replace('applicationId = "com.wails.app"',
                                                 'applicationId = "' + scheme + '"'))
    manifest = main / "AndroidManifest.xml"
    ns = "{http://schemas.android.com/apk/res/android}"
    ET.register_namespace("android", ns[1:-1])
    doc = ET.parse(manifest)
    application = doc.find("application")
    drawable = main / "res/drawable-nodpi"
    drawable.mkdir(exist_ok=True)
    shutil.copyfile(ROOT / "icons" / (product + ".png"), drawable / "munar.png")
    application.set(ns + "icon", "@drawable/munar")
    application.set(ns + "roundIcon", "@drawable/munar")
    application.set(ns + "allowBackup", "false")
    application.set(ns + "usesCleartextTraffic", "false")
    activity = application.find("activity")
    activity.set(ns + "name", "com.wails.app.ClientActivity")
    callback_links = [({}, {ns + "scheme": scheme, ns + "host": "auth", ns + "path": "/callback"})]
    if product == "resident":
        callback_links.append((
            {ns + "autoVerify": "true"},
            {ns + "scheme": "https", ns + "host": "android-return.osi-admin.pages.dev", ns + "path": "/resident"},
        ))
    for options, data in callback_links:
        link = ET.SubElement(activity, "intent-filter", options)
        ET.SubElement(link, "action", {ns + "name": "android.intent.action.VIEW"})
        for category in ("DEFAULT", "BROWSABLE"):
            ET.SubElement(link, "category", {ns + "name": "android.intent.category." + category})
        ET.SubElement(link, "data", data)
    doc.write(manifest, encoding="utf-8", xml_declaration=True)
    (main / "res/values/strings.xml").write_text(
        '<resources><string name="app_name">' + NAMES[product] + '</string></resources>')
    lib = main / "jniLibs/arm64-v8a/libwails.so"
    lib.parent.mkdir(parents=True, exist_ok=True)
    env.update(ANDROID_HOME=str(sdk), GOOS="android", GOARCH="arm64", CGO_ENABLED="1", CC=str(compiler))
    run("go", "build", "-buildmode=c-shared", "-tags", "production", "-trimpath",
        "-ldflags", flags, "-o", lib, "./" + product, env=env)
    if "JAVA_HOME" not in env and Path("/Applications/Android Studio.app").exists():
        env["JAVA_HOME"] = "/Applications/Android Studio.app/Contents/jbr/Contents/Home"
    run("sh", "gradlew", "--max-workers=2", "assembleDebug", cwd=project, env=env)
    shutil.copyfile(app / "build/outputs/apk/debug/app-debug.apk", ROOT / "bin" / (product + ".apk"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("product", choices=NAMES)
    parser.add_argument("platform", choices=["macos", "android"])
    args = parser.parse_args()
    scheme = "kz.munartau." + args.product
    output = ROOT / "bin"
    output.mkdir(exist_ok=True)
    with (output / (args.product + ".lock")).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        origin = frontend(args.product, scheme, args.platform)
        build_app = android if args.platform == "android" else macos
        build_app(args.product, scheme, "-s -w -X munartau.local/client/shell.AuthOrigin=" + origin)
