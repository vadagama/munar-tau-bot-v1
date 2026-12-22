"""Start/refresh the dedicated local Supabase and run this checkout against it."""

import argparse
import fcntl
import hashlib
import json
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import zipfile
from contextlib import ExitStack, contextmanager
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen

from cloud import REF, get, pg, snapshot

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[1]
STATE = Path.home() / ".local/share/munar-stand"
STACK = STATE / "stack"
PROJECT = "munar-frankfurt-local"
NETWORK = PROJECT + "-net"
DB = "supabase_db_" + PROJECT
DOCKER = ["docker", "--context", "orbstack"]
SERVICES = ["auth", "storage", "realtime", "rest", "kong"]
CLEAN = {k: os.environ[k] for k in ("PATH", "HOME", "USER", "TMPDIR", "LANG") if k in os.environ}
CLI = ["npx", "--yes", "supabase@2.122.1"]
S3_IMAGE = "chrislusf/seaweedfs:4.58@sha256:f26673b1a6c7545d8b68f70513ebe07b71d2c5d1173357039e5b679bcb5ea168"
S3_ENDPOINT = "http://127.0.0.1:55323"


def run(args, *, env=CLEAN, data=None):
    p = subprocess.run(args, check=False, env=env, input=data, capture_output=True)
    if p.returncode:
        # pg_dump, pg_restore, Docker and the CLI may include data or keys in diagnostics.
        (STATE / "last-error.log").write_bytes(p.stderr or p.stdout)
        raise RuntimeError(f"{Path(args[0]).name}: код {p.returncode}. Подробности в {STATE}/last-error.log")
    return p.stdout


def cli(*args):
    return run(
        [*CLI, *args, "--workdir", str(STACK), "--network-id", NETWORK],
        env={
            **CLEAN,
            "DOCKER_CONTEXT": "orbstack",
            "DOCKER_HOST": "unix://" + str(Path.home() / ".orbstack/run/docker.sock"),
        },
    )


def settings():
    # The main checkout owns the machine's credentials even when developing in a worktree.
    common = Path(
        run(["git", "-C", str(SOURCE), "rev-parse", "--path-format=absolute", "--git-common-dir"])
        .decode()
        .strip()
    )
    files = [common.parent / "source" / f for f in (".env.local", ".env.migration")]
    files += [SOURCE / ".env.stand"]
    js = """
        const fs = require("node:fs");
        const { parseEnv } = require("node:util");
        const settings = {};
        for (const file of process.argv.slice(1)) {
            if (fs.existsSync(file)) Object.assign(settings, parseEnv(fs.readFileSync(file, "utf8")));
        }
        process.stdout.write(JSON.stringify(settings));
    """
    cfg = json.loads(run(["node", "-e", js, *files]))
    cfg.update({k: v for k, v in os.environ.items() if k.startswith("MUNAR_")})
    if cfg.get("SUPABASE_PROJECT_ID") != REF:
        raise RuntimeError("Укажите демонстрационный проект Frankfurt в source/.env.local")
    return cfg


def sql(query, database="postgres"):
    return (
        run(
            [
                *DOCKER,
                "exec",
                "-i",
                DB,
                "psql",
                "-XqAt",
                "-v",
                "ON_ERROR_STOP=1",
                "-U",
                "supabase_admin",
                "-d",
                database,
            ],
            data=query.encode(),
        )
        .decode()
        .strip()
    )


def service_names():
    names = [f"supabase_{s}_{PROJECT}" for s in SERVICES]
    for name in [DB, *names]:
        label = (
            run([*DOCKER, "inspect", "-f", '{{index .Config.Labels "com.supabase.cli.project"}}', name])
            .decode()
            .strip()
        )
        if label != PROJECT:
            raise RuntimeError("Локальный контейнер принадлежит другому проекту")
    return names


def bootstrap(cfg, external_url=None):
    if subprocess.run([*DOCKER, "info"], check=False, env=CLEAN, capture_output=True).returncode:
        run(["orbctl", "start"])
        for _ in range(60):
            if subprocess.run([*DOCKER, "info"], check=False, env=CLEAN, capture_output=True).returncode == 0:
                break
            time.sleep(1)
    folder = STACK / "supabase"
    folder.mkdir(parents=True, exist_ok=True)
    old = (folder / "config.toml").read_text() if (folder / "config.toml").exists() else ""
    config = (HERE / "config.toml").read_text()
    if external_url:
        url = urlsplit(external_url)
        if (
            url.scheme != "https"
            or not url.hostname
            or url.username
            or url.path != "/auth/v1"
            or url.query
            or url.fragment
        ):
            raise RuntimeError(
                "MUNAR_AUTH_EXTERNAL_URL должен быть HTTPS-адресом локального прокси с путём /auth/v1"
            )
        config = config.replace("[auth]", "[auth]\nexternal_url = " + json.dumps(external_url))
    if cfg:
        auth, rest = cfg["auth"], cfg["rest"]

        def array(value):
            return json.dumps([v.strip() for v in value.split(",") if v.strip()])

        config = config.replace(
            "[api]",
            f"[api]\nschemas = {array(rest['db_schema'])}\nextra_search_path = {array(rest['db_extra_search_path'])}\nmax_rows = {rest['max_rows']}",
        )
        config += (
            f"\njwt_expiry = {auth['jwt_exp']}\nenable_signup = {json.dumps(not auth['disable_signup'])}\n"
        )

        def section(title, fields):
            return "\n[" + title + "]\n" + "".join(f"{k} = {json.dumps(v)}\n" for k, v in fields.items())

        config += f"minimum_password_length = {auth['password_min_length']}\n"
        config += f"enable_refresh_token_rotation = {json.dumps(auth['refresh_token_rotation_enabled'])}\nrefresh_token_reuse_interval = {auth['security_refresh_token_reuse_interval']}\n"
        config += section(
            "auth.email",
            {
                "enable_signup": auth["external_email_enabled"],
                "enable_confirmations": not auth["mailer_autoconfirm"],
                "otp_length": auth["mailer_otp_length"],
                "otp_expiry": auth["mailer_otp_exp"],
            },
        )
        config += section(
            "auth.mfa.totp",
            {
                "enroll_enabled": auth["mfa_totp_enroll_enabled"],
                "verify_enabled": auth["mfa_totp_verify_enabled"],
            },
        )
        config += section(
            "auth.rate_limit",
            {
                k: auth["rate_limit_" + v]
                for k, v in (
                    ("email_sent", "email_sent"),
                    ("sms_sent", "sms_sent"),
                    ("token_refresh", "token_refresh"),
                    ("token_verifications", "verify"),
                    ("sign_in_sign_ups", "otp"),
                    ("anonymous_users", "anonymous_users"),
                    ("web3", "web3"),
                )
            },
        )
        config += f'\n[storage]\nfile_size_limit = "{cfg["storage"]["fileSizeLimit"]}B"\n'
    (folder / "config.toml").write_text(config)
    key = folder / "signing_keys.json"
    if not key.exists():
        js = """
            const {generateKeyPairSync, randomUUID} = require("node:crypto");
            const {privateKey} = generateKeyPairSync("ec", {namedCurve: "P-256"});
            const jwk = privateKey.export({format: "jwk"});
            process.stdout.write(JSON.stringify([{...jwk, kid: randomUUID(), use: "sig",
                alg: "ES256", key_ops: ["sign", "verify"]}]));
        """
        key.write_bytes(run(["node", "-e", js]))
    if subprocess.run([*DOCKER, "network", "inspect", NETWORK], check=False, capture_output=True).returncode:
        run(
            [
                *DOCKER,
                "network",
                "create",
                "--opt",
                "com.docker.network.bridge.host_binding_ipv4=127.0.0.1",
                NETWORK,
            ]
        )
    opt = run(
        [
            *DOCKER,
            "network",
            "inspect",
            "-f",
            '{{index .Options "com.docker.network.bridge.host_binding_ipv4"}}',
            NETWORK,
        ]
    )
    if opt.strip() != b"127.0.0.1":
        raise RuntimeError("Сеть стенда должна публиковать порты только на loopback")
    if (
        old
        and old != config
        and subprocess.run([*DOCKER, "inspect", DB], check=False, capture_output=True).returncode == 0
    ):
        service_names()
        cli("stop")
    cli("start", "--exclude", "studio,postgres-meta,logflare,vector,imgproxy,edge-runtime,mailpit,supavisor")
    status = json.loads(cli("status", "-o", "json"))
    if status["API_URL"] != "http://127.0.0.1:55321":
        raise RuntimeError("Неожиданный адрес локального Supabase")
    service_names()
    return status


@contextmanager
def restore(directory, status, retired):
    services = service_names()
    # Keep old file versions alongside the previous DB until the API and clients pass.
    volume = "supabase_storage_" + PROJECT
    mount = (
        run(
            [
                *DOCKER,
                "inspect",
                "-f",
                '{{range .Mounts}}{{if eq .Destination "/mnt"}}{{.Name}}{{end}}{{end}}',
                volume,
            ]
        )
        .decode()
        .strip()
    )
    if mount != volume:
        raise RuntimeError("Неожиданный том локального Storage")

    def storage_action(command):
        run(
            [
                *DOCKER,
                "run",
                "--rm",
                "--network",
                "none",
                "--user",
                "0",
                "-v",
                volume + ":/mnt",
                "--entrypoint",
                "sh",
                "public.ecr.aws/supabase/postgres:17.11.0.006",
                "-ec",
                command,
            ]
        )

    previous = "munar_previous"
    if sql(f"select datname from pg_database where datname='{previous}'", "template1"):
        raise RuntimeError("Незавершённое восстановление: см. руководство local-stand.md")
    storage_action("test ! -e /mnt/.previous")
    try:
        run([*DOCKER, "stop", *services])
        # The scheduler must acknowledge reload before any cloud cron row becomes visible.
        sql("alter system set cron.launch_active_jobs = 'off'; select pg_reload_conf();", "template1")
        if sql("show cron.launch_active_jobs;", "template1") != "off":
            raise RuntimeError("Не удалось остановить локальный планировщик")
        storage_action(
            r"cd /mnt; mkdir .previous; find . -mindepth 1 -maxdepth 1 ! -name .previous -exec mv {} .previous/ \;"
        )
        sql(
            "alter database postgres allow_connections false; select pg_terminate_backend(pid) from pg_stat_activity where datname='postgres';",
            "template1",
        )
        sql(f"alter database postgres rename to {previous};", "template1")
        sql("create database postgres owner postgres template template0;", "template1")
        dump = directory / "database.dump"
        toc = run([pg("pg_restore"), "-l", dump]).decode().splitlines()
        # supautils requires managed event triggers to be created as their function owner.
        special = [line for line in toc if " EVENT TRIGGER - ensure_rls postgres" in line]
        main = [line for line in toc if line not in special and " TABLE DATA vault secrets " not in line]
        for name, entries, role in [("main", main, None), ("ensure_rls", special, "postgres")]:
            if not entries:
                continue
            index = directory / (name + ".toc")
            index.write_text("\n".join(entries) + "\n")
            with (
                (STATE / "last-error.log").open("wb") as log,
                subprocess.Popen(
                    [pg("pg_restore"), "-L", index, "-f", "-", dump],
                    stdout=subprocess.PIPE,
                    stderr=log,
                    env=CLEAN,
                ) as src,
            ):
                args = [
                    *DOCKER,
                    "exec",
                    "-i",
                    DB,
                    "psql",
                    "-Xq",
                    "-v",
                    "ON_ERROR_STOP=1",
                    "-U",
                    role or "supabase_admin",
                    "-d",
                    "postgres",
                ]
                p = subprocess.run(
                    args, check=False, env=CLEAN, stdin=src.stdout, stdout=subprocess.DEVNULL, stderr=log
                )
                src.stdout.close()
                if src.wait() or p.returncode:
                    raise RuntimeError(f"Ошибка восстановления {name}. Подробности в {log.name}")
        # Hosted Realtime keeps its tenant registry outside the project; the CLI seeds
        # the same registry in this local schema on service startup.
        sql("create schema if not exists _realtime authorization supabase_admin")
        role_settings = []
        for line in (directory / "roles.sql").read_text().splitlines():
            match = re.fullmatch(r"ALTER ROLE (\w+) SET (.+);", line)
            if match:
                role_settings.append(f"ALTER ROLE {match[1]} IN DATABASE postgres SET {match[2]};")
        sql("\n".join(role_settings))
        jobs_secret = secrets.token_hex(32)
        # Recognised commands only. A new outbound destination requires a local mapping.
        expected = {
            "jobs-tick": "0d6ee131423be09874e3876316186640",
            "job-run-details-cleanup": "43a8b47dbef9c249951587c0c7404db6",
            "notifications-fast-tick": "d620c2d79c7dc8b532323e1b38974a9d",
        }
        jobs = json.loads(sql("select json_object_agg(jobname, md5(command)) from cron.job"))
        if jobs != expected:
            raise RuntimeError("Состав SQL-команд cron изменился: проверьте локальные назначения")
        service = status["SERVICE_ROLE_KEY"]
        sql(f"""begin;
        update cron.job set command=replace(command,'https://{REF}.supabase.co/functions/v1/jobs?forceFunctionRegion=eu-central-1','http://host.docker.internal:55320/functions/v1/jobs') where jobname='jobs-tick';
        select vault.create_secret('{service}', 'jobs_service_jwt');
        select vault.create_secret('{jobs_secret}', 'jobs_call_secret');
        commit;""")
        yield jobs_secret
    except BaseException:
        run([*DOCKER, "stop", *services])
        renamed = sql(f"select datname from pg_database where datname='{previous}'", "template1")
        if renamed:
            sql("drop database if exists postgres with (force);", "template1")
            sql(f"alter database {previous} rename to postgres;", "template1")
            storage_action(r"cd /mnt; find . -mindepth 1 -maxdepth 1 ! -name .previous -exec rm -rf {} +")
        sql("alter database postgres allow_connections true;", "template1")
        storage_action(
            r"cd /mnt; if test -d .previous; then find .previous -mindepth 1 -maxdepth 1 -exec mv {} . \;; rmdir .previous; fi"
        )
        run([*DOCKER, "start", *services])
        raise
    else:
        retired.callback(storage_action, "rm -rf /mnt/.previous")
        retired.callback(sql, f"drop database {previous} with (force);", "template1")


@contextmanager
def local_s3(retired):
    # A fresh volume removes objects deleted upstream. Keep its predecessor through cutover.
    name = PROJECT + "-s3"
    previous = name + "-previous"
    label = "org.munar.local-stand"
    creds = STATE / "s3.env"
    if not creds.exists():
        with creds.open("x") as handle:
            handle.write("AWS_ACCESS_KEY_ID=" + secrets.token_hex(12) + "\n")
            handle.write("AWS_SECRET_ACCESS_KEY=" + secrets.token_hex(32) + "\n")
    credentials = dict(line.split("=", 1) for line in creds.read_text().splitlines())
    if not all(credentials.get(key) for key in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY")):
        raise RuntimeError(f"Проверьте локальные ключи в {creds}")

    def container_id(target):
        rows = run([*DOCKER, "ps", "-a", "--filter", f"name=^/{target}$", "--format",
                    '{{.ID}} {{.Label "' + label + '"}}']).decode().strip()
        if not rows:
            return None
        identity, _, owner = rows.partition(" ")
        if owner != PROJECT:
            raise RuntimeError(f"Контейнер {target} принадлежит другому проекту")
        return identity

    if container_id(previous):
        raise RuntimeError("Обнаружен предыдущий том S3. См. руководство local-stand.md")
    old = container_id(name)
    new = None
    renamed = False
    try:
        if old:
            run([*DOCKER, "rename", old, previous])
            renamed = True
            run([*DOCKER, "stop", old])
        new = run([
            *DOCKER, "create", "--name", name, "--label", label + "=" + PROJECT,
            "--network", NETWORK, "--restart", "unless-stopped",
            "-p", "127.0.0.1:55323:8333", "--mount", "type=volume,destination=/data",
            "--env-file", str(creds), S3_IMAGE, "mini", "-dir=/data",
            "-bucket=files-resident,files-internal", "-master.volumeSizeLimitMB=64",
            "-admin.allowInsecureBind=false", "-webdav.allowInsecureBind=false",
            "-s3.allowedOrigins=http://localhost:5173,http://localhost:5174,http://localhost:5188",
        ]).decode().strip()
        run([*DOCKER, "start", new])
        yield {
            "FILE_STORAGE_BACKEND": "local-s3", "LOCAL_S3_ENDPOINT": S3_ENDPOINT,
            "AWS_ACCESS_KEY_ID": credentials["AWS_ACCESS_KEY_ID"],
            "AWS_SECRET_ACCESS_KEY": credentials["AWS_SECRET_ACCESS_KEY"],
        }
    except BaseException:
        if new:
            run([*DOCKER, "rm", "-fv", new])
        if renamed:
            run([*DOCKER, "rename", old, name])
            run([*DOCKER, "start", old])
        raise
    else:
        if old:
            retired.callback(run, [*DOCKER, "rm", "-v", old])


def copy_objects(directory, status):
    base = status["API_URL"] + "/storage/v1/object/"
    headers = {"Authorization": "Bearer " + status["SERVICE_ROLE_KEY"], "apikey": status["SERVICE_ROLE_KEY"]}
    legacy = json.loads((directory / "storage.json").read_bytes())
    restored = json.loads(
        sql(
            "select coalesce(json_agg(t), '[]') from (select bucket_id, name, metadata, version from storage.objects order by bucket_id, name) t"
        )
    )
    if legacy != restored:
        raise RuntimeError("Состав Storage изменился во время снимка. Повторите обновление.")
    for f in json.loads((directory / "supabase-objects.json").read_bytes()):
        path = quote(f["bucket"], safe="") + "/" + quote(f["key"])
        data = (directory / f["sha256"]).read_bytes()
        request = Request(
            base + path,
            data=data,
            headers={**headers, "Content-Type": f["mime"], "x-upsert": "true"},
            method="POST",
        )
        with urlopen(request, timeout=60) as response:
            response.read()
        actual = get(base + "authenticated/" + path, headers, "Локальный Storage", True)
        if hashlib.sha256(actual).hexdigest() != f["sha256"]:
            raise RuntimeError("Байты восстановленного объекта расходятся со снимком")


def wait_http(url):
    for _ in range(90):
        try:
            with urlopen(url, timeout=2) as response:
                if response.status == 200:
                    return
        except OSError:
            pass
        time.sleep(1)
    raise RuntimeError(f"Сервис не ответил: {url}")


def wait_services(services):
    for _ in range(90):
        state = json.loads(run([*DOCKER, "inspect", *services]))
        if all(
            c["State"]["Running"] and c["State"].get("Health", {}).get("Status", "healthy") == "healthy"
            for c in state
        ):
            return
        time.sleep(1)
    raise RuntimeError("Сервисы Supabase не перешли в рабочее состояние")


def apply_branch_migrations(directory):
    workdir = directory / "branch"
    folder = workdir / "supabase"
    folder.mkdir(parents=True)
    config = (STACK / "supabase/config.toml").read_text()
    (folder / "config.toml").write_text(
        config.replace("[db.migrations]\nenabled = false", "[db.migrations]\nenabled = true")
    )
    (folder / "migrations").symlink_to(SOURCE / "db/migrations")
    (folder / "signing_keys.json").symlink_to(STACK / "supabase/signing_keys.json")
    run(
        [*CLI, "db", "push", "--local", "--include-all", "--yes", "--workdir", str(workdir)],
        env={
            **CLEAN,
            "DOCKER_CONTEXT": "orbstack",
            "DOCKER_HOST": "unix://" + str(Path.home() / ".orbstack/run/docker.sock"),
        },
    )


def serve(status, jobs_secret, config, s3_env, stack):
    gateway = "http://127.0.0.1:55320"
    env = {
        **CLEAN,
        "SUPABASE_URL": status["API_URL"],
        "SUPABASE_DB_URL": status["DB_URL"],
        "SUPABASE_SERVICE_ROLE_KEY": status["SERVICE_ROLE_KEY"],
        "X_JOBS_SECRET": jobs_secret,
        "SUPABASE_JWKS": json.dumps(
            get(
                status["API_URL"] + "/auth/v1/.well-known/jwks.json",
                {"apikey": status["PUBLISHABLE_KEY"]},
                "Local JWKS",
            )
        ),
        "CABINET_ORIGIN": "http://localhost:5173,http://localhost:5174,http://localhost:5188",
        "RESIDENT_WEB_ORIGIN": "http://localhost:5174",
        "WORKER_TELEGRAM_ORIGIN": "http://localhost:5188",
        "WORKER_TELEGRAM_SESSION_SECRET": secrets.token_hex(32),
    }
    for name in (
        "RESIDENT_REGISTRATION_TERMS_VERSION",
        "RESIDENT_REGISTRATION_TERMS_RU",
        "RESIDENT_REGISTRATION_TERMS_KK",
    ):
        if config.get(name):
            env[name] = config[name]
    net = "127.0.0.1,localhost"
    poll_roles = []
    for role, name in [("RESIDENT", "TELEGRAM_BOT_TOKEN"), ("WORKER", "TELEGRAM_WORKER_BOT_TOKEN")]:
        token = config.get(f"MUNAR_{role}_BOT_TOKEN")
        if token:
            if token in (config.get("TELEGRAM_BOT_TOKEN"), config.get("TELEGRAM_WORKER_BOT_TOKEN")):
                raise RuntimeError("Для локальной доставки нужен отдельный тестовый бот")
            poll_roles.append(role.lower())
            info = get("https://api.telegram.org/bot" + token + "/getMe", {}, "Telegram getMe")
            env[name.replace("_TOKEN", "_USERNAME")] = info["result"]["username"]
            env[name] = token
            env[name.replace("BOT_TOKEN", "WEBHOOK_SECRET")] = secrets.token_hex(32)
    if poll_roles:
        net += ",api.telegram.org"
    lockfile = STATE / "deno.lock"
    edge = subprocess.Popen(
        [
            "deno",
            "run",
            "--node-modules-dir=none",
            "--lock=" + str(lockfile),
            "--watch",
            "--allow-env",
            "--allow-read",
            "--allow-net=" + net,
            "--config",
            "deno.json",
            HERE / "serve.ts",
        ],
        cwd=SOURCE,
        env={**env, **s3_env},
        start_new_session=True,
    )
    stack.callback(stop_child, edge)
    wait_http(gateway + "/functions/v1/bot-webhook/health")
    web = subprocess.Popen(
        ["node", HERE / "clients.mjs"],
        cwd=SOURCE,
        start_new_session=True,
        env={
            **CLEAN,
            "ADMIN_LOCAL_GUIDE_PREVIEW": "1",
            "VITE_SUPABASE_URL": gateway,
            "VITE_SUPABASE_PUBLISHABLE_KEY": status["PUBLISHABLE_KEY"],
            "VITE_SUPABASE_FUNCTION_REGION": "",
            "VITE_ASSISTANT_WS_URL": "",
            "VITE_LOCAL_S3_ORIGIN": S3_ENDPOINT,
        },
    )
    stack.callback(stop_child, web)
    for port in (5173, 5174, 5188):
        wait_http(f"http://localhost:{port}")
    children = [edge, web]
    for role in poll_roles:
        child = subprocess.Popen(
            [
                "deno",
                "run",
                "--no-config",
                "--no-lock",
                "--allow-env",
                "--allow-net=api.telegram.org,127.0.0.1",
                HERE / "poll.ts",
                role,
            ],
            env=env,
            cwd=SOURCE,
            start_new_session=True,
        )
        stack.callback(stop_child, child)
        children.append(child)
    return children


def stop_child(child):
    if child.poll() is None:
        os.killpg(child.pid, signal.SIGTERM)
        try:
            child.wait(timeout=10)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--supabase-only", action="store_true", help="Диагностика без внешнего архива R2")
    parser.add_argument("--stop", action="store_true", help="Остановить локальный прогон")
    args = parser.parse_args()
    os.umask(0o077)
    STATE.mkdir(parents=True, exist_ok=True)
    lock = (STATE / "run.lock").open("a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        if args.stop:
            (STATE / "stop-requested").touch()
            print("Останавливаю локальный прогон…", flush=True)
            fcntl.flock(lock, fcntl.LOCK_EX)
            print("Локальный прогон остановлен.")
            return
        raise RuntimeError("Остановите предыдущий запуск стенда (Ctrl+C).") from None
    if args.stop:
        print("Локальный прогон уже остановлен.")
        return
    stop = STATE / "stop-requested"
    stop.unlink(missing_ok=True)
    config = settings()
    # Bind probes ensure a foreign Vite/API process cannot be mistaken for this run.
    import socket

    for host, port in [("127.0.0.1", 55320), *[("localhost", p) for p in (5173, 5174, 5188)]]:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind((host, port))
    if not (SOURCE / "node_modules/vite").exists():
        raise RuntimeError("Установите зависимости: cd source && npm ci")
    with tempfile.TemporaryDirectory(prefix="refresh-", dir=STATE) as tmp, ExitStack() as processes:
        directory = Path(tmp)
        print("Читаю снимок Frankfurt, настройки, версии функций и файлы…", flush=True)
        cfg = snapshot(directory, config, args.supabase_only)
        if stop.exists():
            return
        print("Восстанавливаю снимок в OrbStack…", flush=True)
        status = bootstrap(cfg, config.get("MUNAR_AUTH_EXTERNAL_URL"))
        # Both stores commit before cleanup starts; a cleanup error keeps the new pair active.
        with ExitStack() as retired, local_s3(retired) as s3_env, restore(directory, status, retired) as jobs_secret:
            apply_branch_migrations(directory)
            run([*DOCKER, "start", *service_names()])
            wait_services(service_names())
            wait_http(status["API_URL"] + "/auth/v1/health")
            copy_objects(directory, status)
            lockfile = STATE / "deno.lock"
            shutil.copyfile(SOURCE / "deno.lock", lockfile)
            run([
                "deno", "run", "--node-modules-dir=none", "--lock=" + str(lockfile),
                "--config", str(SOURCE / "deno.json"), "--allow-env", "--allow-net=127.0.0.1:55323",
                "--allow-read=" + str(directory), HERE / "restore-s3.ts", directory,
            ], env={**CLEAN, **s3_env})
            if not args.supabase_only:
                files = {(o["bucket"], o["key"]) for o in json.loads((directory / "objects.json").read_bytes())}
                attachments = json.loads(sql("""select coalesce(json_agg(json_build_array('files-'||bucket, storage_path)), '[]')
                    from public.attachment where status='complete'"""))
                missing = sum(tuple(a) not in files for a in attachments)
                if missing:
                    raise RuntimeError(f"В локальном S3 отсутствуют завершённые вложения: {missing}")
            children = serve(status, jobs_secret, config, s3_env, processes)
        sql("alter system set cron.launch_active_jobs = 'on'; select pg_reload_conf();", "template1")
        processes.callback(
            sql, "alter system set cron.launch_active_jobs = 'off'; select pg_reload_conf();", "template1"
        )
        baseline = directory / "baseline.zip"
        with zipfile.ZipFile(baseline, "w") as archive:
            for path in [
                *directory.glob("*.eszip"),
                directory / "settings.json",
                directory / "roles.sql",
                directory / "objects.json",
            ]:
                archive.write(path, arcname=path.name)
            archive.writestr(
                "coverage.json", json.dumps({"project": REF, "supabase_only": args.supabase_only})
            )
        os.replace(baseline, STATE / "baseline.zip")
        for path in directory.iterdir():
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink()
        print(
            "Стенд готов. "
            + ("Диагностика без R2." if args.supabase_only else "Файлы проверены.")
            + " localhost:5173 · localhost:5174 · localhost:5188. Остановка: Ctrl+C.",
            flush=True,
        )
        while all(p.poll() is None for p in children):
            if stop.exists():
                return
            time.sleep(1)
        raise RuntimeError("Остановился один из процессов стенда. Проверьте журнал запуска.")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (RuntimeError, OSError, KeyError, subprocess.SubprocessError) as error:
        sys.exit(str(error))
