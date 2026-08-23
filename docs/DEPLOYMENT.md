# Production deployment

Target: a single Ubuntu VPS running everything behind Caddy. That is genuinely enough for
a group of friends, and it keeps the moving parts countable.

---

## Server sizing

Media is the cost. The app server is nearly idle by comparison.

| Room size | vCPU | RAM | Uplink | Notes |
| --- | --- | --- | --- | --- |
| 2–5, one 1080p60 share | 2 | 4 GB | 100 Mbps | Comfortable |
| 5–10, two 1440p60 shares | 4 | 8 GB | 500 Mbps | Recommended baseline |
| 10–20, several shares | 8 | 16 GB | 1 Gbps | Watch egress billing |

**Bandwidth is the real constraint, and an SFU multiplies it.** One person sharing at
25 Mbps to eight viewers is 25 Mbps in and up to 200 Mbps out. Work out your worst case
before choosing a host — a cheap VPS with metered egress will surprise you.

CPU on the server is modest: an SFU forwards packets, it does not transcode. Encoding
happens on each participant's machine.

Disk: 20 GB is plenty. PostgreSQL holds text.

---

## Firewall

```bash
ufw allow 22/tcp        # SSH
ufw allow 80/tcp        # HTTP — Caddy uses it for ACME challenges and redirects
ufw allow 443/tcp       # HTTPS — app + LiveKit signalling
ufw allow 7881/tcp      # WebRTC over TCP (fallback for UDP-blocked networks)
ufw allow 7882/udp      # WebRTC over UDP (primary media path)
ufw enable
```

Add `3478/udp`, `3478/tcp`, `5349/tcp` and the relay range only if you run coturn —
see [TURN.md](TURN.md).

### 7881 and 7882 must NOT go through the reverse proxy

This is the single most common self-hosting mistake. Media is end-to-server WebRTC and
bypasses HTTP entirely. Proxying it adds a hop, breaks ICE, and destroys the latency the
whole architecture exists to protect. Caddy fronts only:

- the Next.js app, and
- the LiveKit **signalling** endpoint (an HTTP upgrade to WebSocket on 7880).

Everything else talks to LiveKit directly on 7881/7882.

---

## Kernel tuning

LiveKit warns about this on start-up, and it is worth doing — the default receive buffer
causes packet loss under load that looks exactly like a bad network.

```bash
cat <<'EOF' | sudo tee /etc/sysctl.d/99-livekit.conf
net.core.rmem_max = 16777216
net.core.wmem_max = 16777216
net.core.rmem_default = 1048576
net.core.wmem_default = 1048576
net.ipv4.udp_mem = 65536 131072 262144
EOF
sudo sysctl --system
```

---

## Steps

### 1. Docker and the repository

```bash
sudo apt update && sudo apt install -y docker.io docker-compose-plugin git
sudo usermod -aG docker "$USER" && newgrp docker

git clone <your-fork> /opt/gameroom && cd /opt/gameroom
```

### 2. Secrets

```bash
cp .env.example .env
chmod 600 .env
```

Generate real values:

```bash
echo "AUTH_SECRET=$(openssl rand -base64 48)"
echo "LIVEKIT_API_SECRET=$(openssl rand -hex 32)"
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
echo "REDIS_PASSWORD=$(openssl rand -hex 24)"
```

Then set the production-specific values:

```ini
NODE_ENV=production
NEXT_PUBLIC_APP_URL=https://yourdomain.com
LIVEKIT_URL=wss://livekit.yourdomain.com
LIVEKIT_INTERNAL_URL=http://livekit:7880
TRUST_PROXY=true
LOG_LEVEL=info
RATE_LIMIT_DISABLED=false
```

`NEXT_PUBLIC_APP_URL` **must** be `https://`. Screen capture and `getUserMedia` only work
in a secure context, and the app keys cookie `Secure` off this value.

`TRUST_PROXY=true` is what makes per-IP rate limiting real. Set it **only** because Caddy
sits in front and rewrites `X-Forwarded-For` — enabling it on a directly-exposed app lets
anyone spoof the header and bypass every IP-keyed limit.

### 3. LiveKit config

```bash
cp infra/livekit/livekit.prod.yaml infra/livekit/livekit.yaml
```

Edit it:

- `use_external_ip: true` — LiveKit discovers and advertises the VPS's public address. On
  a multi-homed host where discovery picks wrong, pin `node_ip: <public IP>` instead.
- **Delete the `node_ip: 127.0.0.1` line** if you copied the dev config. Loopback means
  "this machine" to every client, and nobody will connect.
- `webhook.urls` → `https://yourdomain.com/api/livekit/webhook`.
- `webhook.api_key` must be the key **name** from `LIVEKIT_KEYS` (default `devkey`), not
  the secret. Remember: **LiveKit does not expand `${ENV_VAR}` in this file.**

### 4. Caddy

```bash
cp infra/caddy/Caddyfile /opt/gameroom/Caddyfile
```

Replace `yourdomain.com` and the ACME email. Point DNS at the VPS:

```
A  yourdomain.com          -> <VPS IP>
A  livekit.yourdomain.com  -> <VPS IP>
A  turn.yourdomain.com     -> <VPS IP>   (only if running coturn)
```

Add Caddy to compose:

```yaml
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports: ['80:80', '443:443', '443:443/udp']
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
    depends_on: [app, livekit]

volumes:
  caddy-data:
  caddy-config:
```

Then remove the `ports:` block from the `app` service — it should only be reachable
through Caddy, not directly on 3000.

### 5. Start

```bash
docker compose --profile app up -d --build
docker compose logs -f app
```

The entrypoint applies migrations before serving. `migrate deploy` is idempotent and
safe to re-run, so restarts and replicas are harmless.

### 6. Verify

```bash
curl -s https://yourdomain.com/api/health | jq
# {"status":"ok","checks":{"database":"ok","redis":"ok"}}

node scripts/smoke-test.mjs https://yourdomain.com
```

The smoke test exercises the full flow including a real LiveKit handshake. If it passes,
the deployment is sound. Then do a manual two-browser check —
[WEBRTC_TEST_PLAN.md](WEBRTC_TEST_PLAN.md).

---

## Operations

### Updating

```bash
cd /opt/gameroom
git pull
docker compose --profile app up -d --build
```

Zero-downtime is not attempted at this scale. Migrations run on start; participants in a
call are unaffected by an app restart, because media is already browser ↔ SFU.

### Backups

Only PostgreSQL matters. Redis holds nothing durable.

```bash
docker compose exec -T postgres pg_dump -U gameroom gameroom | gzip > backup-$(date +%F).sql.gz
```

Restore:

```bash
gunzip -c backup-2026-01-01.sql.gz | docker compose exec -T postgres psql -U gameroom gameroom
```

### Housekeeping

`pruneSessions()` in `src/server/auth/session.ts` deletes expired and long-revoked rows.
Expired sessions are already refused at validation time, so this is tidiness rather than a
security control. Wire it to a cron if the table grows.

### Logs

```bash
docker compose logs -f app       # newline-delimited JSON
docker compose logs -f livekit
```

Set `LOG_PRETTY=true` for human-readable output while debugging. Ship the JSON to
Loki/Vector/CloudWatch in a real deployment.

---

## Scaling beyond one box

In rough order of usefulness:

1. **Bigger uplink first.** Bandwidth binds long before CPU.
2. **Split LiveKit onto its own host.** Media and application have completely different
   resource profiles. Point `LIVEKIT_URL` and `LIVEKIT_INTERNAL_URL` at it.
3. **Multiple LiveKit nodes** need the shared Redis in `livekit.yaml` — that block exists
   solely for multi-node routing and is commented out for single-node deployments.
4. **Multiple app instances** behind Caddy work as-is: sessions are in PostgreSQL and rate
   limits in Redis, so nothing is held in process memory that matters.

---

## Hardening checklist

- [ ] `AUTH_SECRET`, `LIVEKIT_API_SECRET`, database and Redis passwords are freshly generated
- [ ] `.env` is `chmod 600` and not in git
- [ ] `NEXT_PUBLIC_APP_URL` is `https://`
- [ ] `TRUST_PROXY=true`, and Caddy is the only path to the app
- [ ] `RATE_LIMIT_DISABLED` is unset (production ignores it anyway, and logs a warning)
- [ ] `app` has no published port; only Caddy does
- [ ] PostgreSQL and Redis ports are not published to the internet
- [ ] `livekit.yaml` has no `node_ip: 127.0.0.1` left over from development
- [ ] `ufw` is enabled with the ports above
- [ ] Automated `pg_dump` with the restore path actually tested
