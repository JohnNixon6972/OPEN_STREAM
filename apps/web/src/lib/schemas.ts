import { z } from 'zod';
import { INVITE, ROOM, USER, SCREEN_SHARE_QUALITY_IDS, FRAME_RATE_OPTIONS } from '@gameroom/config';

/**
 * Validation schemas shared by the browser and the server.
 *
 * The client uses these for instant form feedback; the server re-validates the exact same
 * schema before touching the database. Client-side validation is a convenience and is
 * never trusted — but sharing the definition means the two can never drift apart and show
 * a user a rule the server does not actually enforce.
 */

/** Control characters render as invisible junk and can forge newlines in log output. */
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

export const usernameSchema = z
  .string()
  .trim()
  .min(USER.usernameMinLength, `At least ${USER.usernameMinLength} characters.`)
  .max(USER.usernameMaxLength, `At most ${USER.usernameMaxLength} characters.`)
  .regex(
    USER.usernamePattern,
    'Letters, numbers, dots, dashes and underscores only, starting and ending with a letter or number.',
  );

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(USER.emailMaxLength)
  .pipe(z.email('Enter a valid email address.'));

export const passwordSchema = z
  .string()
  .min(USER.passwordMinLength, `Use at least ${USER.passwordMinLength} characters.`)
  .max(USER.passwordMaxLength, 'That password is too long.');

export const registerSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // No complexity rules on login: the stored password already passed them, and rejecting
  // a short input here would leak which accounts predate a policy change.
  password: z.string().min(1, 'Enter your password.'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const roomNameSchema = z
  .string()
  .trim()
  .min(ROOM.nameMinLength, 'Give the room a name.')
  .max(ROOM.nameMaxLength, `At most ${ROOM.nameMaxLength} characters.`)
  .refine((value) => !CONTROL_CHARS.test(value), {
    message: 'That name contains characters we cannot display.',
  });

export const createRoomSchema = z.object({
  name: roomNameSchema,
  maxParticipants: z
    .number()
    .int()
    .min(ROOM.maxParticipantsFloor)
    .max(ROOM.maxParticipantsCeiling)
    .default(ROOM.defaultMaxParticipants),
});
export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const updateRoomSchema = z
  .object({
    name: roomNameSchema.optional(),
    maxParticipants: z
      .number()
      .int()
      .min(ROOM.maxParticipantsFloor)
      .max(ROOM.maxParticipantsCeiling)
      .optional(),
  })
  .refine((value) => value.name !== undefined || value.maxParticipants !== undefined, {
    message: 'Nothing to update.',
  });
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;

export const createInviteSchema = z.object({
  expiresInHours: z
    .number()
    .int()
    .min(1)
    .max(INVITE.maxTtlHours)
    .nullable()
    .default(INVITE.defaultTtlHours),
  maxUses: z
    .number()
    .int()
    .min(1)
    .max(INVITE.maxUsesCeiling)
    .nullable()
    .default(INVITE.defaultMaxUses),
});
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

export const inviteCodeSchema = z
  .string()
  .trim()
  .min(8, 'That invite code looks wrong.')
  .max(64, 'That invite code looks wrong.');

export const kickMemberSchema = z.object({
  /** When true the user is also banned and cannot rejoin, even with a valid invite. */
  ban: z.boolean().default(false),
  reason: z.string().trim().max(200).optional(),
});
export type KickMemberInput = z.infer<typeof kickMemberSchema>;

export const livekitTokenSchema = z.object({
  roomId: z.string().min(1),
  /** Optional invite code, for a user joining a room they are not yet a member of. */
  inviteCode: inviteCodeSchema.optional(),
});
export type LiveKitTokenInput = z.infer<typeof livekitTokenSchema>;

export const screenShareQualitySchema = z.enum(SCREEN_SHARE_QUALITY_IDS);
export const frameRateSchema = z.union([
  z.literal(FRAME_RATE_OPTIONS[0]),
  z.literal(FRAME_RATE_OPTIONS[1]),
]);
