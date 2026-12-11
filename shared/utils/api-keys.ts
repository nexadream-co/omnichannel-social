import type { PermissionKey } from './permissions'

/**
 * Permissions a staff API key can be given. Only areas that have endpoints under /api/admin-api/v1 belong here:
 * add a key when its endpoints are added. Access control (roles, permissions, staff, API keys) never does.
 */
export const API_KEY_SCOPES = ['blog.read', 'blog.write'] as const satisfies readonly PermissionKey[]
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number]

export const API_KEY_PREFIX = 'sza_'
