# Architecture

## The one rule

**Media never passes through the application server.**

```
   Browser                          Next.js app                    PostgreSQL
      │                                  │                             │
      │──── POST /api/livekit/token ────►│                             │
      │                                  │── who is this? ────────────►│
      │                                  │── may they join room X? ───►│
      │                                  │                             │
      │◄─── signed JWT, scoped to X ─────│                             │
      │                                                                 
      │═══════════ WebRTC ═══════════► LiveKit SFU ═══════► participants
                UDP 7882 / TCP 7881
```

The app answers exactly two questions — *who are you* and *may you be in this room* — and
signs a token that encodes the answer. After that it is out of the loop. Everything about
the design follows from this:

- Voice latency is browser → SFU → browser, tens of milliseconds. No Node.js process sits
  in the path adding buffering.
- A room full of 1440p60 shares costs the app server nothing; it costs the SFU bandwidth.
- The app can be restarted mid-call without dropping anyone. Existing tokens stay valid,
  and media sessions are unaffected.
- Scaling the app and scaling media are separate problems with separate answers.

The corollary is that **the token endpoint is the entire security boundary for media**.
`apps/web/src/app/api/livekit/token/route.ts` re-derives membership from the database on
every single request. Nothing the client sends is trusted beyond a room id and an optional
invite code, both re-validated server-side.

---

## Where state lives

| State | Home | Why |
| --- | --- | --- |
| Users, rooms, memberships, invites, bans, audit | PostgreSQL | Durable, relational, needs constraints |
| Sessions | PostgreSQL | Revocation must be immediate — impossible to do honestly with a stateless JWT |
| Presence ("who is connected right now") | Redis | High churn, worthless when stale, must self-heal after a crash |
| Rate-limit counters | Redis | Ephemeral; losing them is harmless |
| Who is speaking / sharing / muted | Nowhere — LiveKit | A second source of truth would only disagree with the first |
| Device choices, volumes, quality preset | `localStorage` | Per-*device* settings. Syncing a deviceId across machines actively breaks the other machine |

Presence deserves a note. It is a Redis sorted set per room, scored by last-seen
timestamp. Reads prune anything older than the TTL, so a crashed app process leaves no
ghosts behind and needs no cleanup job. It is fed from two directions:

- **LiveKit webhooks** (`participant_joined` / `participant_left`) — authoritative,
  server-to-server, and sees ungraceful disconnects a browser never reports.
- **A client heartbeat** every 30 seconds — belt and braces for deployments where LiveKit
  cannot reach the app (LiveKit behind NAT, misconfigured webhook URL). Without it,
  presence silently stops working in exactly the environments hardest to debug.

If Redis is unavailable the app degrades to an in-process store rather than refusing to
serve, because nothing in Redis is durable. That is honest degradation, not a fallback
that pretends to work: with more than one app instance, per-process counters multiply the
effective rate limit by the instance count. Production wants Redis.

---

## Request lifecycle

Every API route goes through one wrapper (`src/server/api/handler.ts`) so no individual
handler can forget a cross-cutting concern:

1. **Blanket rate limit** — keyed per user when signed in, per IP otherwise.
2. **CSRF** on state-changing methods: an Origin check *and* a double-submit token. Each
   has a known blind spot (Origin can be absent; a subdomain takeover could set a cookie),
   so both run, on top of `SameSite=Lax` on the session cookie.
3. **Authentication** when the route declares it.
4. The handler.
5. **Error translation.** `ApiError` and `ZodError` become clean JSON; anything else
   becomes a generic 500 with the real cause logged and never sent.

`ApiError` enforces the rule that makes §28 of the brief work: `message` is written *for
the user* and is safe to display verbatim; anything technical goes in `cause`, which is
logged and never serialised. No route has to remember to sanitise.

### Middleware is not authorisation

`src/middleware.ts` runs on the Edge runtime and does two things: seeds the CSRF cookie
(the double-submit scheme needs one to exist before the first POST, including on a first
visit to `/login`), and redirects to `/login` when no session cookie is *present*.

It never validates that cookie — that needs a database query the Edge runtime cannot make.
A forged cookie sails past middleware and is rejected one layer down by
`getCurrentUser()`, which is the only place in the app that decides who someone is.

---

## The media layer

All WebRTC logic lives in `src/media/` and is kept out of the React views. The split:

| File | Responsibility |
| --- | --- |
| `room-context.tsx` | Bridges the imperative LiveKit `Room` to React state |
| `adaptive-quality.ts` | Pure hysteresis state machine — no timers, no DOM, no LiveKit |
| `apply-quality.ts` | Applies a ladder rung to a live track |
| `screen-share.ts` | Builds capture constraints and publish options from a preset |
| `codec-detection.ts` | Probes what the browser can *encode* |
| `stats.ts` | One `getStats()` poll feeding both the controller and the debug panel |
| `capabilities.ts` | What this browser can and cannot do, for the UI to say so upfront |
| `track-access.ts` | Reads live tracks out of the Room |

### Bridging imperative to declarative

The `Room` object is long-lived and mutable; React state is immutable. Putting the Room in
state, or re-reading it during render, produces either stale UI or a render loop. So:

- The Room is created **once**, in a `useState` initializer. Not in an effect — that
  forces a second render pass for something that can never change.
- LiveKit events call `syncState()`, which projects the Room into plain view models
  (`ParticipantView`, `ScreenShareView`) with no LiveKit objects in them.
- **High-frequency data is deliberately not in that state.** Audio levels and WebRTC stats
  live in a separate hook that only the debug panel subscribes to, so a 2 Hz stats poll
  cannot re-render the participant list.
- Components that need a live track call `track-access.ts` helpers during render. That is
  safe *because* `syncState` always produces fresh arrays, so every track event
  re-renders consumers, which then re-read the current value. Memoising those lookups
  would break it.

### Subscription management

The client connects with `autoSubscribe: false` and decides per track:

- **Audio: always subscribed.** Voice must never depend on layout. A participant who goes
  silent because their tile scrolled off screen is a serious bug in a communication app.
- **The featured screen share: `VideoQuality.HIGH`.**
- **Other screen shares: `VideoQuality.LOW`.**
- **Cameras: `VideoQuality.LOW`** — tiles are ~180px wide by design.

`adaptiveStream: true` refines this further by watching the actual `<video>` element size
and pausing tracks whose element is off screen. `dynacast: true` lets the SFU tell
publishers to stop producing layers nobody is consuming. Together an unwatched 1440p60
share costs a thumbnail's bandwidth instead of 30 Mbps.

This is also why `VideoSurface` detaches on unmount: LiveKit's adaptive stream watches the
attached element, so an orphaned attachment keeps a stream flowing to a component that no
longer exists.

### Adaptive quality

`AdaptiveQualityController` is a pure state machine with time injected through the sample
timestamp. That is what makes hysteresis genuinely testable rather than something you hope
works in the field — the test suite asserts, among other things, that a link flapping
between good and bad every two seconds for two minutes produces **zero** quality changes.

Three independent mechanisms prevent oscillation:

1. Asymmetric dwell — 6s of trouble to step down, 30s of calm to step up.
2. A 12s cooldown after any change, so a step cannot trigger its own reversal.
3. Separate degrade/recover thresholds (5% vs 1% loss, 300ms vs 150ms RTT), leaving a dead
   band where neither timer accumulates.

When it decides to move, `apply-quality.ts` pulls two levers together:
`applyConstraints()` on the capture track (fewer pixels for the encoder to chew — the only
thing that helps when the bottleneck is CPU) and `RTCRtpSender.setParameters()` (a lower
bitrate ceiling). Without the second, the encoder spends the old bitrate on a smaller
frame and still saturates the uplink.

Critically, `applyConstraints` on a display-capture track does **not** re-prompt the user,
which is why the ladder is applied that way rather than by restarting the track.

### Codec strategy

Preference is intersected with what `RTCRtpSender.getCapabilities('video')` says the
browser can **encode** — not decode. Getting that backwards publishes a stream nobody can
receive. If the intersection is empty the app returns `null` and lets WebRTC negotiate,
which is always better than forcing a codec that fails.

Screen share prefers AV1 → VP9 → H.264. At 1440p60 of game content AV1 delivers roughly
VP9's quality for ~30% fewer bits, which is the difference between "works on a 30 Mbps
uplink" and "doesn't". Camera prefers VP9 *over* AV1 on purpose: camera tiles are small
and low-bitrate, where AV1's compression advantage is marginal but its encode cost is not —
and that CPU is competing with the game the user is actually playing.

Simulcast for H.264/VP8; SVC for AV1/VP9, where a single scalable stream the SFU can shed
layers from costs far less CPU than encoding several resolutions. Screen share uses
`L1T3` — temporal layers only — so a struggling subscriber loses frame rate but keeps full
resolution. Spatial SVC would blur the image, which is exactly wrong for game HUDs.

And `degradationPreference: 'maintain-resolution'` for screen share, `'maintain-framerate'`
for camera. Blurring a HUD is worse than dropping frames; the reverse is true for a face.

---

## Data model

`packages/database/prisma/schema.prisma`.

Room and invite primary keys are application-generated CSPRNG identifiers in Crockford
base32 — case-insensitive, no `I`/`L`/`O`/`U`, so a code read aloud over voice chat
survives being mistyped. Room ids appear in URLs, so they double as capability-style
handles: knowing one is not enough to join, but a sequential id would let anyone enumerate
rooms.

Every room-scoped row cascades on room delete, so "delete room" is one statement.

Two decisions worth calling out:

- **`usernameLower` is a separate unique column** rather than a case-insensitive collation,
  so uniqueness is enforced by an index that works identically on every PostgreSQL setup.
- **Invite redemption uses a conditional `UPDATE`**, not read-then-write. Two people
  clicking the last remaining use of a link at the same moment cannot both succeed — the
  database decides, not the application. There is an integration test that fires eight
  simultaneous redemptions at a 3-use invite and asserts exactly three get in.

---

## Logging

pino, newline-delimited JSON, with a redaction list applied by pino itself so even a
careless `logger.info({ user })` cannot leak a password hash or a session token.

Logged: authentication events, room lifecycle, joins and leaves, token issuance and
denials (with a reason), API errors, connection errors.

Never logged: passwords, session tokens, LiveKit secrets, invite codes. Invite codes are
bearer credentials — the audit trail stores the invite *id* instead so events can still be
correlated.

The logger reads `process.env` directly rather than the validated environment. That is
deliberate: nearly every server module imports it at module scope, and routing it through
`getEnv()` would make environment validation eager, so `next build` — which evaluates
server modules without runtime secrets — would fail before collecting a page.
