#!/usr/bin/env node
/**
 * Two-browser WebRTC end-to-end test.
 *
 *   node scripts/webrtc-e2e.mjs [baseUrl]
 *
 * Drives two real Chromium instances through the exact flow in brief section 46:
 * register, create a room, invite, join, hear each other, screen share both ways, switch
 * between shares, mute, camera, leave. Unlike the HTTP smoke test this exercises the
 * actual media path — getUserMedia, getDisplayMedia, ICE, and the SFU — and asserts on
 * decoded frames rather than on API responses.
 *
 * Chromium runs with synthetic devices so no hardware or permission prompt is involved:
 *   --use-fake-device-for-media-stream   a generated camera image and a 440 Hz tone
 *   --use-fake-ui-for-media-stream       auto-accept the permission prompt
 *   --auto-select-desktop-capture-source auto-answer the screen picker
 */

import { chromium } from 'playwright';

const BASE = (process.argv[2] ?? process.env.SMOKE_BASE_URL ?? 'http://localhost:3000').replace(
  /\/+$/,
  '',
);

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const DIM = '\x1b[2m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ${GREEN}PASS${RESET}  ${name}`);
  } else {
    failures.push(name);
    console.log(`  ${RED}FAIL${RESET}  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${BOLD}${title}${RESET}`);
}

function unique(prefix) {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
}

const CHROME_ARGS = [
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  // Answers the getDisplayMedia picker automatically with the whole screen.
  '--auto-select-desktop-capture-source=Entire screen',
  '--autoplay-policy=no-user-gesture-required',
  '--allow-running-insecure-content',
  // localhost is already a secure context, but be explicit for any 127.0.0.1 variants.
  `--unsafely-treat-insecure-origin-as-secure=${BASE}`,
  '--disable-features=IsolateOrigins,site-per-process',
];

/** Poll a predicate until it holds or the deadline passes. */
async function waitFor(label, predicate, timeoutMs = 20_000, intervalMs = 400) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await predicate();
      if (last) return last;
    } catch (error) {
      last = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

/** Register through the UI and land on the dashboard. */
async function registerViaUi(page, username) {
  await page.goto(`${BASE}/register`, { waitUntil: 'domcontentloaded' });
  await page.fill('#username', username);
  await page.fill('#email', `${username}@example.test`);
  await page.fill('#password', 'a-good-passphrase');
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/dashboard/, { timeout: 20_000 });
}

/** Read the live media state out of the page, straight from the DOM and the tracks. */
async function mediaState(page) {
  return page.evaluate(() => {
    const videos = [...document.querySelectorAll('video')].map((element) => {
      const stream = element.srcObject;
      const track = stream?.getVideoTracks?.()[0];
      return {
        width: element.videoWidth,
        height: element.videoHeight,
        readyState: element.readyState,
        paused: element.paused,
        trackState: track?.readyState ?? null,
        trackMuted: track?.muted ?? null,
      };
    });

    const audios = [...document.querySelectorAll('audio')].map((element) => {
      const stream = element.srcObject;
      const track = stream?.getAudioTracks?.()[0];
      return {
        readyState: element.readyState,
        paused: element.paused,
        trackState: track?.readyState ?? null,
        trackMuted: track?.muted ?? null,
        label: track?.label ?? null,
      };
    });

    return { videos, audios };
  });
}

/** Video elements that are actually decoding frames. */
function liveVideos(state) {
  return state.videos.filter(
    (video) => video.width > 0 && video.height > 0 && video.readyState >= 2,
  );
}

async function main() {
  console.log(`${BOLD}GameRoom two-browser WebRTC test${RESET} -> ${BASE}`);
  console.log(`${DIM}Launching two Chromium instances with synthetic camera/microphone.${RESET}`);

  const browser = await chromium.launch({ headless: true, args: CHROME_ARGS });

  const contextA = await browser.newContext({ permissions: ['microphone', 'camera'] });
  const contextB = await browser.newContext({ permissions: ['microphone', 'camera'] });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  const errorsA = [];
  const errorsB = [];
  pageA.on('pageerror', (error) => errorsA.push(error.message));
  pageB.on('pageerror', (error) => errorsB.push(error.message));

  const alice = unique('alice');
  const bob = unique('bob');

  try {
    // ------------------------------------------------------------- accounts
    section('1. Accounts and room');
    await registerViaUi(pageA, alice);
    check('user 1 registers and reaches the dashboard', pageA.url().includes('/dashboard'));

    await registerViaUi(pageB, bob);
    check('user 2 registers and reaches the dashboard', pageB.url().includes('/dashboard'));

    await pageA.click('button:has-text("New room")');
    await pageA.fill('#room-name', 'Gaming Room');
    await pageA.click('button:has-text("Create room")');
    await pageA.waitForURL(/\/room\//, { timeout: 20_000 });
    const roomUrl = pageA.url();
    check('room is created and the owner is routed into it', /\/room\/rm_/.test(roomUrl), roomUrl);

    // ------------------------------------------------------------- pre-join
    section('2. Pre-join');
    await pageA.waitForSelector('text=Microphone level', { timeout: 20_000 });
    check('the pre-join screen appears before joining', true);

    const meterMoves = await waitFor(
      'mic meter',
      async () => {
        const lit = await pageA.evaluate(() => {
          const meter = document.querySelector('[role="meter"]');
          return meter ? Number(meter.getAttribute('aria-valuenow')) : -1;
        });
        return lit > 0;
      },
      15_000,
    );
    check('the microphone meter responds to the synthetic tone', Boolean(meterMoves));

    await pageA.click(`button:has-text("Join as ${alice}")`);
    await pageA.waitForSelector('text=In the room', { timeout: 30_000 });
    check('user 1 joins the room', true);

    // ------------------------------------------------------------ user 2 in
    section('3. Invite and second participant');
    await pageA.click('button:has-text("Invite")');
    await pageA.click('button:has-text("Create invite link")');
    await pageA.waitForSelector('input[aria-label="Invite link"]', { timeout: 20_000 });
    const inviteUrl = await pageA.inputValue('input[aria-label="Invite link"]');
    check(
      'an invite link is generated in the UI',
      /\/invite\/[0-9A-Z]{22}$/.test(inviteUrl),
      inviteUrl,
    );
    await pageA.keyboard.press('Escape');

    await pageB.goto(inviteUrl, { waitUntil: 'domcontentloaded' });
    await pageB.waitForSelector('text=Gaming Room', { timeout: 20_000 });
    check('user 2 sees the invite preview with the room name', true);

    await pageB.click('button:has-text("Join room")');
    await pageB.waitForURL(/\/room\//, { timeout: 20_000 });
    await pageB.waitForSelector('text=Microphone level', { timeout: 20_000 });
    await pageB.click(`button:has-text("Join as ${bob}")`);
    await pageB.waitForSelector('text=In the room', { timeout: 30_000 });
    check('user 2 joins the same room', pageB.url().includes(roomUrl.split('/room/')[1]));

    // --------------------------------------------------------- mutual sight
    section('4. Participants see each other');

    // Assert on the CONNECTED count, not on the name appearing anywhere on the page:
    // the sidebar also lists absent members, so a name match alone would pass even with
    // the media connection completely dead.
    const bothOnA = await waitFor(
      'A sees 2',
      async () => (await pageA.locator('text=In the room — 2').count()) > 0,
      30_000,
    );
    check('user 1 sees two connected participants', Boolean(bothOnA));

    const bothOnB = await waitFor(
      'B sees 2',
      async () => (await pageB.locator('text=In the room — 2').count()) > 0,
      30_000,
    );
    check('user 2 sees two connected participants', Boolean(bothOnB));

    check(
      'neither client is showing a connection error',
      (await pageA.locator('text=Connection problem').count()) === 0 &&
        (await pageB.locator('text=Connection problem').count()) === 0,
    );

    const connectedA = await pageA.locator('ul').first().innerText();
    check('user 1 sees user 2 by name in the connected list', connectedA.includes(bob), connectedA);
    const connectedB = await pageB.locator('ul').first().innerText();
    check(
      'user 2 sees user 1 by name in the connected list',
      connectedB.includes(alice),
      connectedB,
    );

    // ---------------------------------------------------------------- audio
    section('5. Voice');
    const audioFlowing = await waitFor(
      'audio',
      async () => {
        const state = await mediaState(pageB);
        return state.audios.some((audio) => audio.trackState === 'live');
      },
      25_000,
    );
    check('user 2 is receiving a live audio track from user 1', Boolean(audioFlowing));

    // -------------------------------------------------------- screen share 1
    section('6. Screen sharing (user 1 -> user 2)');
    await pageA.click('button:has-text("Share screen")');
    await pageA.waitForSelector('text=Choose what to share', { timeout: 15_000 });
    await pageA.click('button:has-text("Choose what to share")');

    const aIsSharing = await waitFor(
      'A sharing',
      async () => (await pageA.locator('text=You are sharing').count()) > 0,
      30_000,
    );
    check('user 1 starts sharing their screen', Boolean(aIsSharing));

    const bSeesShare = await waitFor(
      'B sees share',
      async () => (await pageB.locator(`text=${alice}'s screen`).count()) > 0,
      30_000,
    );
    check('user 2 sees that user 1 is sharing', Boolean(bSeesShare));

    const bDecodesVideo = await waitFor(
      'B decodes video',
      async () => {
        const state = await mediaState(pageB);
        return liveVideos(state).length > 0;
      },
      30_000,
    );
    check('user 2 is decoding actual video frames from the share', Boolean(bDecodesVideo));

    if (bDecodesVideo) {
      const state = await mediaState(pageB);
      const best = liveVideos(state).sort((x, y) => y.width * y.height - x.width * x.height)[0];
      console.log(
        `        ${DIM}decoded ${best.width}x${best.height}, track ${best.trackState}${RESET}`,
      );
      check('the decoded share has real dimensions', best.width >= 320 && best.height >= 180);
    }

    // -------------------------------------------------------- screen share 2
    section('7. A second simultaneous screen share (user 2 -> user 1)');
    await pageB.click('button:has-text("Share screen")');
    await pageB.waitForSelector('text=Choose what to share', { timeout: 15_000 });
    await pageB.click('button:has-text("Choose what to share")');

    const bIsSharing = await waitFor(
      'B sharing',
      async () => (await pageB.locator('text=You are sharing').count()) > 0,
      30_000,
    );
    check('user 2 starts sharing too', Boolean(bIsSharing));

    const switcherVisible = await waitFor(
      'switcher',
      async () => (await pageA.locator('text=Watching').count()) > 0,
      25_000,
    );
    check('the share switcher appears once two people are sharing', Boolean(switcherVisible));

    // A screenshot at peak activity: two live shares, two participants, both cameras
    // available. Useful as evidence and as the first thing to look at when a run fails.
    await pageA.screenshot({ path: 'scripts/.e2e-room.png' });
    console.log(`        ${DIM}room screenshot -> scripts/.e2e-room.png${RESET}`);

    // --------------------------------------------------------------- switch
    section('8. Switching between shares');
    const switchButton = pageA.locator(`button:has-text("${bob}")`).first();
    if ((await switchButton.count()) > 0) {
      await switchButton.click();
      const switched = await waitFor(
        'switched',
        async () => (await pageA.locator(`text=${bob}'s screen`).count()) > 0,
        20_000,
      );
      check('user 1 can switch to watching user 2 screen', Boolean(switched));
    } else {
      check('the switcher offers the other participant share', false, 'no switch target found');
    }

    // ----------------------------------------------------------------- mute
    section('9. Mute and camera');
    await pageA.click('button[aria-label^="Mute microphone"]');
    const aMuted = await waitFor(
      'A muted',
      async () => (await pageA.locator('button[aria-label^="Unmute microphone"]').count()) > 0,
      15_000,
    );
    check('user 1 can mute', Boolean(aMuted));

    const bSeesMute = await waitFor(
      'B sees mute',
      async () => (await pageB.locator('[aria-label="Muted"]').count()) > 0,
      20_000,
    );
    check('user 2 sees that user 1 is muted', Boolean(bSeesMute));

    await pageA.click('button[aria-label^="Unmute microphone"]');
    const aUnmuted = await waitFor(
      'A unmuted',
      async () => (await pageA.locator('button[aria-label^="Mute microphone"]').count()) > 0,
      15_000,
    );
    check('user 1 can unmute again', Boolean(aUnmuted));

    await pageA.click('button[aria-label^="Turn camera on"]');
    const cameraOn = await waitFor(
      'camera on',
      async () => (await pageA.locator('button[aria-label^="Turn camera off"]').count()) > 0,
      20_000,
    );
    check('user 1 can enable their camera', Boolean(cameraOn));

    const bSeesCamera = await waitFor(
      'B sees camera',
      async () => {
        const state = await mediaState(pageB);
        // Share + camera = at least two decoding videos on B.
        return liveVideos(state).length >= 2;
      },
      30_000,
    );
    check('user 2 receives the camera as a second video track', Boolean(bSeesCamera));

    // ------------------------------------------------------------ debug panel
    section('10. Developer diagnostics');
    await pageA.keyboard.press('Control+Shift+D');
    const debugOpen = await waitFor(
      'debug',
      async () => (await pageA.locator('text=Diagnostics').count()) > 0,
      10_000,
    );
    check('the developer panel opens with Ctrl+Shift+D', Boolean(debugOpen));

    if (debugOpen) {
      const hasCodec = await waitFor(
        'codec row',
        async () => {
          const text = await pageA.locator('aside[aria-label="Developer diagnostics"]').innerText();
          return /Codec/.test(text) && /Bitrate/.test(text);
        },
        15_000,
      );
      check('the panel reports live codec and bitrate', Boolean(hasCodec));

      const panelText = await pageA
        .locator('aside[aria-label="Developer diagnostics"]')
        .innerText();
      const codecMatch = panelText.match(/Codec\s+(\w+)/);
      const resolutionMatch = panelText.match(/Resolution\s+(\d+)[x×](\d+)/);
      console.log(
        `        ${DIM}publishing codec=${codecMatch?.[1] ?? '?'} resolution=${resolutionMatch?.[0]?.replace(/Resolution\s+/, '') ?? '?'}${RESET}`,
      );
    }

    // ----------------------------------------------------------- stop / leave
    section('11. Stop sharing and leave');
    await pageA.click('button:has-text("Stop sharing")');
    const stopped = await waitFor(
      'stopped',
      async () => (await pageA.locator('button:has-text("Share screen")').count()) > 0,
      20_000,
    );
    check('user 1 can stop sharing', Boolean(stopped));

    const bLosesShare = await waitFor(
      'B loses A share',
      async () => (await pageB.locator(`text=${alice}'s screen`).count()) === 0,
      25_000,
    );
    check('user 2 no longer sees user 1 share', Boolean(bLosesShare));

    await pageA.click('button[aria-label="Leave room"]');
    await pageA.waitForURL(/\/dashboard/, { timeout: 25_000 });
    check('user 1 leaves and returns to the dashboard', pageA.url().includes('/dashboard'));

    const bAlone = await waitFor(
      'B alone',
      async () => (await pageB.locator('text=In the room — 1').count()) > 0,
      30_000,
    );
    check('user 2 sees the room drop back to one participant', Boolean(bAlone));

    // ---------------------------------------------------------------- errors
    section('12. Console health');
    check('no uncaught errors in user 1 page', errorsA.length === 0, errorsA.join(' | '));
    check('no uncaught errors in user 2 page', errorsB.length === 0, errorsB.join(' | '));
  } catch (error) {
    console.log(`\n${RED}Test aborted:${RESET} ${error.message}`);
    failures.push(`aborted: ${error.message}`);
    try {
      await pageA.screenshot({ path: 'scripts/.e2e-failure-a.png' });
      await pageB.screenshot({ path: 'scripts/.e2e-failure-b.png' });
      console.log(`${DIM}Screenshots written to scripts/.e2e-failure-*.png${RESET}`);
    } catch {
      // Best effort.
    }
  } finally {
    await browser.close();
  }

  console.log(`\n${BOLD}Result${RESET}  ${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    console.log('\nFailed checks:');
    for (const name of failures) console.log(`  - ${name}`);
    process.exit(1);
  }
  console.log(`${GREEN}Two-browser WebRTC flow verified.${RESET}`);
}

main().catch((error) => {
  console.error('WebRTC test crashed:', error);
  process.exit(1);
});
