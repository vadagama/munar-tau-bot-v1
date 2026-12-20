#!/bin/sh
set -eu

scanner="$(dirname "$0")/check-build-secrets.sh"
fixture="$(mktemp -d)"
trap 'rm -rf -- "$fixture"' EXIT
mkdir -p "$fixture/clean" "$fixture/flagged" "$fixture/test-bin"

marker='synthetic-value-for-regression-only'
printf '%s\n' 'sb_publishable_example' 'const keyPrefix = "sb_secret_";' > "$fixture/clean/index.js"
printf '%s\n' "service_role $marker" > "$fixture/flagged/$marker.js"

assert_scan() {
  expected="$1"
  shift
  status=0
  output=$(sh "$scanner" "$@" 2>&1) || status=$?
  if [ "$status" -ne "$expected" ]; then
    printf 'Ожидался код %s, получен %s\n' "$expected" "$status" >&2
    exit 1
  fi
  case "$output" in
    *"$marker"*|*service_role*)
      printf 'Сканер напечатал конфиденциальную строку или имя файла\n' >&2
      exit 1
      ;;
  esac
}

assert_scan 0 "$fixture/clean"
assert_scan 1 "$fixture/clean" "$fixture/flagged"
assert_scan 2 "$fixture/$marker"
assert_scan 2

cat > "$fixture/test-bin/grep" <<'FAKE'
#!/bin/sh
printf 'synthetic-value-for-regression-only\n' >&2
exit 2
FAKE
chmod +x "$fixture/test-bin/grep"
PATH="$fixture/test-bin:$PATH" assert_scan 2 "$fixture/clean"
printf 'Проверки сканера секретов прошли\n'
