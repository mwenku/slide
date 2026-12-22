import type { CreatePartner, Partner } from '@slide/core'
import { createHash, randomUUID } from 'node:crypto'

export const partnerIdentifierPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
export const apiKeyPattern = /^slide_sk_[a-f0-9]{64}$/

export function givenPartner(input: Partial<Partner> = {}): Partner {
    return {
        id: randomUUID(),
        name: 'Partner',
        email: 'partner@example.com',
        active: true,
        createdAt: new Date('2026-12-20T00:00:00.000Z'),
        ...input,
    }
}

export function givenPartnerInput(): CreatePartner {
    return { name: 'Partner', email: 'partner@example.com' }
}

export function givenStoredPartner(input: CreatePartner) {
    return {
        id: expect.stringMatching(partnerIdentifierPattern),
        name: input.name,
        email: input.email,
        active: true,
        createdAt: expect.any(Date),
    }
}

export function givenStoredApiKey(apiKey?: string) {
    return {
        id: expect.stringMatching(partnerIdentifierPattern),
        digest:
            apiKey === undefined
                ? expect.stringMatching(/^[a-f0-9]{64}$/)
                : createHash('sha256').update(apiKey).digest('hex'),
        createdAt: expect.any(Date),
    }
}
