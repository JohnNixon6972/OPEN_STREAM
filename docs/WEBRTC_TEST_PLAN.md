# WebRTC test plan

Automated coverage first, because most of this is already checked for you:

```bash
npm test                              # 146 unit tests
npm run test:integration              # 83 tests against real PostgreSQL
node scripts/smoke-test.mjs           # 57 checks: full HTTP flow + LiveKit handshake
node scripts/webrtc-e2e.mjs           # 35 checks: two real browsers, real media
```

`webrtc-e2e.mjs` drives two Chromium instances with synthetic devices and asserts on
decoded frames — that user 2 really is receiving video from user 1's share, not merely
that a `<video>` element exists. On the reference run it decodes **1920×1080 AV1**.

What follows is the manual procedure for everything a headless browser on one machine
cannot cover: real networks, real NAT, real degradation, real permission dialogs.

---

## 1. Two users, same LAN

**Setup.** Machine A runs the stack. In `infra/livekit/livekit.yaml` change
`rtc.node_ip` from `127.0.0.1` to A's LAN address (e.g. `192.168.1.42`), and set
`NEXT_PUBLIC_APP_URL` and `LIVEKIT_URL` to that address too. Restart. Machine B opens
`http://192.168.1.42:3000`.

> `127.0.0.1` means "this machine" to every device on the network. Leaving it is the
> number one reason LAN testing fails.

**Steps.** A registers, creates a room, generates an invite. B opens the link on the other
machine, registers, joins.

**Expect.** Both appear in the sidebar within ~2s. Connection quality reads Excellent.
Audio is audible both ways. RTT in the developer panel is single-digit milliseconds.

---

## 2. Two users, different networks

The important one. Use mobile data tethering, a VPN, or a friend's connection.

**Requires** a public deployment — see [DEPLOYMENT.md](DEPLOYMENT.md).

**Expect.** Connection within a few seconds. RTT is now real (20–80 ms typical). Quality
may start lower and climb as the controller gains confidence.

**If it fails**, work down this list in order:

1. `curl https://yourdomain.com/api/health` — is the app even up?
2. Developer panel → connection state. Stuck at `connecting`? Signalling. Reaches
   `connected` then drops? ICE.
3. Is UDP 7882 actually open? `nc -zvu yourdomain.com 7882`
4. Is TCP 7881 open, for UDP-blocked networks? `nc -zv yourdomain.com 7881`
5. Does `livekit.yaml` still have `node_ip: 127.0.0.1`? That breaks everyone but you.
6. `use_external_ip: true` set, and did LiveKit log the right address on start-up?
7. Only then, TURN — see [TURN.md](TURN.md).

---

## 3. Three or more participants

**Expect.** Everyone hears everyone. Speaking indicators track the right person. The
participant list stays stable — no reshuffling as people talk, because the sort order is
deterministic.

**Watch** the developer panel's outbound bitrate on one client: it should stay roughly
flat as participants join. An SFU means you upload once regardless of audience size. If
outbound climbs per participant, something is very wrong.

---

## 4. Screen sharing

`S`, or the Share screen button. Try each surface type:

| Surface | Chrome/Edge | Firefox | Safari |
| --- | --- | --- | --- |
| Entire screen | ✅ | ✅ | ✅ |
| Application window | ✅ | ✅ | ❌ |
| Browser tab | ✅ | ❌ | ❌ |

**Expect.** Viewers see the share within ~2s. The sharer's own tile shows a LIVE badge.
The overlay names the sharer and shows the current ladder rung. Stopping via the browser's
own "Stop sharing" bar — not the app's button — must also update the app: it listens for
`LocalTrackUnpublished`.

---

## 5. 1080p60

Balanced or High preset, 60 FPS. Share a game or a fast-motion video.

**Verify in the developer panel, on the *sharing* machine:**

- Published resolution `1920x1080`
- FPS 55–60
- Bitrate in the preset's advertised range
- `Limited by: none`

**Verify on a *viewing* machine:** subscribed resolution `1920x1080`, frames dropped near
zero.

If FPS sits near 30 with `Limited by: cpu`, the encoder cannot keep up — expected on older
laptops without hardware encode. That is what the ladder is for.

---

## 6. 1440p60

Ultra preset. Needs a 1440p+ display to capture, a strong uplink (~35 Mbps), and hardware
encode.

**Expect** `2560x1440` published. If the browser silently caps at 1080p, that is a capture
limitation, not a bug — the panel shows the truth, which is exactly why it exists.

**Expect** it to step down under pressure. Watch the ladder rung change in the panel and
the overlay badge follow it.

---

## 7. Screen-share audio

Chromium only. Tick "Share audio" in the app dialog **and** the checkbox in the browser's
own picker — they are separate consents, and the app's dialog says so.

**Expect.** The stage shows "With audio". Other participants hear the game. The sharer
still hears it locally (`suppressLocalAudioPlayback: false`).

**In Firefox or Safari**, expect the toggle to be disabled with an explanation naming the
browser. That is the designed behaviour, not a failure.

---

## 8. Microphone

- Pre-join meter moves when you speak, before joining.
- Mute (`M`) — other participants see the muted icon within ~1s.
- Per-participant volume from the sidebar menu changes only that person.
- Switch device mid-call in Settings → Audio; the change applies without leaving.
- Push-to-talk: enable in Settings, hold Space. **Alt-tab away while holding it** — the
  microphone must close, not stay open. This is the failure mode that matters.

---

## 9. Camera

`V`. Expect a tile for viewers, mirrored self-view for you.

**Then start a screen share while the camera is on.** The camera should drop to ~360p and
~400 kbps in the panel. This is deliberate: your game gets the bandwidth. Stop sharing and
it returns to 720p.

---

## 10. Network degradation

Use Chrome DevTools → Network → throttling, or on macOS/Linux:

```bash
# macOS
sudo dnctl pipe 1 config bw 5Mbit/s plr 0.05
echo "dummynet out proto udp from any to any pipe 1" | sudo pfctl -f - -e

# Linux
sudo tc qdisc add dev eth0 root netem rate 5mbit loss 5%
sudo tc qdisc del dev eth0 root     # undo
```

**Expect**, sharing at Ultra with 5% loss applied:

1. Nothing for the first few seconds — a single bad sample is not enough.
2. After ~6s, a step down. The panel shows the new rung and a reason ("Packet loss 5.2%").
3. Further steps every ~18s (cooldown plus dwell) while conditions stay bad.
4. It never drops below 540p30, and the call never collapses.

**Remove the impairment.** Expect **no** immediate recovery — 30 seconds of clean network
before a single step up. That asymmetry is deliberate. If quality oscillates every few
seconds, the hysteresis is broken; `tests/unit/adaptive-quality.test.ts` pins this
behaviour precisely.

---

## 11. Disconnect and reconnect

| Action | Expected |
| --- | --- |
| Turn wifi off for 5s, on again | "Reconnecting…", then recovery without a page reload |
| `docker compose restart livekit` | Clients report the disconnect, then reconnect once it returns |
| `docker compose restart app` | **Nothing happens to the call.** Media is browser ↔ SFU |
| Owner deletes the room mid-call | Everyone disconnects with "Room closed" |
| Moderator kicks someone | That person disconnects with "Removed from the room" |
| Same user opens the room in a second tab | The first tab reports "Opened somewhere else" |

The app-restart case is the one worth internalising: it is the payoff for keeping media
out of the application server.

---

## 12. Permission denial

Block microphone in the site settings, reload, and join.

**Expect** a specific, actionable message — "Your browser is blocking microphone access.
Click the padlock in the address bar…" — not a stack trace, and not silence. Then check:

- Deny camera → same treatment, and the call continues without it.
- Cancel the screen-share picker → **nothing at all.** Cancelling is not an error, and a
  red toast for it would be wrong.
- Load over plain `http://` on a non-localhost host → an explanation about secure contexts
  rather than a mysterious failure.

---

## 13. Multiple screen shares

Two or more people share at once.

**Expect.** A "Watching" switcher appears. Selecting a different share swaps the main
view. Only the featured share is subscribed at HIGH quality — verify in the panel that the
non-featured one's inbound bitrate is a fraction of the featured one's. That is the
subscription policy doing its job, and it is what makes several simultaneous 1440p shares
affordable.

When someone stops sharing, viewers fall back to another live share rather than a blank
stage.

---

## Reporting a problem

Include:

1. Browser and OS for **every** participant (asymmetric failures are the common case).
2. A screenshot of the developer panel from both the sharer and a viewer.
3. `docker compose logs livekit --since 10m`
4. `docker compose logs app --since 10m`
5. Whether it reproduces on the same LAN, across networks, or both.
