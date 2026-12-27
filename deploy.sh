#!/usr/bin/env bash
# Albert AI Pro one-command deployment (Docker Compose + Caddy HTTPS).
set -euo pipefail
cd "$(dirname "$0")"

command -v docker >/dev/null 2>&1 || { echo "Docker is not installed. Run: curl -fsSL https://get.docker.com | sh"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 is required (docker compose)."; exit 1; }

[ -f .env ] || cp .env.compose.example .env
chmod 600 .env

get() { grep -E "^$1=" .env | head -1 | cut -d= -f2- || true; }
set_kv() {
  local esc; esc=$(printf '%s' "$2" | sed -e 's/[\\|&]/\\&/g')
  if grep -qE "^$1=" .env; then sed -i "s|^$1=.*|$1=$esc|" .env; else echo "$1=$2" >> .env; fi
}
bad_chars() { case "$1" in *'$'*|*'"'*|*"'"*|*'`'*|*'\'*) return 0;; *) return 1;; esac; }

[ -n "$(get SESSION_SECRET)" ] || set_kv SESSION_SECRET "$(openssl rand -hex 32)"
[ -n "$(get POSTGRES_PASSWORD)" ] || set_kv POSTGRES_PASSWORD "$(openssl rand -hex 24)"

if [ -z "$(get GEMINI_API_KEY)" ]; then
  read -r -p "Gemini API key: " v; [ -n "$v" ] || { echo "Gemini API key is required."; exit 1; }
  bad_chars "$v" && { echo "Key contains unsupported characters."; exit 1; }
  set_kv GEMINI_API_KEY "$v"
fi
if [ -z "$(get OWNER_EMAIL)" ]; then
  read -r -p "Owner email: " v; [ -n "$v" ] || { echo "Owner email is required."; exit 1; }
  set_kv OWNER_EMAIL "$v"
fi
if [ -z "$(get OWNER_PASSWORD)" ]; then
  read -r -s -p "Owner password (12+ characters, no \$ \" ' \` \\): " v; echo
  [ "${#v}" -ge 12 ] || { echo "Password must be at least 12 characters."; exit 1; }
  bad_chars "$v" && { echo "Password contains unsupported characters."; exit 1; }
  set_kv OWNER_PASSWORD "$v"
fi

site="$(get SITE_ADDRESS)"
if [ -z "$site" ]; then
  detected="$(curl -fsS --max-time 8 https://api.ipify.org 2>/dev/null || true)"
  read -r -p "Domain or server IP [${detected}]: " site
  site="${site:-$detected}"
  [ -n "$site" ] || { echo "Could not detect the server IP. Enter it manually."; exit 1; }
  set_kv SITE_ADDRESS "$site"
fi
set_kv APP_BASE_URL "https://$site"

if [[ "$site" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then
  cat > Caddyfile <<CADDY
{
	default_sni $site
}
https://$site {
	tls internal
	encode gzip
	reverse_proxy app:3000
}
CADDY
  echo "IP mode: HTTPS uses a self-signed certificate. Your browser will show a warning once; choose Advanced > Continue."
else
  cat > Caddyfile <<CADDY
$site {
	encode gzip
	reverse_proxy app:3000
}
CADDY
  echo "Domain mode: Caddy will obtain a free Let's Encrypt certificate (DNS must point to this server; ports 80/443 open)."
fi

docker compose up -d --build

if [ ! -f .owner_created ]; then
  echo "Creating the owner account (waiting for database migration)..."
  out=""
  for _ in $(seq 1 30); do
    if out=$(docker compose exec -T app npm run db:owner 2>&1); then touch .owner_created; echo "Owner account created."; break; fi
    if echo "$out" | grep -qiE "duplicate|already exists|unique"; then touch .owner_created; echo "Owner already exists."; break; fi
    sleep 4
  done
  [ -f .owner_created ] || { echo "Owner creation did not finish. Last output:"; echo "$out"; echo "Check: docker compose logs app"; exit 1; }
fi

# Give the owner's workspace access to reference books, uploads and camera storage.
if [ -z "$(get LEGACY_VAULT_TENANT_ID)" ]; then
  tid="$(docker compose exec -T db psql -U albert -d albert_ai -tAc "SELECT tenant_id FROM users WHERE role='owner' ORDER BY created_at LIMIT 1" | tr -d '[:space:]')"
  [ -n "$tid" ] || { echo "Could not find the owner workspace ID. Check: docker compose logs db"; exit 1; }
  set_kv LEGACY_VAULT_TENANT_ID "$tid"
  docker compose up -d app
fi

echo
echo "Done. Open: https://$site"
echo "Sign in with the owner email and password you entered."
