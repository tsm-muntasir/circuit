#!/usr/bin/env bash
# Smoke test for a running stack (NFR-13): `docker compose --profile app up` and then this script.
# Talks to the web container only, so it also checks that nginx serves the app and proxies /api.
#
#   BASE_URL=http://localhost:8080 scripts/smoke.sh
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:8080}"
fail() {
  echo "SMOKE FAIL: $*" >&2
  exit 1
}

echo "Waiting for $BASE_URL/api/v1/ready"
for attempt in $(seq 1 60); do
  if curl -fsS "$BASE_URL/api/v1/ready" >/dev/null 2>&1; then break; fi
  [ "$attempt" -eq 60 ] && fail "the API did not become ready"
  sleep 2
done

echo "The web app is served, and a client-side route falls back to index.html"
curl -fsS "$BASE_URL/" | grep -q 'id="root"' || fail "index.html has no root element"
curl -fsS "$BASE_URL/designer" | grep -q 'id="root"' || fail "/designer does not serve index.html"

echo "The engine answers through the API"
solve=$(curl -fsS -X POST "$BASE_URL/api/v1/analysis/solve" -H 'Content-Type: application/json' \
  -d '{"template":"series-parallel","unknown":"itotal","values":{"vs":12,"r1":4,"r2":6,"r3":12}}')
# 12 V across 4 + (6 || 12) = 8 ohms is 1.5 A.
echo "$solve" | jq -e '.status == "ok" and (.answer.value - 1.5 | fabs) < 1e-9' >/dev/null ||
  fail "unexpected solve result: $solve"

echo "An account can be registered and used (this needs the migrated database)"
email="smoke-$(date +%s)-$RANDOM@example.com"
register=$(curl -fsS -X POST "$BASE_URL/api/v1/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$email\",\"password\":\"smoke-test-password-1\",\"displayName\":\"Smoke\"}")
token=$(echo "$register" | jq -r '.accessToken')
[ -n "$token" ] && [ "$token" != "null" ] || fail "no access token in: $register"
me=$(curl -fsS "$BASE_URL/api/v1/users/me" -H "Authorization: Bearer $token")
echo "$me" | jq -e --arg email "$email" '.. | objects | select(has("email")) | .email == $email' >/dev/null ||
  fail "/users/me did not return the new account: $me"

echo "A forgotten password can be reset with the mailed link (this needs the mail server)"
MAIL_URL="${MAIL_URL:-http://localhost:8025}"
new_password="smoke-reset-password-2"
curl -fsS -X POST "$BASE_URL/api/v1/auth/forgot-password" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$email\"}" >/dev/null || fail "forgot-password failed"
message_id=""
for attempt in $(seq 1 30); do
  message_id=$(curl -fsS "$MAIL_URL/api/v1/messages" |
    jq -r --arg email "$email" '[.messages[] | select(.Subject | test("Reset")) | select(any(.To[]; .Address == $email))][0].ID // empty')
  [ -n "$message_id" ] && break
  sleep 1
done
[ -n "$message_id" ] || fail "no reset mail arrived in the mail server"
reset_token=$(curl -fsS "$MAIL_URL/api/v1/message/$message_id" | jq -r '.Text' | grep -o 'token=[A-Za-z0-9_-]*' | head -n 1 | cut -d= -f2)
[ -n "$reset_token" ] || fail "no link in the reset mail"
curl -fsS -X POST "$BASE_URL/api/v1/auth/reset-password" -H 'Content-Type: application/json' \
  -d "{\"token\":\"$reset_token\",\"password\":\"$new_password\"}" >/dev/null || fail "reset-password failed"
relogin=$(curl -fsS -X POST "$BASE_URL/api/v1/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$email\",\"password\":\"$new_password\"}")
echo "$relogin" | jq -e '.accessToken | length > 20' >/dev/null || fail "cannot sign in with the new password: $relogin"
if curl -fsS -X POST "$BASE_URL/api/v1/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$email\",\"password\":\"smoke-test-password-1\"}" >/dev/null 2>&1; then
  fail "the old password still works after a reset"
fi

echo "Security headers are set on the app and on its assets"
asset=$(curl -fsS "$BASE_URL/" | grep -o '/assets/[^"]*\.js' | head -n 1)
[ -n "$asset" ] || fail "index.html references no script under /assets"
for path in / /designer "$asset"; do
  headers=$(curl -fsS -D - -o /dev/null "$BASE_URL$path")
  for header in content-security-policy x-content-type-options x-frame-options referrer-policy; do
    echo "$headers" | grep -qi "^$header:" || fail "$path has no $header header"
  done
done

echo "SMOKE OK"
