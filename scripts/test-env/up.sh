#!/usr/bin/env bash
# Build, start and seed the internal test environment on this machine.
#
#   scripts/test-env/up.sh            # build what changed, start everything, seed the demo firm
#   scripts/test-env/up.sh --no-build # start with the images already built
#   scripts/test-env/down.sh          # stop (add --wipe to delete all data)
#
# Needs: Docker with Compose v2, Java 21, Go 1.23, Node 20+ with pnpm. About 8 GB of free memory.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
envfile=infra/test-env/.env
compose=(docker compose --env-file "$envfile" -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.test-env.yml)

# 40 random letters and digits. Reads a fixed number of bytes first: piping endless /dev/urandom
# into `head` ends `tr` with SIGPIPE, which `set -o pipefail` turns into a failed first run.
random_secret() {
  head -c 1024 /dev/urandom | LC_ALL=C tr -dc 'A-Za-z0-9' | cut -c1-40
}

if [[ ! -f "$envfile" ]]; then
  echo "▶ First run: writing $envfile with random secrets"
  # Each CHANGE_ME gets its own value. Plain bash, so it works with macOS and GNU tools alike.
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" == *=CHANGE_ME ]] && line="${line%CHANGE_ME}$(random_secret)"
    printf '%s\n' "$line"
  done < infra/test-env/env.example > "$envfile"
  chmod 600 "$envfile"
fi
# Settings added after the first run (IATS-226) get their own random value.
if ! grep -q '^JOBOCATE_PORTAL_TOKEN=' "$envfile"; then
  echo "JOBOCATE_PORTAL_TOKEN=$(random_secret)" >> "$envfile"
fi

if [[ "${1:-}" != "--no-build" ]]; then
  echo "▶ Building service jars"
  ./gradlew bootJar --max-workers=2 -q
  echo "▶ Building the search gateway"
  (cd services-go/search-gateway && CGO_ENABLED=0 GOOS=linux go build -trimpath -o bin/search-gateway ./cmd/search-gateway)
  echo "▶ Building images"
  "${compose[@]}" build
fi

echo "▶ Starting"
# After a Docker restart, Postgres can report healthy late and compose leaves Keycloak "not started"
# without failing. Run up again until every container starts.
for attempt in 1 2 3; do
  "${compose[@]}" up -d --remove-orphans && break
  echo "  some containers did not start (attempt $attempt); trying again"
  sleep 10
done

echo "▶ Waiting for the services to answer"
for port in 8081 8082 8083 8084 8085 8086 8090; do
  for _ in $(seq 1 90); do
    curl -fsS "http://127.0.0.1:$port/actuator/health" >/dev/null 2>&1 && break
    sleep 2
  done
  curl -fsS "http://127.0.0.1:$port/actuator/health" >/dev/null 2>&1 || { echo "service on $port did not start; see: ${compose[*]} logs"; exit 1; }
done

for _ in $(seq 1 90); do
  curl -fsS "http://127.0.0.1:8180/realms/insyght" >/dev/null 2>&1 && break
  sleep 2
done
curl -fsS "http://127.0.0.1:8180/realms/insyght" >/dev/null 2>&1 || { echo "Keycloak did not start; see: ${compose[*]} logs keycloak"; exit 1; }

echo "▶ Seeding the demo firm"
set -a; source "$envfile"; set +a
node scripts/test-env/seed.mjs

cat <<MSG

Ready.
  Recruiter app:  $PUBLIC_RECRUITER_URL
  Apply page:     $PUBLIC_PORTAL_URL/apply/<job id>   (links are on each job in the recruiter app)
  Keycloak admin: $PUBLIC_KEYCLOAK_URL  (user $KEYCLOAK_ADMIN, password in $envfile)
  Tester sign-ins are listed above; their password is TESTER_PASSWORD in $envfile.
MSG
