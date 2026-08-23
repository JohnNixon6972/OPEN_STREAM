/**
 * Browser capability detection.
 *
 * Every check here answers a question the UI needs to ask BEFORE offering a control, so
 * that we never present a button that will fail. The brief is explicit about this: tell
 * the user what their browser cannot do rather than letting it break silently.
 *
 * All functions are safe to call during SSR — they return conservative answers when
 * `window` is absent and are re-evaluated on the client.
 */

export interface BrowserCapabilities {
  /** getDisplayMedia exists at all. False on most mobile browsers. */
  screenShare: boolean;
  /** The browser can capture system/tab audio alongside the screen. */
  screenShareAudio: boolean;
  /** The `systemAudio: 'include'` hint is honoured (Chromium only). */
  systemAudioHint: boolean;
  /** Window/application picking, as opposed to whole-screen only. */
  windowPicking: boolean;
  /** setSinkId — choosing which speaker plays audio. */
  speakerSelection: boolean;
  /** getUserMedia at all. Requires a secure context. */
  userMedia: boolean;
  /** Page is served from a secure context; without it all capture APIs are missing. */
  secureContext: boolean;
  isMobile: boolean;
  isSafari: boolean;
  isFirefox: boolean;
  isChromium: boolean;
  browserName: string;
}

function detectBrowser(userAgent: string): {
  name: string;
  isSafari: boolean;
  isFirefox: boolean;
  isChromium: boolean;
} {
  // Order matters: Chrome and Edge both contain "Safari" in their UA string, and Edge
  // contains "Chrome". Test from most specific to least.
  if (/Edg\//.test(userAgent))
    return { name: 'Edge', isSafari: false, isFirefox: false, isChromium: true };
  if (/OPR\//.test(userAgent))
    return { name: 'Opera', isSafari: false, isFirefox: false, isChromium: true };
  if (/Firefox\//.test(userAgent))
    return { name: 'Firefox', isSafari: false, isFirefox: true, isChromium: false };
  if (/Chrome\//.test(userAgent))
    return { name: 'Chrome', isSafari: false, isFirefox: false, isChromium: true };
  if (/Safari\//.test(userAgent))
    return { name: 'Safari', isSafari: true, isFirefox: false, isChromium: false };
  return { name: 'Unknown', isSafari: false, isFirefox: false, isChromium: false };
}

export const SSR_CAPABILITIES: BrowserCapabilities = {
  screenShare: false,
  screenShareAudio: false,
  systemAudioHint: false,
  windowPicking: false,
  speakerSelection: false,
  userMedia: false,
  secureContext: false,
  isMobile: false,
  isSafari: false,
  isFirefox: false,
  isChromium: false,
  browserName: 'Unknown',
};

export function detectCapabilities(): BrowserCapabilities {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return SSR_CAPABILITIES;
  }

  const userAgent = navigator.userAgent;
  const browser = detectBrowser(userAgent);

  // iPadOS reports a desktop UA, so also treat any touch-capable "Mac" as mobile-ish.
  const isMobile =
    /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(userAgent));

  const secureContext = window.isSecureContext === true;
  const mediaDevices = navigator.mediaDevices as MediaDevices | undefined;

  const hasDisplayMedia =
    secureContext && typeof mediaDevices?.getDisplayMedia === 'function' && !isMobile;

  return {
    screenShare: hasDisplayMedia,
    // Firefox implements getDisplayMedia but has never shipped audio capture with it;
    // Safari captures no screen audio either. Only Chromium can do this today.
    screenShareAudio: hasDisplayMedia && browser.isChromium,
    systemAudioHint: hasDisplayMedia && browser.isChromium,
    // Firefox offers a window picker; Safari on macOS only offers whole-screen capture.
    windowPicking: hasDisplayMedia && !browser.isSafari,
    speakerSelection:
      typeof HTMLMediaElement !== 'undefined' &&
      'setSinkId' in HTMLMediaElement.prototype &&
      !browser.isFirefox,
    userMedia: secureContext && typeof mediaDevices?.getUserMedia === 'function',
    secureContext,
    isMobile,
    isSafari: browser.isSafari,
    isFirefox: browser.isFirefox,
    isChromium: browser.isChromium,
    browserName: browser.name,
  };
}

/** Human-readable explanations for anything the current browser cannot do. */
export function describeLimitations(capabilities: BrowserCapabilities): string[] {
  const notes: string[] = [];

  if (!capabilities.secureContext) {
    notes.push(
      'This page is not served over HTTPS, so your browser blocks microphone, camera and screen capture. Use https:// or localhost.',
    );
    return notes;
  }

  if (!capabilities.screenShare) {
    notes.push(
      capabilities.isMobile
        ? 'Screen sharing is not available on mobile browsers. You can still talk, listen and watch other people share.'
        : 'This browser does not support screen sharing.',
    );
  }

  if (capabilities.screenShare && !capabilities.screenShareAudio) {
    notes.push(
      `${capabilities.browserName} cannot capture system or game audio while screen sharing. Your microphone still works — use Chrome or Edge if you need to share game sound.`,
    );
  }

  if (capabilities.screenShare && !capabilities.windowPicking) {
    notes.push(
      `${capabilities.browserName} can only share an entire display, not a single window.`,
    );
  }

  if (!capabilities.speakerSelection) {
    notes.push(
      `${capabilities.browserName} does not let web pages choose an output device. Change your speaker in your operating system's sound settings.`,
    );
  }

  return notes;
}
