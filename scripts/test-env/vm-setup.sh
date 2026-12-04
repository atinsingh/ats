#!/usr/bin/env bash
# One-time setup of the shared internal test environment on a fresh Ubuntu 24.04 VM
# (about 4 vCPU / 16 GB, in a Canadian region). Run as a sudo-capable user:
#
#   curl -fsSL https://raw.githubusercontent.com/atinsingh/ats/<branch>/scripts/test-env/vm-setup.sh -o vm-setup.sh
#   bash vm-setup.sh <recruiter host> <apply host> <sign-in host> [branch]
#
# e.g. bash vm-setup.sh app.test.insyght.ai apply.test.insyght.ai login.test.insyght.ai
# Point all three DNS names (A records) at this VM first. Only ports 22, 80 and 443 are opened.
set -euo pipefail
[[ $# -ge 3 ]] || { echo "usage: $0 <recruiter host> <apply host> <sign-in host> [branch]"; exit 1; }
RECRUITER_HOST=$1 PORTAL_HOST=$2 KEYCLOAK_HOST=$3 BRANCH=${4:-main}

echo "▶ Packages: Docker, Java 21, Go, Node 20 + pnpm, Caddy, firewall"
sudo apt-get update -q
sudo apt-get install -yq ca-certificates curl git ufw openjdk-21-jdk-headless debian-keyring debian-archive-keyring apt-transport-https
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt-get install -yq nodejs
sudo corepack enable && corepack prepare pnpm@9.15.0 --activate
curl -fsSL https://go.dev/dl/go1.23.4.linux-amd64.tar.gz | sudo tar -C /usr/local -xz
export PATH=$PATH:/usr/local/go/bin
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update -q && sudo apt-get install -yq caddy

echo "▶ Firewall: SSH, HTTP, HTTPS only"
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw --force enable
# Docker publishes ports around ufw; every service in the compose files binds to 127.0.0.1 only.

echo "▶ Code"
[[ -d ats ]] || git clone https://github.com/atinsingh/ats.git
cd ats && git fetch origin "$BRANCH" && git checkout -B "$BRANCH" "origin/$BRANCH"
git config core.hooksPath .githooks

echo "▶ Settings"
envfile=infra/test-env/.env
if [[ ! -f $envfile ]]; then
  cp infra/test-env/env.example $envfile
  while grep -q CHANGE_ME $envfile; do
    sed -i "0,/CHANGE_ME/s//$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 40)/" $envfile
  done
  chmod 600 $envfile
fi
# Settings added after the first run (IATS-226) get their own random value.
if ! grep -q '^JOBOCATE_PORTAL_TOKEN=' $envfile; then
  echo "JOBOCATE_PORTAL_TOKEN=$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 40)" >> $envfile
fi
sed -i "s|^PUBLIC_RECRUITER_URL=.*|PUBLIC_RECRUITER_URL=https://$RECRUITER_HOST|; \
        s|^PUBLIC_PORTAL_URL=.*|PUBLIC_PORTAL_URL=https://$PORTAL_HOST|; \
        s|^PUBLIC_KEYCLOAK_URL=.*|PUBLIC_KEYCLOAK_URL=https://$KEYCLOAK_HOST|; \
        s|^JOBOCATE_ENVIRONMENT=.*|JOBOCATE_ENVIRONMENT=internal-test|" $envfile

echo "▶ HTTPS"
sudo install -m 644 infra/test-env/Caddyfile /etc/caddy/Caddyfile
printf 'RECRUITER_HOST=%s\nPORTAL_HOST=%s\nKEYCLOAK_HOST=%s\n' "$RECRUITER_HOST" "$PORTAL_HOST" "$KEYCLOAK_HOST" | sudo tee /etc/default/caddy >/dev/null
sudo mkdir -p /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/default/caddy\n' | sudo tee /etc/systemd/system/caddy.service.d/env.conf >/dev/null
sudo systemctl daemon-reload && sudo systemctl restart caddy

echo "▶ Build, start and seed (first run takes 10-15 minutes)"
sg docker -c "scripts/test-env/up.sh"

echo
echo "Done. Testers open https://$RECRUITER_HOST. Keycloak admin: ssh -L 8180:127.0.0.1:8180 <vm>, then http://localhost:8180/admin"
echo "Secrets and the tester password are in $(pwd)/$envfile"
