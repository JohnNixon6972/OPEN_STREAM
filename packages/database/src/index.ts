export { prisma } from './client';
export type { PrismaClient } from './client';
export * from './ids';

// Re-export the generated model types and enums so application code depends on
// @gameroom/database rather than reaching into @prisma/client directly. That keeps the
// ORM swappable and gives one obvious place to look for the domain types.
export {
  Prisma,
  RoomRole,
  type User,
  type Session,
  type Room,
  type RoomMember,
  type Invite,
  type RoomBan,
  type AuditLog,
} from '@prisma/client';
