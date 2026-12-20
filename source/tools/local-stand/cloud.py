"""Read-only export from the Frankfurt demonstration project."""

import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, unquote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

REF = "ohpjqsudibkcymjjuedy"
SUPABASE = f"https://{REF}.supabase.co"
MANAGEMENT = f"https://api.supabase.com/v1/projects/{REF}"
FUNCTIONS = {"api", "jobs", "bot-webhook", "resident-telegram", "worker-telegram"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class CloudHttpError(RuntimeError):
    def __init__(self, label, code):
        super().__init__(f"{label}: HTTP {code}")
        self.code = code


def get(url, headers, label, binary=False):
    try:
        with build_opener(NoRedirect()).open(Request(url, headers=headers), timeout=90) as response:
            return response.read() if binary else json.load(response)
    except HTTPError as error:
        raise CloudHttpError(label, error.code) from None


def pg(name):
    path = shutil.which(name) or Path("/opt/homebrew/opt/libpq/bin") / name
    if not Path(path).is_file():
        raise RuntimeError(f"Установите PostgreSQL client tools: {name}")
    return str(path)


def source_db(config):
    url = urlsplit(config["NEW_DATABASE_URL"])
    direct = url.hostname == f"db.{REF}.supabase.co" and url.username == "postgres"
    pool = (url.hostname or "").endswith(".pooler.supabase.com") and url.username == f"postgres.{REF}"
    if not (direct or pool) or url.path != "/postgres" or url.port not in (None, 5432):
        raise RuntimeError("Нужен session pooler Frankfurt:5432 или прямой адрес БД Frankfurt")
    return {
        "PATH": os.environ["PATH"],
        "PGHOST": url.hostname,
        "PGPORT": "5432",
        "PGDATABASE": "postgres",
        "PGUSER": url.username,
        "PGPASSWORD": unquote(url.password or ""),
        "PGSSLMODE": "require",
        "PGCONNECT_TIMEOUT": "12",
        "PGOPTIONS": "-c default_transaction_read_only=on",
    }


class R2AccountNotVisible(RuntimeError):
    pass


def r2_config(config, secret_hashes):
    backend = secret_hashes.get("FILE_STORAGE_BACKEND")
    if backend in (None, hashlib.sha256(b"supabase").hexdigest()):
        return None
    if backend != hashlib.sha256(b"r2").hexdigest():
        raise RuntimeError("Неизвестный FILE_STORAGE_BACKEND")
    cf = "https://api.cloudflare.com/client/v4/accounts"
    token = config.get("MUNAR_R2_READ_TOKEN") or config.get("CLOUDFLARE_API_TOKEN", "")
    if not token:
        raise CloudHttpError("Для чтения R2 нужна авторизация", 401)
    headers = {"Authorization": "Bearer " + token}
    account = config.get("MUNAR_R2_ACCOUNT_ID")
    if not account:
        accounts = get(
            cf,
            {"Authorization": "Bearer " + (config.get("CLOUDFLARE_API_TOKEN") or token)},
            "Cloudflare accounts",
        )
        account = next(
            (
                a["id"]
                for a in accounts["result"]
                if hashlib.sha256(a["id"].encode()).hexdigest() == secret_hashes.get("R2_ACCOUNT_ID")
            ),
            None,
        )
    if not account:
        raise R2AccountNotVisible("Аккаунт R2 Frankfurt недоступен. Проверьте MUNAR_R2_ACCOUNT_ID.")
    if hashlib.sha256(account.encode()).hexdigest() != secret_hashes.get("R2_ACCOUNT_ID"):
        raise RuntimeError("Укажите MUNAR_R2_ACCOUNT_ID аккаунта Frankfurt.")
    for bucket in ("files-resident", "files-internal"):
        get(
            f"{cf}/{account}/r2/buckets/{bucket}/objects?per_page=1",
            headers,
            f"{bucket}: проверьте MUNAR_R2_READ_TOKEN",
        )
    return cf, account, headers


def r2_source(config, hashes, directory):
    try:
        return r2_config(config, hashes)
    except (CloudHttpError, R2AccountNotVisible) as error:
        if config.get("MUNAR_R2_READ_TOKEN") or (isinstance(error, CloudHttpError) and error.code not in (401, 403)):
            raise
        # Wrangler may already have a session with R2 access on this Mac.
        # Run outside the checkout so its .env files cannot select the rejected token.
        wrangler = Path(__file__).resolve().parents[2] / "node_modules/.bin/wrangler"
        if not wrangler.is_file():
            raise
        result = subprocess.run(
            [wrangler, "auth", "token", "--json"], cwd=directory,
            env={k: os.environ[k] for k in ("PATH", "HOME", "USER", "TMPDIR") if k in os.environ},
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        )
        if result.returncode:
            raise
        token = json.loads(result.stdout).get("token")
        if not token:
            raise
        return r2_config({**config, "CLOUDFLARE_API_TOKEN": token}, hashes)


def snapshot(directory, config, supabase_only=False):
    remote = source_db(config)
    h = {"Authorization": "Bearer " + config["SUPABASE_ACCESS_TOKEN"]}

    def manage(path):
        return get(MANAGEMENT + path, h, path)

    hashes = {s["name"]: s["value"] for s in manage("/secrets")}
    live_bots = {hashes.get(k) for k in ("TELEGRAM_BOT_TOKEN", "TELEGRAM_WORKER_BOT_TOKEN")}
    for name in ("MUNAR_RESIDENT_BOT_TOKEN", "MUNAR_WORKER_BOT_TOKEN"):
        if config.get(name) and hashlib.sha256(config[name].encode()).hexdigest() in live_bots:
            raise RuntimeError("Задан токен облачного бота. Для стенда нужен отдельный тестовый бот.")
    r2 = None if supabase_only else r2_source(config, hashes, directory)
    if supabase_only:
        print("Диагностика Supabase: файлы R2 исключены из этой проверки.", flush=True)
    functions = manage("/functions")
    if {f["slug"] for f in functions} != FUNCTIONS:
        raise RuntimeError("Изменился набор Edge Functions. Обновите локальные маршруты.")
    for f in functions:
        data = get(MANAGEMENT + "/functions/" + f["slug"] + "/body", h, f["slug"], True)
        (directory / (f["slug"] + ".eszip")).write_bytes(data)

    def versions(records):
        return {f["slug"]: f["version"] for f in records}

    if versions(functions) != versions(manage("/functions")):
        raise RuntimeError("Во время копирования опубликована новая версия функции. Повторите запуск.")

    # A single database snapshot across all schemas, including extension configuration tables.
    local_only = [
        "vault.secrets",
        "auth.sessions",
        "auth.refresh_tokens",
        "auth.mfa_amr_claims",
        "auth.flow_state",
        "auth.one_time_tokens",
        "public.resident_registration_session",
        "public.resident_telegram_session",
        "public.worker_telegram_session",
    ]
    exclude_credentials = ["--exclude-table-data=" + table for table in local_only]
    subprocess.run(
        [
            pg("pg_dump"),
            *exclude_credentials,
            "-Fc",
            "--no-tablespaces",
            "--lock-wait-timeout=15s",
            "-f",
            directory / "database.dump",
        ],
        env=remote,
        check=True,
    )
    subprocess.run(
        [pg("pg_dumpall"), "--roles-only", "--no-role-passwords", "-f", directory / "roles.sql"],
        env=remote,
        check=True,
    )

    def rows(sql):
        out = subprocess.check_output(
            [
                pg("psql"),
                "-XAt",
                "-v",
                "ON_ERROR_STOP=1",
                "-c",
                "select coalesce(json_agg(t),'[]') from (" + sql + ") t",
            ],
            env=remote,
        )
        return json.loads(out)

    if rows("select srvname from pg_foreign_server") or rows("select subname from pg_subscription"):
        raise RuntimeError("Для внешних подключений PostgreSQL требуется локальная конфигурация")
    vault = rows("select name from vault.secrets")
    if {s["name"] for s in vault} != {"jobs_service_jwt", "jobs_call_secret"}:
        raise RuntimeError("Изменился состав Vault: задайте локальные значения новых секретов")
    roles = rows("select rolname from pg_roles where rolname !~ '^pg_'")
    cfg = {
        "functions": functions,
        "roles": roles,
        "auth": manage("/config/auth"),
        "storage": manage("/config/storage"),
        "rest": manage("/postgrest"),
        "postgres": manage("/config/database/postgres"),
    }
    # Credentials for hosted services are not configuration for the local runtime.
    for key in list(cfg["auth"]):
        if key.endswith(("_password", "_pass", "_token")) or any(
            part in key for part in ("secret", "api_key", "private_key")
        ):
            del cfg["auth"][key]
    cfg["rest"].pop("jwt_secret", None)
    (directory / "settings.json").write_text(json.dumps(cfg, indent=2))
    keys = manage("/api-keys?reveal=true")
    service = next(k["api_key"] for k in keys if k["name"] == "service_role")
    storage_headers = {"apikey": service, "Authorization": "Bearer " + service}
    files = {}

    def save(bucket, key, mime, size, data, etag=None):
        md5 = hashlib.md5(data, usedforsecurity=False).hexdigest()
        if len(data) != size or (etag and len(etag.strip('"')) == 32 and md5 != etag.strip('"')):
            raise RuntimeError(f"Объект в {bucket} изменился во время копирования. Повторите запуск.")
        digest = hashlib.sha256(data).hexdigest()
        (directory / digest).write_bytes(data)
        files[bucket, key] = {"bucket": bucket, "key": key, "mime": mime, "sha256": digest}

    legacy = rows("select bucket_id, name, metadata, version from storage.objects order by bucket_id, name")
    (directory / "storage.json").write_text(json.dumps(legacy))
    for row in legacy:
        bucket, key, meta = row["bucket_id"], row["name"], row["metadata"]
        url = SUPABASE + "/storage/v1/object/authenticated/" + quote(bucket, safe="") + "/" + quote(key)
        save(
            bucket,
            key,
            meta["mimetype"],
            int(meta["size"]),
            get(url, storage_headers, bucket, True),
            meta.get("eTag"),
        )
    (directory / "supabase-objects.json").write_text(json.dumps(list(files.values())))
    if r2:
        cf, account, headers = r2
        for bucket in ("files-resident", "files-internal"):
            endpoint = f"{cf}/{account}/r2/buckets/{bucket}/objects"
            cursor = ""
            while True:
                page = get(
                    endpoint + "?per_page=100" + ("&cursor=" + quote(cursor, safe="") if cursor else ""),
                    headers,
                    f"{bucket}: проверьте MUNAR_R2_READ_TOKEN",
                )
                for obj in page["result"]:
                    key = obj["key"]
                    data = get(endpoint + "/" + quote(key, safe=""), headers, bucket, True)
                    save(
                        bucket,
                        key,
                        obj.get("http_metadata", {}).get("contentType", "application/octet-stream"),
                        obj["size"],
                        data,
                        obj["etag"],
                    )
                info = page.get("result_info", {})
                if not info.get("is_truncated"):
                    break
                cursor = info["cursor"]
    (directory / "objects.json").write_text(json.dumps(list(files.values())))
    return cfg
