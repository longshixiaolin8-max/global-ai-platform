#!/bin/bash
# Installs the service on a fresh Ubuntu 24.04 server (x86 or ARM), or updates it. Run it in a copy of the repository:
#   sudo bash deploy/install.sh ai.your-domain.com
# It can be run again at any time: settings, keys and data are never overwritten.
set -euo pipefail
umask 022
address=${1:-}
[ "$(id -u)" = 0 ] || { echo "Use sudo."; exit 1; }
[[ "$address" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || { echo "Give the address, for example: sudo bash deploy/install.sh ai.your-domain.com"; exit 1; }
here=$(cd "$(dirname "$0")/.." && pwd)
export DEBIAN_FRONTEND=noninteractive
case $(uname -m) in x86_64) cpu=x64;; aarch64) cpu=arm64;; *) echo "This processor is not supported."; exit 1;; esac

echo "1. Programs"
apt-get update -q >/dev/null
apt-get install -qy caddy curl xz-utils ca-certificates >/dev/null
id global-ai >/dev/null 2>&1 || useradd --system --home-dir /var/lib/global-ai --shell /usr/sbin/nologin global-ai
if ! /opt/global-ai/node/bin/node -e 'const [a, b] = process.versions.node.split("."); process.exit(a == 22 && b >= 16 ? 0 : 1)' 2>/dev/null; then
  work=$(mktemp -d)
  curl -fsS https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt -o "$work/sums"
  name=$(grep -o "node-v22[0-9.]*-linux-$cpu.tar.xz" "$work/sums" | head -1)
  curl -fsS "https://nodejs.org/dist/latest-v22.x/$name" -o "$work/$name"
  (cd "$work" && grep " $name\$" sums | sha256sum -c --quiet)
  mkdir -p /opt/global-ai
  tar -xJf "$work/$name" --no-same-owner -C /opt/global-ai
  ln -sfn "/opt/global-ai/${name%.tar.xz}" /opt/global-ai/node
  rm -r "$work"
fi
export PATH=/opt/global-ai/node/bin:$PATH

echo "2. The app"
version=$(node -p 'require(process.argv[1]).version' "$here/package.json")-$(date -u +%Y%m%d%H%M%S)
new=/opt/global-ai/releases/$version
mkdir -p "$new"
cp -r "$here"/{server,src,package.json,package-lock.json} "$new"/
(cd "$new" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --silent)
chmod -R a+rX "$new"

echo "3. Settings"
install -d -m 755 /etc/global-ai
if [ ! -e /etc/global-ai/settings.json ]; then
  install -m 640 -g global-ai "$here/docs/paid-config.example.json" /etc/global-ai/settings.json
fi
if [ ! -e /etc/global-ai/keys.env ]; then
  (umask 077; sed "s|^PUBLIC_ORIGIN=.*|PUBLIC_ORIGIN=https://$address|" "$here/deploy/keys.env" > /etc/global-ai/keys.env)
fi
site=$(sed -n '/^```caddyfile$/,/^```$/p' "$here/docs/PUBLISHING.md" | sed '1d;$d' | sed "s/^ai\.example\.com/$address/")
[ -n "$site" ] || { echo "The block for Caddy is missing in docs/PUBLISHING.md"; exit 1; }
# Other sites on this server stay as they are.
mkdir -p /etc/caddy/sites
printf '%s\n' "$site" > /etc/caddy/sites/global-ai.caddy
if ! grep -qF 'import /etc/caddy/sites/*.caddy' /etc/caddy/Caddyfile 2>/dev/null; then
  # The page that Caddy shows after its installation listens to every address and is not needed.
  if [ -e /etc/caddy/Caddyfile ]; then cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.before-global-ai"; fi
  if grep -q 'root \* /usr/share/caddy' /etc/caddy/Caddyfile 2>/dev/null; then : > /etc/caddy/Caddyfile; fi
  echo 'import /etc/caddy/sites/*.caddy' >> /etc/caddy/Caddyfile
fi
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || { echo "Caddy does not accept /etc/caddy/Caddyfile"; exit 1; }

echo "4. Start"
data=/var/lib/global-ai/platform.sqlite
empty='^(PAID_AI_KEY|STRIPE_WEBHOOK_SECRET)=$'
if [ -e "$data" ]; then
  # An update first has to work with a copy of the data. The copy has no keys and no settings, so nothing can be paid or sent by it.
  copy=$(mktemp -d); chown global-ai "$copy"
  runuser -u global-ai -- env DATABASE_PATH=$data /opt/global-ai/node/bin/node --disable-warning=ExperimentalWarning /opt/global-ai/current/server/operator.mjs backup "$copy/copy.sqlite"
  (cd "$new" && exec runuser -u global-ai -- env PORT=3999 DATABASE_PATH="$copy/copy.sqlite" LOCAL_AI_URL=http://127.0.0.1:9 /opt/global-ai/node/bin/node --disable-warning=ExperimentalWarning server/main.mjs) >"$copy/said" 2>&1 &
  trial=$!; works=no
  for _ in $(seq 60); do curl -fs http://127.0.0.1:3999/healthz >/dev/null && { works=yes; break; }; kill -0 $trial 2>/dev/null || break; sleep 0.5; done
  kill $trial 2>/dev/null || true; wait $trial 2>/dev/null || true
  # The real settings and keys are only read, nothing is started with them.
  if [ $works = yes ] && ! grep -Eq "$empty" /etc/global-ai/keys.env; then
    (set -a; . /etc/global-ai/keys.env; set +a; cd "$new"; runuser -u global-ai -- env DATABASE_PATH="$copy/copy.sqlite" PAID_CONFIG=/etc/global-ai/settings.json /opt/global-ai/node/bin/node --disable-warning=ExperimentalWarning server/operator.mjs ready) >"$copy/said" 2>&1 || true
    grep -q '^ok .*accepts the settings' "$copy/said" || works=no
  fi
  if [ $works = no ]; then echo "The new version does not start with your data and settings. Nothing was changed; the old version goes on. The reason:"; { grep "accepts the settings" "$copy/said" || tail -n 15 "$copy/said"; }; rm -r "$copy" "$new"; exit 1; fi
  mkdir -p /var/lib/global-ai/backups; mv "$copy/copy.sqlite" "/var/lib/global-ai/backups/before-$version.sqlite"; rm -r "$copy"
  chown -R global-ai: /var/lib/global-ai/backups; chmod 700 /var/lib/global-ai/backups
fi
install -m 755 "$here/deploy/global-ai" /usr/local/bin/global-ai
install -m 644 "$here"/deploy/global-ai{.service,-daily.service,-daily.timer} /etc/systemd/system/
ln -sfn "$new" /opt/global-ai/current
systemctl daemon-reload
systemctl enable -q global-ai global-ai-daily.timer
systemctl reload-or-restart caddy
if grep -Eq "$empty" /etc/global-ai/keys.env; then
  echo "
Installed, but not started: the keys are missing.
  1. Fill in /etc/global-ai/keys.env and /etc/global-ai/settings.json (docs/LAUNCH.md)
  2. sudo systemctl start global-ai global-ai-daily.timer
  3. sudo global-ai ready"
  exit 0
fi
systemctl restart global-ai
systemctl start global-ai-daily.timer
for _ in $(seq 40); do curl -fs -H "Host: $address" http://127.0.0.1:3000/healthz >/dev/null && { echo "Running at https://$address. See what is still missing with: sudo global-ai ready"; ls -dt /opt/global-ai/releases/* | tail -n +4 | xargs -r rm -r; exit 0; }; sleep 0.5; done
echo "The service did not start. The reason:"; journalctl -u global-ai -n 20 --no-pager; exit 1
