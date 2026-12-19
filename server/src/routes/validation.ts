import { z } from 'zod'

export const objectId = z.string().regex(/^[a-f\d]{24}$/i).toLowerCase()
export const pagination = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}
export const search = z.string().trim().max(120).optional()
export const literal = (q: string) => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
