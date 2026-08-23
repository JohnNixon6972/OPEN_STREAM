# TURN / STUN

## Do you actually need it?

Not always — which is worth establishing before spending bandwidth on it.

WebRTC tries, in order: a direct connection, a connection through NAT using STUN-discovered
addresses, and finally a relay through TURN. LiveKit is a server with a public address, so
for most participants step two succeeds and TURN is never touched.

TURN earns its place for the **roughly 8–15% of real-world users** behind symmetric NAT,
a corporate firewall, or mobile carrier CGNAT. For them, ICE finds no working candidate
pair and the call simply never connects. No amount of retrying helps.

| Situation | TURN needed? |
| --- | --- |
| Everyone on your own LAN | No |
| Home broadband, LiveKit on a public VPS | Almost never |
| Someone on corporate or university wifi | Often |
| Someone on mobile data (CGNAT) | Often |
| A network that blocks UDP entirely | LiveKit's TCP fallback (7881) usually suffices |

**Try TCP fallback first.** LiveKit already listens on TCP 7881, and a UDP-blocked network
is a much more common problem than symmetric NAT. If someone cannot connect, confirm 7881
is open before reaching for coturn — relayed media costs you double bandwidth for every
byte, since it arrives and leaves your server.

---

## Local development

```bash
docker compose --profile turn up -d
```

coturn is behind a compose profile so it does not start by default: on one machine, or one
LAN, it is pure overhead.

---

## Production

### 1. DNS and firewall

```
A  turn.yourdomain.com -> <VPS IP>
```

```bash
ufw allow 3478/udp      # TURN/STUN
ufw allow 3478/tcp      # TURN over TCP
ufw allow 5349/tcp      # TURN over TLS
ufw allow 49160:49200/udp   # relay range — keep it small and match turnserver.conf
```

### 2. Credentials

In `.env`:

```ini
TURN_REALM=turn.yourdomain.com
TURN_USERNAME=gameroom
TURN_PASSWORD=<openssl rand -hex 24>
TURN_SERVER_URL=turn:turn.yourdomain.com:3478
```

### 3. Host networking

On Linux, give coturn the host network. A relay behind Docker's NAT has to guess its own
address, and it usually guesses wrong:

```yaml
  coturn:
    image: coturn/coturn:4.7
    network_mode: host
    restart: unless-stopped
    command:
      - -c
      - /etc/coturn/turnserver.conf
      - --realm=${TURN_REALM}
      - --user=${TURN_USERNAME}:${TURN_PASSWORD}
      - --external-ip=<VPS PUBLIC IP>
      - --min-port=49160
      - --max-port=49200
    volumes:
      - ./infra/coturn/turnserver.conf:/etc/coturn/turnserver.conf:ro
```

`--external-ip` is not optional in production. Without it coturn advertises whatever
address it sees locally, and clients send relayed traffic into the void.

### 4. Tell LiveKit about it

Add to `infra/livekit/livekit.yaml` — literal values only, LiveKit does not expand
environment variables:

```yaml
turn_servers:
  - host: turn.yourdomain.com
    port: 3478
    protocol: udp
    username: gameroom
    credential: <the same password>
  - host: turn.yourdomain.com
    port: 5349
    protocol: tls
    username: gameroom
    credential: <the same password>
```

LiveKit hands these to every client in its ICE server list during signalling. This is the
recommended path, and it means the file itself becomes a secret — keep it out of git and
mount it `0600`.

> The app also supports `TURN_SERVER_URL` / `TURN_USERNAME` / `TURN_PASSWORD` in `.env`,
> which the token endpoint returns to the client. Use it only if you need to rotate TURN
> credentials without restarting the SFU. When those are unset the client leaves LiveKit's
> own ICE list alone — which matters, because overriding `rtcConfig.iceServers` *replaces*
> LiveKit's servers rather than adding to them, and is a classic way to break connectivity
> for everyone in order to fix it for one person.

### 5. TURN over TLS

Networks that permit only "HTTPS-looking" traffic need `turns:` on 5349. Reuse the
certificate Caddy already obtained for `turn.yourdomain.com`:

```bash
CADDY_DATA=/var/lib/docker/volumes/gameroom_caddy-data/_data
CERT_DIR="$CADDY_DATA/caddy/certificates/acme-v02.api.letsencrypt.org-directory/turn.yourdomain.com"

sudo mkdir -p /opt/gameroom/certs
sudo cp "$CERT_DIR/turn.yourdomain.com.crt" /opt/gameroom/certs/turn.pem
sudo cp "$CERT_DIR/turn.yourdomain.com.key" /opt/gameroom/certs/turn-key.pem
sudo chown 1000:1000 /opt/gameroom/certs/*
```

Uncomment `cert` and `pkey` in `infra/coturn/turnserver.conf` and mount `./certs`.
Certificates renew every ~60 days, so script the copy and restart coturn afterwards.

---

## Verifying

### Is coturn reachable?

```bash
sudo apt install -y coturn   # provides turnutils_uclient
turnutils_uclient -v -u gameroom -w <password> turn.yourdomain.com
```

### Does the browser use it?

Trickle ICE — <https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/> —
enter your TURN URL and credentials. You want at least one candidate of type `relay`. If
only `host` and `srflx` appear, TURN is not working.

### Is it being used in a real call?

Open the developer panel (`Ctrl/⌘ + Shift + D`) during a call, or `chrome://webrtc-internals`
and look at the selected candidate pair. `relay` on either end means TURN is carrying the
media.

To *force* relay while testing, add `iceTransportPolicy: 'relay'` to the `rtcConfig` passed
to `room.connect()` in `src/media/room-context.tsx`. Remove it afterwards — it makes every
call relay, which is exactly what you spent this effort avoiding.

---

## Security notes

`infra/coturn/turnserver.conf` ships with the hardening that matters:

- **`denied-peer-ip` covers every private range.** Without it your TURN server will happily
  relay traffic into your own internal network — an open proxy pointed at your
  infrastructure. This is the single most important line in the file.
- **`lt-cred-mech`** requires credentials. Never run an open relay; it will be found and
  abused within days.
- **`user-quota` / `total-quota`** cap what one client and the server can consume.
- **`no-tlsv1` / `no-tlsv1_1`** drop the obsolete crypto TURN used to permit.

Rotate `TURN_PASSWORD` periodically. Since it lives in `livekit.yaml`, rotation means
editing that file and restarting both services.
