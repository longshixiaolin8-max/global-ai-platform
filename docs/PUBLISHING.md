# Publishing on the internet

**Nothing is published yet.** This page is the plan for the day the owner decides to. Publishing needs the owner's approval, a computer that
stays on, a domain name (both usually cost money) and the open points at the end.

The app listens only on its own computer. A reverse proxy in front of it adds HTTPS. [Caddy](https://caddyserver.com) is free and gets the certificate by itself.

## 1. The app
Start it with your address:

```bash
PUBLIC_ORIGIN=https://ai.example.com node server/main.mjs
```

This makes the sign-in cookie HTTPS-only and lets the app see each visitor's own address, so that one person guessing passwords does not lock out everybody.

## 2. The proxy
Put this in the `Caddyfile`, with your address:

```caddyfile
ai.example.com {
	header Strict-Transport-Security "max-age=31536000"
	request_body {
		max_size 25MB
	}
	reverse_proxy 127.0.0.1:3000 {
		flush_interval -1
	}
}
```

Another proxy works too, if it keeps the `Host` header, adds the visitor's address at the **end** of `X-Forwarded-For`, and does not collect
answers before passing them on. With nginx: `proxy_set_header Host $host;`, `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` and `proxy_buffering off;`.
If a service such as a CDN stands in front of your proxy, the address at the end is that service's, and all visitors share one limit again.

## 3. Backups
Run this every day, for example with cron, and keep copies on another computer:

```bash
node server/operator.mjs backup backups/$(date +%F).sqlite
```

Try once to open a copy. A backup that was never opened is only a hope.

## Checked
`node server/e2e/proxy.mjs <path to caddy>` runs the block above with Caddy 2.6 on one computer: HTTPS, the cookie, answers that arrive bit
by bit, stopping, and the sign-in limit. The nginx lines were not tried, nor was a real domain or a real certificate.

## Open before a launch
- Owner's decision, hosting and domain.
- Terms, privacy policy, refunds and tax for the countries served.
- Email verification: today anybody can sign up with an address that is not theirs.
- An independent security review and a load test. One computer answers only a few people at the same time with a local model.
