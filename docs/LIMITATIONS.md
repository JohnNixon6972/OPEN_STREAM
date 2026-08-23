# Known limitations

Honest constraints, so nobody is surprised in the middle of a session.

---

## Screen sharing at 1440p and 4K

The presets are **targets handed to the browser**, not guarantees. Four independent things
can cap you below what you selected, and the developer panel (`Ctrl/⌘ + Shift + D`) shows
which one is binding.

### Capture

`getDisplayMedia` will not invent pixels. Requesting 1440p on a 1080p display yields 1080p.
Requesting 4K on a 1440p display yields 1440p. Some browsers also cap capture regardless of
display — Safari has had long-standing bugs where specifying any resolution at all produces
a *lower*-resolution capture than requesting none.

### Encoding

Encoding 1440p60, and especially 4K60, in real time is genuinely demanding.

| Codec | Hardware encode available on |
| --- | --- |
| H.264 | Essentially everything since ~2012 |
| VP9 | Recent Intel (11th gen+), AMD (RDNA2+), Apple Silicon |
| AV1 | Intel Arc / 12th gen+, NVIDIA RTX 40-series, AMD RX 7000+, Apple M3+ |

Without hardware encode the browser falls back to software, which on 4K60 will not keep
up and will compete with the game you are trying to share. The panel reports
`Limited by: cpu` when this is what is happening.

**And this is on the machine that is already running a game.** Budget accordingly: Ultra
while playing something demanding is a different proposition from Ultra while idle.

### Upload bandwidth

| Preset | Sustained upload you need |
| --- | --- |
| Balanced (1080p60) | ~15 Mbps |
| High (1080p60) | ~25 Mbps |
| Ultra (1440p60) | ~35 Mbps |
| Maximum (4K60) | ~60 Mbps |

Rated line speed is not sustained throughput, and most home connections are asymmetric —
a 500/40 line has 40 to give. Anything else uploading at the same time comes out of the
same budget.

### The viewer's download

Every viewer needs to receive it. The adaptive controller responds to the *publisher's*
conditions; individual struggling viewers are handled by simulcast/SVC layer selection,
which means a viewer on poor wifi gets a lower-quality version rather than dragging the
room down. But if everyone is constrained, everyone sees less.

**In practice:** Balanced and High work nearly everywhere. Ultra works on a good desktop
with fibre. Maximum is genuinely experimental — expect the ladder to walk it back.

---

## Browser support

| | Voice | Camera | Screen share | Screen-share audio | Speaker selection |
| --- | --- | --- | --- | --- | --- |
| Chrome (desktop) | ✅ | ✅ | ✅ screen/window/tab | ✅ tab + system | ✅ |
| Edge (desktop) | ✅ | ✅ | ✅ screen/window/tab | ✅ tab + system | ✅ |
| Firefox (desktop) | ✅ | ✅ | ✅ screen/window | ❌ | ❌ |
| Safari (desktop) | ✅ | ✅ | ⚠️ whole screen only | ❌ | ⚠️ partial |
| Chrome/Firefox (Android) | ✅ | ✅ | ❌ | ❌ | ❌ |
| Safari (iOS) | ✅ | ✅ | ❌ | ❌ | ❌ |

Every one of these is detected at runtime, and the UI says so **before** you try —
`src/media/capabilities.ts`. A disabled control always carries an explanation naming your
browser.

### Firefox: no screen-share audio

Firefox implements `getDisplayMedia` but has never shipped audio capture with it. There is
no workaround. Your microphone still works, so you can talk over the game; for game sound,
use Chrome or Edge.

### Safari: whole screen only, and H.264 only

Safari offers no window or tab picker — you share the entire display. It also has no AV1
or VP9 *encode*, so a Safari user publishes H.264, needing roughly 40% more bitrate for
comparable quality. Safari can also be a *decode* bottleneck for others: a single Safari
viewer can force the publisher to fall back from AV1 to a codec Safari understands, which
is why `backupCodecPolicy: PREFER_REGRESSION` is configured rather than permanently
encoding two streams.

### Mobile: no screen sharing

Neither iOS nor Android exposes `getDisplayMedia` to web pages. This is a platform
decision, not something the app can route around. Mobile users can join, talk, listen,
watch other people's shares, and use their camera. The pre-join screen tells them.

---

## Architectural limitations

### Rate limiting without a reverse proxy

Next.js route handlers do not expose the client's socket address. Without `TRUST_PROXY`
the app deliberately collapses all anonymous callers into one bucket rather than trusting a
spoofable `X-Forwarded-For` — a shared, conservative limit is safer than a bypassable
per-IP one, but it *is* a shared limit.

Set `TRUST_PROXY=true` behind Caddy or Nginx to get real per-IP limits. That is the
supported production configuration.

### Redis fallback is genuinely degraded

Without Redis the app keeps working with an in-process store. With more than one app
instance, rate-limit counters are per-process, so the effective limit multiplies by the
instance count, and presence only reflects the instance you happened to reach. Fine for
`npm run dev`; production wants Redis.

### One LiveKit node by default

The dev config runs single-node in-process routing. Multi-node needs the shared Redis
block in `livekit.yaml`. A single node handles far more than a group of friends will
generate — bandwidth binds long before the SFU does.

### Sessions are not refreshed on activity

A session lasts `SESSION_TTL_DAYS` from creation and does not slide forward. Long enough
not to matter in practice; a sliding window is a small change to `validateSession`.

### The owner cannot leave their own room

Deliberate — a room whose owner has left is unmanageable. Owners delete the room instead.
Ownership transfer is an obvious next feature and the schema already supports it.

### No text chat

Not built. `canPublishData` is granted in every token, so the LiveKit data channel is
already available for it.

---

## Media behaviour worth knowing

### Camera is throttled while you share

By design (brief §11). Sharing drops your camera to 360p/400 kbps — about 2% of an Ultra
share. Your game gets the bandwidth. It returns to 720p when you stop.

### Recovery is slow on purpose

Quality steps down after ~6 seconds of trouble but takes ~30 seconds of clean network to
step back up, with a 12-second cooldown between changes. Symmetric thresholds produce
visible oscillation, which users perceive as much worse than sitting one rung lower.

### A second tab kicks the first

LiveKit identity is the user id, so opening the same room twice disconnects the earlier
session with "Opened somewhere else". This is the right behaviour for a voice room — the
alternative is two copies of you in the participant list, both transmitting.

### Audio needs a gesture in some browsers

Autoplay policy can block audio until the user interacts with the page. When that happens
the app shows a "Click to enable audio" button rather than leaving you in silence
wondering what broke.

---

## Development

- **Prisma CLI advisory.** `npm audit` flags `deepmerge-ts` via `@prisma/config`. It is
  reachable only through the Prisma **CLI's** config loader — a development dependency. The
  runtime `@prisma/client` is unaffected and the CLI is not in the production image.
- **Tests are type-checked by `next build`.** `tests/**` is inside the app's tsconfig, so a
  type error in a test fails the production build. That is a deliberate trade: one
  `npm run typecheck` covers everything, and test code cannot rot.
- **Integration tests truncate every table.** Point `DATABASE_URL` at a scratch database.
