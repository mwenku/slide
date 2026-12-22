import { createHash, randomBytes, randomUUID } from 'node:crypto'

export function digestApiKey(apiKey: string) {
    return createHash('sha256').update(apiKey).digest('hex')
}

export function generateApiKey() {
    const apiKey = `slide_sk_${randomBytes(32).toString('hex')}`
    return {
        apiKey,
        record: { id: randomUUID(), digest: digestApiKey(apiKey), createdAt: new Date() },
    }
}
