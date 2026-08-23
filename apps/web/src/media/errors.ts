/**
 * Turning WebRTC failures into sentences a person can act on.
 *
 * getUserMedia and getDisplayMedia throw DOMExceptions whose `name` is meaningful and
 * whose `message` is not ("Permission denied", "Could not start video source"). Every
 * branch below maps a real, reachable failure to advice — brief §28 requires that we
 * never surface a raw error, and a message the user cannot act on is barely better.
 */

export type MediaErrorKind =
  | 'permission_denied'
  | 'device_missing'
  | 'device_busy'
  | 'unsupported'
  | 'insecure_context'
  | 'cancelled'
  | 'constraint_unsatisfiable'
  | 'connection'
  | 'unknown';

export interface DescribedMediaError {
  kind: MediaErrorKind;
  title: string;
  message: string;
  /** True when the user simply closed the picker — show nothing, it was not an error. */
  silent: boolean;
}

function isDomException(error: unknown): error is DOMException {
  return typeof DOMException !== 'undefined' && error instanceof DOMException;
}

export function describeMediaError(
  error: unknown,
  context: 'microphone' | 'camera' | 'screen',
): DescribedMediaError {
  const label =
    context === 'screen' ? 'Screen sharing' : context === 'camera' ? 'Camera' : 'Microphone';

  if (isDomException(error) || (error instanceof Error && 'name' in error)) {
    const name = (error as { name: string }).name;

    switch (name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError': {
        // Screen share raises NotAllowedError BOTH for "user clicked Cancel" and for
        // "browser policy forbids it". Cancelling is overwhelmingly the common case and
        // must not produce a scary red toast.
        if (context === 'screen') {
          return {
            kind: 'cancelled',
            title: 'Screen share cancelled',
            message: 'No screen was selected.',
            silent: true,
          };
        }
        return {
          kind: 'permission_denied',
          title: `${label} blocked`,
          message: `Your browser is blocking ${context} access. Click the padlock in the address bar, allow ${context}, then try again.`,
          silent: false,
        };
      }

      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return {
          kind: 'device_missing',
          title: `No ${context} found`,
          message: `We could not find a ${context} on this device. Plug one in and try again.`,
          silent: false,
        };

      case 'NotReadableError':
      case 'TrackStartError':
        return {
          kind: 'device_busy',
          title: `${label} unavailable`,
          message: `Another application is using your ${context}. Close it and try again.`,
          silent: false,
        };

      case 'OverconstrainedError':
      case 'ConstraintNotSatisfiedError':
        return {
          kind: 'constraint_unsatisfiable',
          title: 'Quality not supported',
          message:
            'Your hardware cannot deliver the requested resolution or frame rate. Try a lower quality preset.',
          silent: false,
        };

      case 'NotSupportedError':
      case 'TypeError':
        return {
          kind: 'unsupported',
          title: `${label} not supported`,
          message: `This browser does not support ${context === 'screen' ? 'screen sharing' : `${context} capture`}. Try Chrome, Edge or Firefox on a desktop.`,
          silent: false,
        };

      case 'AbortError':
        return {
          kind: 'cancelled',
          title: `${label} cancelled`,
          message: 'The request was interrupted.',
          silent: true,
        };

      case 'SecurityError':
        return {
          kind: 'insecure_context',
          title: 'Not a secure connection',
          message:
            'Browsers only allow capture over HTTPS. Ask your administrator to enable TLS, or use http://localhost for testing.',
          silent: false,
        };
    }
  }

  return {
    kind: 'unknown',
    title: `${label} failed`,
    message: 'Something went wrong starting that. Check your device settings and try again.',
    silent: false,
  };
}

/** Connection-level failures against LiveKit rather than the local hardware. */
export function describeConnectionError(error: unknown): DescribedMediaError {
  const message = error instanceof Error ? error.message : String(error);

  if (/token|unauthorized|permission|401|403/i.test(message)) {
    return {
      kind: 'connection',
      title: 'Could not join',
      message: 'Your access to this room was refused. Try reloading the page.',
      silent: false,
    };
  }

  if (/timeout|timed out|network|failed to connect|ECONN|websocket/i.test(message)) {
    return {
      kind: 'connection',
      title: 'Cannot reach the media server',
      message:
        'We could not connect to the voice server. Check your internet connection — if it persists, the server may be down or blocked by a firewall.',
      silent: false,
    };
  }

  if (/room.*(full|capacity)|maximum.*participants/i.test(message)) {
    return {
      kind: 'connection',
      title: 'Room is full',
      message: 'This room has reached its participant limit. Ask the owner to raise it.',
      silent: false,
    };
  }

  return {
    kind: 'connection',
    title: 'Connection problem',
    message: 'We lost contact with the media server. Retrying…',
    silent: false,
  };
}
