import 'server-only';
import { prisma, newAuditId, type Prisma } from '@gameroom/database';
import { log } from './logger';

/**
 * Append-only audit trail.
 *
 * Two rules:
 *  1. Never blocks the request. An audit write failing must not turn a successful join
 *     into a 500, so every call is best-effort and logs on failure.
 *  2. Never records secrets. Invite codes, tokens and passwords are explicitly excluded;
 *     store the invite *id* instead of its code when you need to correlate.
 */

const logger = log('audit');

export type AuditAction =
  | 'user.register'
  | 'user.login'
  | 'user.login_failed'
  | 'user.logout'
  | 'room.create'
  | 'room.rename'
  | 'room.delete'
  | 'room.join'
  | 'room.leave'
  | 'room.kick'
  | 'room.ban'
  | 'invite.create'
  | 'invite.revoke'
  | 'invite.redeem'
  | 'livekit.token_issued'
  | 'livekit.token_denied';

export interface AuditEvent {
  action: AuditAction;
  actorId?: string | null;
  roomId?: string | null;
  targetUserId?: string | null;
  ipHash?: string | null;
  metadata?: Prisma.InputJsonValue;
}

export async function recordAudit(event: AuditEvent): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        id: newAuditId(),
        action: event.action,
        actorId: event.actorId ?? null,
        roomId: event.roomId ?? null,
        targetUserId: event.targetUserId ?? null,
        ipHash: event.ipHash ?? null,
        ...(event.metadata !== undefined ? { metadata: event.metadata } : {}),
      },
    });
  } catch (error) {
    logger.error(
      { err: error instanceof Error ? error.message : String(error), action: event.action },
      'failed to write audit event',
    );
  }
}
