"""Сборка архива Wails для iPhone через Xcode."""
import json
import os
import plistlib
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def ios(product, scheme, flags, name, number, team):
    work = ROOT / "bin" / product / "iphone"
    build = work / "build"
    build.mkdir(parents=True, exist_ok=True)
    subprocess.run(["wails3", "generate", "build-assets", "-dir", build, "-name", product,
                    "-productidentifier", scheme], check=True, cwd=ROOT)
    src = build / "ios"
    vendor = work / "vendor"
    subprocess.run(["go", "mod", "vendor", "-o", vendor], cwd=ROOT, check=True)
    module = vendor / "github.com/wailsapp/wails/v3"
    # Only local assets may navigate the WebView with access to the Go bridge.
    view = module / "pkg/application/webview_window_ios.m"
    policy = "decisionHandler(WKNavigationActionPolicyAllow);"
    if view.read_text().count(policy) != 1:
        raise RuntimeError("Проверьте политику навигации Wails iOS")
    view.write_text(view.read_text().replace(policy, """
    NSURL *url = navigationAction.request.URL;
    BOOL local = [url.scheme isEqualToString:@"wails"] && [url.host isEqualToString:@"localhost"];
    decisionHandler(local ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);"""))
    delegate = module / "pkg/application/application_ios_delegate.m"
    source = delegate.read_text()
    start = source.index("    if (self.window == nil)")
    end = source.index("    return YES;", start)
    launch = source[start:end].replace("    ios_notifications_init();", "").replace(
        "initWithFrame:[[UIScreen mainScreen] bounds]", "initWithWindowScene:scene")
    delegate.write_text(source[:start] + """    ios_notifications_init();
    return YES;
}

- (void)startInScene:(UIWindowScene *)scene {
""" + launch + source[end + len("    return YES;"):] + "\n" + (ROOT / "scene.m").read_text())
    overlay = work / "overlay.json"
    overlay.write_text(json.dumps({"Replace": {
        str(work / product / "main_ios.go"): str(src / "main_ios.go"),
    }}))
    mod = work / "go.mod"
    mod.write_bytes((ROOT / "go.mod").read_bytes())
    for folder in (product, "shell"):
        link = work / folder
        if not link.exists():
            link.symlink_to(ROOT / folder)
    sdk = subprocess.check_output(["xcrun", "--sdk", "iphoneos", "--show-sdk-path"], text=True).strip()
    target = f"-isysroot {sdk} -target arm64-apple-ios15.0"
    env = dict(os.environ, GOOS="ios", GOARCH="arm64", CGO_ENABLED="1",
               CGO_CFLAGS=target, CGO_LDFLAGS=target)
    subprocess.run(["go", "build", "-buildmode=c-archive", "-overlay", overlay, "-trimpath",
                    "-tags", "production,ios", "-ldflags", flags, "-o", work / "client.a",
                    "./" + product], cwd=work, env=env, check=True)
    archive(work, src, product, scheme, name, number, team)


def archive(work, src, product, scheme, name, number, team):
    project = work / f"{product}.xcodeproj"
    project.mkdir(exist_ok=True)
    main = work / "main"
    main.mkdir(exist_ok=True)
    for item in ("main.m", "LaunchScreen.storyboard"):
        shutil.copyfile(src / item, main / item)
    info = plistlib.loads((src / "Info.plist").read_bytes())
    for key in ("NSHumanReadableCopyright", "CFBundleGetInfoString"):
        info.pop(key, None)
    info.update(CFBundleName=product, CFBundleDisplayName=name, CFBundleVersion=str(number),
                CFBundleExecutable=product, CFBundleIdentifier=scheme,
                CFBundleURLTypes=[dict(CFBundleURLSchemes=[scheme])],
                NSCameraUsageDescription="Снять фото для обращения или отчёта.",
                NSMicrophoneUsageDescription="Записать звук при съёмке видео для обращения или отчёта.",
                NSPhotoLibraryUsageDescription="Приложить фото к обращению или отчёту.")
    info["UIApplicationSceneManifest"] = dict(
        UIApplicationSupportsMultipleScenes=False,
        UISceneConfigurations={"UIWindowSceneSessionRoleApplication": [
            dict(UISceneConfigurationName="Munar", UISceneDelegateClassName="MunarSceneDelegate")]})
    (main / "Info.plist").write_bytes(plistlib.dumps(info))
    assets = main / "Assets.xcassets"
    icon = assets / "AppIcon.appiconset"
    icon.mkdir(parents=True, exist_ok=True)
    meta = dict(author="xcode", version=1)
    (assets / "Contents.json").write_text(json.dumps(dict(info=meta)))
    (icon / "Contents.json").write_text(json.dumps(dict(info=meta, images=[
        dict(idiom="universal", platform="ios", size="1024x1024", filename="icon.png")])))
    subprocess.run(["xcrun", "swift", ROOT / "icon.swift", ROOT / "icons" / (product + ".png"),
                    icon / "icon.png"], check=True)
    data = json.loads(subprocess.check_output(["plutil", "-convert", "json", "-o", "-",
                                               src / "project.pbxproj"]))
    objects = data["objects"]
    def find(kind):
        return next(obj for obj in objects.values() if obj["isa"] == kind)

    target = find("PBXNativeTarget")
    target.update(name=product, productName=product)
    objects[target["productReference"]]["path"] = product + ".app"
    # Go was built with this product's embedded frontend before invoking Xcode.
    phases = target["buildPhases"]
    prebuild = next(key for key in phases if objects[key]["isa"] == "PBXShellScriptBuildPhase")
    del objects[prebuild]
    resources = dict(isa="PBXResourcesBuildPhase", buildActionMask="2147483647",
                     files=[], runOnlyForDeploymentPostprocessing="0")
    objects[prebuild] = resources
    group = next(obj for obj in objects.values() if obj.get("path") == "main")
    for i, (path, kind) in enumerate([("Assets.xcassets", "folder.assetcatalog"),
                                      ("LaunchScreen.storyboard", "file.storyboard")]):
        ref, file = f"ABCDEF{i:018X}", f"FEDCBA{i:018X}"
        objects[ref] = dict(isa="PBXFileReference", lastKnownFileType=kind, path=path, sourceTree="<group>")
        objects[file] = dict(isa="PBXBuildFile", fileRef=ref)
        group["children"].append(ref)
        resources["files"].append(file)
    frameworks = ("AuthenticationServices UniformTypeIdentifiers LocalAuthentication UserNotifications "
                  "AVFoundation CoreLocation CoreMotion SystemConfiguration")
    for obj in objects.values():
        if obj.get("lastKnownFileType") == "archive.ar":
            obj.update(path="client.a", name="client.a")
        if obj["isa"] == "XCBuildConfiguration":
            settings = obj["buildSettings"]
            settings.update(ALWAYS_SEARCH_USER_PATHS="NO", PRODUCT_NAME=product, PRODUCT_BUNDLE_IDENTIFIER=scheme,
                            ASSETCATALOG_COMPILER_APPICON_NAME="AppIcon",
                            CODE_SIGNING_ALLOWED="YES" if team else "NO",
                            CODE_SIGN_STYLE="Automatic", DEVELOPMENT_TEAM=team or "",
                            TARGETED_DEVICE_FAMILY="1", IPHONEOS_DEPLOYMENT_TARGET="15.0")
            for framework in frameworks.split():
                settings["OTHER_LDFLAGS"].extend(["-framework", framework])
    (project / "project.pbxproj").write_bytes(plistlib.dumps(data))
    output = ROOT / "bin" / (f"{product}-{number}" + ("" if team else "-unsigned") + ".xcarchive")
    subprocess.run(["xcodebuild", "-project", project, "-scheme", product, "-configuration", "Release",
                    "-destination", "generic/platform=iOS", "-archivePath", output,
                    *(["-allowProvisioningUpdates"] if team else []), "archive"], cwd=work, check=True)
