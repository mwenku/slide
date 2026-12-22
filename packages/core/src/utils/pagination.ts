import { PartnerCursorSchema } from '../../../../apps/partners/zod-schemas'
import type { PartnerCursor } from '../entities/Partner'
import { ValidationError } from '../errors'

export function decodeCursor(cursor?: string): PartnerCursor | undefined {
    if (!cursor) {
        return undefined
    }
    try {
        if (!/^[A-Za-z0-9_-]+$/.test(cursor)) {
            throw new Error()
        }
        return PartnerCursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')))
    } catch {
        throw new ValidationError({ cursor: ['Invalid cursor'] })
    }
}

export function paginate<Item extends { id: string; createdAt: Date }>(records: Item[], limit: number) {
    const items = records.slice(0, limit)
    if (records.length <= limit) {
        return { items }
    }
    const lastItem = items[items.length - 1]
    const cursor = Buffer.from(
        JSON.stringify({ id: lastItem.id, createdAt: lastItem.createdAt.toISOString() }),
    ).toString('base64url')
    return { items, cursor }
}
