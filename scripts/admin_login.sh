#!/usr/bin/env bash
set -euo pipefail

EMAIL="${1:-}"

if [ -z "$EMAIL" ]; then
  echo "Usage: ./scripts/admin_login.sh <email>   (password is asked interactively)"
  exit 1
fi

# Password is read from the terminal, so it never lands in shell history or `ps` output.
read -r -s -p "Password: " PASS
echo

# Build JSON safely (handles quotes in email/password) and pass it on stdin.
EMAIL="$EMAIL" PASS="$PASS" python3 -c 'import json,os; print(json.dumps({"email": os.environ["EMAIL"], "password": os.environ["PASS"]}))' \
| curl -sS --globoff \
  -H "Content-Type: application/json" \
  --data-binary @- \
  http://127.0.0.1:1337/admin/login \
| python3 - <<'PY'
import sys, json
j=json.load(sys.stdin)
if j.get("data") and j["data"].get("token"):
    print("OK: admin login token_len=", len(j["data"]["token"]))
else:
    print("ERROR:", j.get("error"))
PY
