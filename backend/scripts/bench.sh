#!/usr/bin/env bash
# Load-tests the hot endpoints of a running API filled with demo data.
#
#   npm run build && npm run seed:demo -- --patients 5000 --appointments 100000
#   npm run start:prod &          # NODE_ENV=production-like settings, THROTTLE_ENABLED=false
#   scripts/bench.sh              # BASE_URL, DURATION and CONNECTIONS can be overridden
#
# Record the numbers in docs/performance.md together with the MongoDB version and machine.
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000/api/v1}"
DURATION="${DURATION:-15}"
CONNECTIONS="${CONNECTIONS:-20}"
PASSWORD="${PASSWORD:-Demo12345}"

login() {
  curl -fsS -X POST "$BASE_URL/auth/login" -H 'content-type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$PASSWORD\"}" |
    node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(JSON.parse(s).accessToken))"
}

PATIENT_TOKEN="$(login patient1@demo.local)"
DOCTOR_TOKEN="$(login doctor1@demo.local)"
TODAY="$(date -u +%F)"
TOMORROW="$(date -u -d '+1 day' +%F 2>/dev/null || date -u -v+1d +%F)"
DOCTOR_ID="$(curl -fsS "$BASE_URL/doctors?limit=1" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(JSON.parse(s).data[0].id))")"

run() {
  local name="$1"; shift
  echo
  echo "── $name"
  npx --yes autocannon@8 -c "$CONNECTIONS" -d "$DURATION" "$@"
}

run "Doctor directory (public)" "$BASE_URL/doctors?limit=20"
run "Day slots (public)" "$BASE_URL/doctors/$DOCTOR_ID/slots?date=$TOMORROW"
run "Patient: my appointments" -H "Authorization=Bearer $PATIENT_TOKEN" "$BASE_URL/appointments?limit=20&order=desc"
run "Patient: my history" -H "Authorization=Bearer $PATIENT_TOKEN" "$BASE_URL/patients/me/history?limit=10"
run "Doctor: day view" -H "Authorization=Bearer $DOCTOR_TOKEN" "$BASE_URL/appointments?from=${TODAY}T00:00:00Z&to=${TOMORROW}T00:00:00Z"
