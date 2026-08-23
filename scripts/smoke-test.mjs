#!/usr/bin/env node
/**
 * End-to-end smoke test — the flow from brief section 46, exercised over real HTTP.
 *
 *   node scripts/smoke-test.mjs [baseUrl]
 *
 * Covers everything that does NOT require a browser: registration, login, session
 * cookies, CSRF, room creation, invite generation and redemption, authorisation
 * boundaries, LiveKit token issuance, and — importantly — an actual WebSocket handshake
 * against the LiveKit server using the token this app minted. That last step is what
 * proves the media path is really wired up rather than just returning a plausible JWT.
 *
 * What it cannot cover is WebRTC media itself (getUserMedia/getDisplayMedia need a real
 * browser). docs/WEBRTC_TEST_PLAN.md is the manual procedure for that.
 */

const BASE = (process.argv[2] ?? process.env.SMOKE_BASE_URL ?? 'http://localhost:3000').replace(
  /\/+$/,
  '',
);

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ${GREEN}PASS${RESET}  ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`  ${RED}FAIL${RESET}  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${BOLD}${title}${RESET}`);
}

/** A browser-shaped client: keeps cookies and echoes the CSRF token like the real app. */
class Client {
  constructor(label) {
    this.label = label;
    this.cookies = new Map();
  }

  get csrfToken() {
    return this.cookies.get('gameroom_csrf') ?? null;
  }

  storeCookies(response) {
    const raw = response.headers.getSetCookie?.() ?? [];
    for (const entry of raw) {
      const pair = entry.split(';')[0] ?? '';
      const index = pair.indexOf('=');
      if (index === -1) continue;
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      if (value === '') this.cookies.delete(name);
      else this.cookies.set(name, decodeURIComponent(value));
    }
  }

  cookieHeader() {
    return [...this.cookies.entries()]
      .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      .join('; ');
  }

  async request(path, { method = 'GET', body, headers = {} } = {}) {
    const requestHeaders = { accept: 'application/json', ...headers };
    const cookie = this.cookieHeader();
    if (cookie) requestHeaders.cookie = cookie;
    if (body !== undefined) requestHeaders['content-type'] = 'application/json';
    if (method !== 'GET' && this.csrfToken) requestHeaders['x-csrf-token'] = this.csrfToken;

    const response = await fetch(`${BASE}${path}`, {
      method,
      headers: requestHeaders,
      redirect: 'manual',
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    this.storeCookies(response);

    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // An HTML page rather than an API response.
    }

    return { status: response.status, json, text };
  }

  /** Load a page so middleware can seed the CSRF cookie, exactly as a browser would. */
  async bootstrap() {
    await this.request('/login');
  }
}

function unique(prefix) {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
}

/**
 * Open LiveKit's signalling WebSocket with a token this app issued.
 * `ok` means LiveKit accepted the token AND admitted us to the room.
 */
async function livekitHandshake(url, token) {
  const signalUrl =
    `${url.replace(/\/+$/, '')}/rtc?access_token=${encodeURIComponent(token)}` +
    '&auto_subscribe=0&sdk=js&protocol=15&version=2.22.0';

  return new Promise((resolve) => {
    let socket;
    try {
      socket = new WebSocket(signalUrl);
    } catch (error) {
      resolve({ ok: false, status: `could not open socket: ${error.message}` });
      return;
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // Already closing.
      }
      resolve(result);
    };

    const timer = setTimeout(() => finish({ ok: false, status: 'timed out' }), 8_000);

    socket.binaryType = 'arraybuffer';

    // The first frame LiveKit sends after a successful join is a JoinResponse.
    socket.onmessage = (event) => {
      const size = event.data?.byteLength ?? String(event.data).length;
      finish({ ok: size > 0, status: `join response, ${size} bytes` });
    };
    socket.onerror = () => finish({ ok: false, status: 'rejected or unreachable' });
    socket.onclose = (event) => finish({ ok: false, status: `closed before join (${event.code})` });
  });
}

function decodeJwt(token) {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

async function main() {
  console.log(`${BOLD}GameRoom end-to-end smoke test${RESET} -> ${BASE}`);

  // ------------------------------------------------------------------ health
  section('1. Service health');
  const health = await fetch(`${BASE}/api/health`).then((response) => response.json());
  check('health endpoint reports ok', health.status === 'ok', JSON.stringify(health));
  check('database reachable', health.checks?.database === 'ok');

  // -------------------------------------------------------------------- csrf
  section('2. CSRF bootstrap');
  const alice = new Client('alice');
  await alice.bootstrap();
  check('the proxy seeds a CSRF cookie on a page load', Boolean(alice.csrfToken));

  const noCsrf = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'x', email: 'x@example.test', password: 'x' }),
  });
  check('a POST without a CSRF token is refused', noCsrf.status === 403, `got ${noCsrf.status}`);

  // ---------------------------------------------------------------- register
  section('3. Registration');
  const aliceName = unique('alice');
  const alicePassword = 'a-good-passphrase-1';
  const register = await alice.request('/api/auth/register', {
    method: 'POST',
    body: { username: aliceName, email: `${aliceName}@example.test`, password: alicePassword },
  });
  if (register.status === 429) {
    console.log(
      `\n${RED}Registration is rate limited.${RESET} This script creates accounts on every run and the\n` +
        'per-network signup budget is deliberately small. Clear the counters and retry:\n' +
        '  docker compose exec redis redis-cli -a "$REDIS_PASSWORD" FLUSHALL\n',
    );
  }
  check('user 1 registers', register.status === 201, JSON.stringify(register.json));
  check('a session cookie is set on registration', alice.cookies.has('gameroom_session'));
  check('the response never contains a password hash', !register.text.includes('passwordHash'));

  const weakName = unique('weak');
  const weak = await alice.request('/api/auth/register', {
    method: 'POST',
    body: { username: weakName, email: `${weakName}@example.test`, password: 'short' },
  });
  check('a weak password is rejected', weak.status >= 400, `got ${weak.status}`);

  const dupe = new Client('dupe');
  await dupe.bootstrap();
  const duplicate = await dupe.request('/api/auth/register', {
    method: 'POST',
    body: {
      username: unique('other'),
      email: `${aliceName}@example.test`,
      password: alicePassword,
    },
  });
  check('a duplicate email is rejected', duplicate.status === 409, `got ${duplicate.status}`);

  // ------------------------------------------------------------------- login
  section('4. Login');
  const aliceSecond = new Client('alice-second-session');
  await aliceSecond.bootstrap();

  const badLogin = await aliceSecond.request('/api/auth/login', {
    method: 'POST',
    body: { email: `${aliceName}@example.test`, password: 'definitely-wrong' },
  });
  check('a wrong password is refused', badLogin.status === 401, `got ${badLogin.status}`);
  check(
    'the error does not reveal whether the account exists',
    /incorrect/i.test(badLogin.json?.error?.message ?? ''),
    badLogin.json?.error?.message,
  );

  const login = await aliceSecond.request('/api/auth/login', {
    method: 'POST',
    body: { email: `${aliceName}@example.test`, password: alicePassword },
  });
  check('correct credentials log in', login.status === 200, JSON.stringify(login.json));

  const me = await aliceSecond.request('/api/auth/me');
  check('the session identifies the user', me.json?.data?.user?.username === aliceName);

  // ------------------------------------------------------------------- rooms
  section('5. Room creation');
  const room = await alice.request('/api/rooms', {
    method: 'POST',
    body: { name: 'Gaming Room', maxParticipants: 8 },
  });
  check('room is created', room.status === 201, JSON.stringify(room.json));
  const roomId = room.json?.data?.id;
  check('room id is unguessable', /^rm_[0-9A-HJKMNP-TV-Z]{20}$/.test(roomId ?? ''), roomId);

  const rooms = await alice.request('/api/rooms');
  check(
    'the room appears on the dashboard',
    rooms.json?.data?.some((entry) => entry.id === roomId),
  );

  const detail = await alice.request(`/api/rooms/${roomId}`);
  check('the owner can read the room', detail.status === 200);
  check('the owner is marked as owner', detail.json?.data?.isOwner === true);
  check('the room starts with one member', detail.json?.data?.members?.length === 1);

  // ----------------------------------------------------------------- invites
  section('6. Invites');
  const invite = await alice.request(`/api/rooms/${roomId}/invites`, {
    method: 'POST',
    body: { expiresInHours: 24, maxUses: 5 },
  });
  check('an invite is generated', invite.status === 201, JSON.stringify(invite.json));
  const inviteCode = invite.json?.data?.code;
  const inviteUrl = invite.json?.data?.url;
  check(
    'the invite carries a shareable URL',
    typeof inviteUrl === 'string' && inviteUrl.includes(inviteCode),
    inviteUrl,
  );

  const preview = await fetch(`${BASE}/api/invites/${inviteCode}`).then((r) => r.json());
  check('a signed-out visitor can preview the invite', preview.data?.valid === true);
  check('the preview shows the room name', preview.data?.roomName === 'Gaming Room');
  check('the preview does NOT leak the room id', !JSON.stringify(preview).includes(roomId));

  const badPreview = await fetch(`${BASE}/api/invites/NOTAREALCODE000000AAAA`).then((r) =>
    r.json(),
  );
  check('an unknown invite is reported invalid', badPreview.data?.valid === false);

  // ------------------------------------------------------------------ user 2
  section('7. Second user joins through the invite');
  const bob = new Client('bob');
  await bob.bootstrap();
  const bobName = unique('bob');
  const bobRegister = await bob.request('/api/auth/register', {
    method: 'POST',
    body: {
      username: bobName,
      email: `${bobName}@example.test`,
      password: 'a-good-passphrase-2',
    },
  });
  check('user 2 registers', bobRegister.status === 201, JSON.stringify(bobRegister.json));

  const bobBeforeJoin = await bob.request(`/api/rooms/${roomId}`);
  check(
    'a non-member gets 404, not 403 — room ids cannot be probed',
    bobBeforeJoin.status === 404,
    `got ${bobBeforeJoin.status}`,
  );

  const bobTokenBefore = await bob.request('/api/livekit/token', {
    method: 'POST',
    body: { roomId },
  });
  check(
    'a non-member cannot get a media token',
    bobTokenBefore.status === 404,
    `got ${bobTokenBefore.status}`,
  );

  const redeem = await bob.request(`/api/invites/${inviteCode}`, { method: 'POST' });
  check('user 2 redeems the invite', redeem.status === 200, JSON.stringify(redeem.json));
  check('redemption returns the room id', redeem.json?.data?.roomId === roomId);

  const detailTwo = await alice.request(`/api/rooms/${roomId}`);
  check('the room now has two members', detailTwo.json?.data?.members?.length === 2);

  const redeemAgain = await bob.request(`/api/invites/${inviteCode}`, { method: 'POST' });
  check('re-redeeming is a harmless no-op', redeemAgain.json?.data?.alreadyMember === true);

  const invitesAfter = await alice.request(`/api/rooms/${roomId}/invites`);
  check('the invite records exactly one use', invitesAfter.json?.data?.[0]?.useCount === 1);

  const bobInvites = await bob.request(`/api/rooms/${roomId}/invites`);
  check(
    'a plain member cannot list invites',
    bobInvites.status === 403,
    `got ${bobInvites.status}`,
  );

  // ------------------------------------------------------------- media tokens
  section('8. LiveKit media tokens');
  const aliceToken = await alice.request('/api/livekit/token', {
    method: 'POST',
    body: { roomId },
  });
  check('the owner gets a token', aliceToken.status === 200, JSON.stringify(aliceToken.json));

  const bobToken = await bob.request('/api/livekit/token', { method: 'POST', body: { roomId } });
  check('the new member gets a token', bobToken.status === 200, JSON.stringify(bobToken.json));

  const aliceClaims = decodeJwt(aliceToken.json?.data?.token ?? '');
  const bobClaims = decodeJwt(bobToken.json?.data?.token ?? '');
  check(
    'both tokens target the same LiveKit room',
    Boolean(aliceClaims?.video?.room) && aliceClaims?.video?.room === bobClaims?.video?.room,
  );
  check('the tokens have distinct identities', aliceClaims?.sub !== bobClaims?.sub);
  check('tokens grant publishing', aliceClaims?.video?.canPublish === true);
  check('tokens grant subscribing', aliceClaims?.video?.canSubscribe === true);
  check('tokens do NOT grant room administration', !aliceClaims?.video?.roomAdmin);
  check(
    'the token response carries a browser-usable URL',
    typeof aliceToken.json?.data?.url === 'string' && /^wss?:\/\//.test(aliceToken.json.data.url),
    aliceToken.json?.data?.url,
  );

  // -------------------------------------------------------------- LiveKit SFU
  section('9. LiveKit server accepts the tokens');
  const livekitUrl = aliceToken.json?.data?.url;
  if (livekitUrl) {
    const first = await livekitHandshake(livekitUrl, aliceToken.json.data.token);
    check(`LiveKit admits user 1 to the room (${first.status})`, first.ok);

    const second = await livekitHandshake(livekitUrl, bobToken.json.data.token);
    check(`LiveKit admits user 2 to the same room (${second.status})`, second.ok);

    const forged = await livekitHandshake(livekitUrl, `${aliceToken.json.data.token}tampered`);
    check('LiveKit rejects a tampered token', !forged.ok, forged.status);
  } else {
    check('a LiveKit URL was returned', false, 'no url in token response');
  }

  // ------------------------------------------------------ moderation/lifecycle
  section('10. Moderation and room lifecycle');
  const bobKicksAlice = await bob.request(`/api/rooms/${roomId}/members/${aliceClaims?.sub}`, {
    method: 'DELETE',
    body: { ban: false },
  });
  check(
    'a plain member cannot kick the owner',
    bobKicksAlice.status === 403,
    `got ${bobKicksAlice.status}`,
  );

  const bobRenames = await bob.request(`/api/rooms/${roomId}`, {
    method: 'PATCH',
    body: { name: 'Hijacked' },
  });
  check(
    'a plain member cannot rename the room',
    bobRenames.status === 403,
    `got ${bobRenames.status}`,
  );

  const rename = await alice.request(`/api/rooms/${roomId}`, {
    method: 'PATCH',
    body: { name: 'Friday Gaming' },
  });
  check(
    'the owner can rename the room',
    rename.status === 200 && rename.json?.data?.name === 'Friday Gaming',
  );

  const revoke = await alice.request(`/api/rooms/${roomId}/invites/${invite.json.data.id}`, {
    method: 'DELETE',
  });
  check('the owner can revoke an invite', revoke.status === 200);

  const previewRevoked = await fetch(`${BASE}/api/invites/${inviteCode}`).then((r) => r.json());
  check('a revoked invite stops working immediately', previewRevoked.data?.valid === false);

  const kick = await alice.request(`/api/rooms/${roomId}/members/${bobClaims?.sub}`, {
    method: 'DELETE',
    body: { ban: true, reason: 'smoke test' },
  });
  check('the owner can remove and ban a member', kick.status === 200, JSON.stringify(kick.json));

  const bannedToken = await bob.request('/api/livekit/token', { method: 'POST', body: { roomId } });
  check(
    'a banned user is refused a media token',
    bannedToken.status === 403 || bannedToken.status === 404,
    `got ${bannedToken.status}`,
  );

  const bobDeletes = await bob.request(`/api/rooms/${roomId}`, { method: 'DELETE' });
  check(
    'a removed user cannot delete the room',
    bobDeletes.status >= 400,
    `got ${bobDeletes.status}`,
  );

  const destroy = await alice.request(`/api/rooms/${roomId}`, { method: 'DELETE' });
  check('the owner can delete the room', destroy.status === 200, JSON.stringify(destroy.json));

  const afterDelete = await alice.request(`/api/rooms/${roomId}`);
  check('the deleted room is gone', afterDelete.status === 404, `got ${afterDelete.status}`);

  // ------------------------------------------------------------------ logout
  section('11. Logout');
  const logout = await alice.request('/api/auth/logout', { method: 'POST' });
  check('logout succeeds', logout.status === 200);
  const meAfter = await alice.request('/api/auth/me');
  check('the session no longer identifies a user', meAfter.json?.data?.user === null);

  // ----------------------------------------------------------------- summary
  console.log(`\n${BOLD}Result${RESET}  ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log('\nFailed checks:');
    for (const name of failures) console.log(`  - ${name}`);
    process.exit(1);
  }
  console.log(`${GREEN}End-to-end flow verified.${RESET}`);
}

main().catch((error) => {
  console.error('\nSmoke test crashed:', error);
  process.exit(1);
});
