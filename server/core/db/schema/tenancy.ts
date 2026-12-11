import { sql } from 'drizzle-orm'
import { boolean, index, integer, jsonb, pgTable, smallint, text, uniqueIndex } from 'drizzle-orm/pg-core'
import type { WorkspaceWatermark } from '../../../../shared/media/edit-spec'
import { createdAt, id, tstz, updatedAt, workspaceRole, workspaceStatus } from './_shared'
import { users } from './creators'

export const workspaces = pgTable('workspaces', {
  id: id(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  timezone: text().notNull().default('Asia/Jakarta'),
  status: workspaceStatus().notNull().default('active'),
  suspendedAt: tstz(),
  suspendedReason: text(),
  dataConsentAcceptedAt: tstz(),
  onboardingCompletedAt: tstz(),
  downgradeResolvedAt: tstz(),
  entitlementsVersion: integer().notNull().default(0), // bumped by invalidateEntitlements(); part of the cache key
  deletedAt: tstz(),
  deleteRequestedAt: tstz(),
  niche: text(),
  affiliatePrograms: text().array().notNull().default(sql`'{}'::text[]`),
  watermark: jsonb().$type<WorkspaceWatermark>(), // the logo the media editor places with one tap
  milestones: jsonb().$type<Record<string, string>>().notNull().default({}), // key -> ISO time a first-time moment was reached (shared/utils/milestones.ts)
  postsPerWeek: smallint(), // Kalender weekly target; null = the default (shared/utils/planner.ts)
  starterTemplatesAt: tstz(), // when the starter captions were copied in (once; shared/utils/post-templates.ts)
  createdAt: createdAt(), updatedAt: updatedAt()
}, t => [index().on(t.status), index().on(t.deletedAt), index().on(t.createdAt)])

export const workspaceMembers = pgTable('workspace_members', {
  id: id(),
  workspaceId: text().notNull().references(() => workspaces.id),
  userId: text().notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: workspaceRole().notNull().default('owner'),
  isActive: boolean().notNull().default(true),
  invitedById: text(),
  createdAt: createdAt(), updatedAt: updatedAt()
}, t => [uniqueIndex().on(t.workspaceId, t.userId), index().on(t.userId), index().on(t.workspaceId)])

export const workspaceInvitations = pgTable('workspace_invitations', {
  id: id(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  email: text().notNull(), name: text(),
  role: workspaceRole().notNull().default('editor'),
  tokenHash: text().notNull().unique(),
  invitedById: text(),
  expiresAt: tstz().notNull(),
  acceptedAt: tstz(),
  revokedAt: tstz(),
  createdAt: createdAt(), updatedAt: updatedAt()
}, t => [uniqueIndex().on(t.workspaceId, t.email), index().on(t.workspaceId), index().on(t.email)])

/** One trial per normalized email address. */
export const trialClaims = pgTable('trial_claims', {
  id: id(),
  emailNormalized: text().notNull().unique(),
  workspaceId: text().notNull().unique().references(() => workspaces.id),
  createdAt: createdAt()
})

/**
 * Creator keys for /api/v1 and /api/mcp (staff keys are staff_api_keys). Only the SHA-256 of the key is stored; the key is shown once. A key acts as
 * the member who made it, with that member's current role, so removing or demoting them limits the key the same way.
 */
export const workspaceApiKeys = pgTable('workspace_api_keys', {
  id: id(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  userId: text().notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  keyHash: text().notNull().unique(),
  keyHint: text().notNull(), // the last 4 characters, so a key can be recognised in the list
  lastUsedAt: tstz(),
  revokedAt: tstz(),
  createdAt: createdAt()
}, t => [index().on(t.workspaceId)])
