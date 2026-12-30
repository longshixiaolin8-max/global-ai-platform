#!/bin/bash
# Tries the installer on a fresh Ubuntu 24.04 with systemd in a container of this computer: install, update, a broken update, backup, crash, restart, restore.
# Needs Docker and the internet. No provider is called and no letter is sent: all their addresses lead nowhere. Usage: bash deploy/try.sh
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd); box=global-ai-try-$$; work=$(mktemp -d); failed=0
trap 'docker rm -f $box >/dev/null 2>&1; rm -r "$work"' EXIT
certificates=${NODE_EXTRA_CA_CERTS:-/dev/null}; cat "$certificates" > "$work/extra.crt" # of a proxy between here and the internet, if there is one
cat > "$work/Dockerfile" <<'END'
FROM ubuntu:24.04
ARG http_proxy
ARG https_proxy
RUN apt-get update -q && apt-get install -qy systemd systemd-sysv dbus ca-certificates >/dev/null
COPY extra.crt /usr/local/share/ca-certificates/extra.crt
RUN update-ca-certificates >/dev/null 2>&1 || true
CMD ["/sbin/init"]
END
proxy=(--build-arg "http_proxy=${HTTP_PROXY:-}" --build-arg "https_proxy=${HTTPS_PROXY:-}")
docker build -q --network host "${proxy[@]}" -t global-ai-try "$work" >/dev/null
docker run -d --name $box --privileged --cgroupns=private --network host --tmpfs /run --tmpfs /run/lock -v "$here:/repo:ro" -e container=docker global-ai-try >/dev/null
inside() { docker exec -e "http_proxy=${HTTP_PROXY:-}" -e "https_proxy=${HTTPS_PROXY:-}" -e no_proxy=127.0.0.1 -e NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt $box bash -c "$1" 2>&1; }
check() { if [[ "$2" == *"$3"* ]]; then echo "ok - $1"; else echo "NOT ok - $1"; printf '%s\n' "$2" | tail -n 20; failed=1; fi; }
site="curl -s -H 'Host: ai.shop.test' -H 'Origin: https://ai.shop.test'"
healthy="for _ in \$(seq 40); do $site http://127.0.0.1:3000/healthz && break; sleep 0.25; done"
inside 'for _ in $(seq 40); do systemctl is-system-running | grep -Eq "running|degraded" && break; sleep 0.25; done' >/dev/null

check 'a fresh server: installed, waits for the keys' "$(inside 'bash /repo/deploy/install.sh ai.shop.test')" 'the keys are missing'
cat > "$work/fill.mjs" <<'END'
import {readFileSync, writeFileSync} from 'node:fs';
const file = '/etc/global-ai/settings.json', c = JSON.parse(readFileSync(file)), pay = 'https://buy.stripe.com/live';
Object.assign(c.service, {operator: 'Shop', email: 'help@shop.test', serverCountry: 'Japan', name: 'Shop AI'}); c.service.providers[0].name = 'Model maker';
c.mail = {url: 'https://127.0.0.1:9/', from: 'Shop <no-reply@shop.test>', perDay: 100}; c.ai.url = 'http://127.0.0.1:9/v1'; c.ai.models.forEach((m, i) => { m.id = `model-${i}`; });
Object.assign(c.billing, {testMode: false, portalLink: 'https://billing.stripe.com/p/login/live'}); for (const p of [c.billing.topUp, ...c.plans.paid]) p.paymentLink = pay;
writeFileSync(file, JSON.stringify(c, null, 1));
END
docker cp -q "$work/fill.mjs" $box:/root/fill.mjs
inside '/opt/global-ai/node/bin/node /root/fill.mjs; sed -i -E "s/^(PAID_AI_KEY|MAIL_KEY|WEB_SEARCH_KEY|IMAGE_AI_KEY)=/&k/;s/^STRIPE_WEBHOOK_SECRET=/&whsec_x/" /etc/global-ai/keys.env; systemctl start global-ai global-ai-daily.timer' >/dev/null
check 'it starts with settings and keys' "$(inside "$healthy")" '{"ok":true}'
check 'the terms are shown' "$(inside "$site http://127.0.0.1:3000/terms/ja")" '<h1>利用規約</h1>'
check 'somebody signs up' "$(inside "$site -D /tmp/h -H 'content-type: application/json' -d '{\"email\":\"a@shop.test\",\"password\":\"correct horse battery\",\"terms\":\"2027-01-31\"}' http://127.0.0.1:3000/api/register")" '{"ok":true}'
cookie='$(grep -i ^set-cookie /tmp/h | sed "s/^[^:]*: //;s/;.*//")'
for f in pdf/$(cd "$here/test/fixtures/pdf" && ls ./*.pdf | head -1) scans/lease-photo.jpg; do
  check "a file is read under the protection of systemd: $(basename "$f")" "$(inside "$site -H \"cookie: $cookie\" --data-binary @/repo/test/fixtures/$f 'http://127.0.0.1:3000/api/files?name=$(basename "$f")'")" '"ok":true'
done
check 'text is recognised in the picture' "$(inside "for _ in \$(seq 60); do $site -H \"cookie: $cookie\" http://127.0.0.1:3000/api/files | grep -o '\"waiting\":0,\"found\":1' && break; sleep 0.5; done")" '"found":1'
check 'ready says what only the operator can know' "$(inside 'global-ai on 20 >/dev/null; systemctl start global-ai-daily; global-ai ready')" '5 of 16 are missing'
check 'the proxy leads to HTTPS' "$(inside "curl -s -o /dev/null -w '%{redirect_url}' -H 'Host: ai.shop.test' http://127.0.0.1/")" 'https://ai.shop.test/'
check 'nobody else on the server can read keys or data' "$(inside 'for f in /etc/global-ai/keys.env /etc/global-ai/settings.json /var/lib/global-ai/platform.sqlite; do runuser -u nobody -- cat $f >/dev/null 2>&1 && n=$((n + 1)); done; echo "${n:-0} files"')" '0 files'
check 'and nobody can change the app' "$(inside 'runuser -u nobody -- touch /opt/global-ai/current/server/x; runuser -u global-ai -- touch /opt/global-ai/current/server/x; ls /opt/global-ai/current/server/x')" 'No such file'

sum=$(inside 'cat /etc/global-ai/* | sha256sum')
check 'an update' "$(inside 'bash /repo/deploy/install.sh ai.shop.test')" 'Running at https://ai.shop.test'
check 'settings and keys stay as they were' "$(inside 'cat /etc/global-ai/* | sha256sum')" "$sum"
now=$(inside 'readlink /opt/global-ai/current')
inside "cp -r /repo /root/bad; cp -r /repo /root/strict; echo \"throw new Error('broken');\" >> /root/bad/server/app.mjs; sed -i \"s/^export const paidOptions = (paid, env) => ({/&...(() => { throw new Error('a setting is missing'); })(),/\" /root/strict/server/settings.mjs" >/dev/null
check 'an update that does not start is refused' "$(inside 'bash /root/bad/deploy/install.sh ai.shop.test')" 'Nothing was changed'
check 'an update that does not take the settings is refused' "$(inside 'bash /root/strict/deploy/install.sh ai.shop.test')" 'a setting is missing'
check 'and the old version goes on' "$(inside 'readlink /opt/global-ai/current')$(inside "$healthy")" "$now{\"ok\":true}"

check 'old backups go, the newest stay' "$(inside 'cd /var/lib/global-ai/backups; cp 2*.sqlite 2020-01-01.sqlite; touch -d "40 days ago" 2020-01-01.sqlite; cd /; systemctl daemon-reload; systemctl start global-ai-daily; ls /var/lib/global-ai/backups | tr "\n" " "')" "$(date -u +%Y-%m-%d).sqlite before-"
inside 'ls /var/lib/global-ai/backups' | grep -q 2020-01-01 && { echo 'NOT ok - the old backup is still there'; failed=1; }
check 'a crash' "$(inside "systemctl kill -s KILL global-ai; sleep 4; $healthy")" '{"ok":true}'
docker restart $box >/dev/null
check 'the server is started again' "$(inside "sleep 2; $healthy")" '{"ok":true}'
check 'a backup is put back' "$(inside "systemctl stop global-ai; rm -f /var/lib/global-ai/platform.sqlite*; install -o global-ai -g global-ai -m 600 /var/lib/global-ai/backups/before-*.sqlite /var/lib/global-ai/platform.sqlite; systemctl start global-ai; $healthy >/dev/null; $site -H 'content-type: application/json' -d '{\"email\":\"a@shop.test\",\"password\":\"correct horse battery\"}' http://127.0.0.1:3000/api/login")" '{"ok":true}'
exit $failed
