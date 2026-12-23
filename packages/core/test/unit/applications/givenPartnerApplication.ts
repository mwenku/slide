import { ConflictError, ForbiddenError, NotFoundError } from '@slide/core'
import type { PartnerApplication, PartnerApplicationConfig } from '../../../src/entities/PartnerApplication'
import type { ApplicationContext } from '../../../src/entities/Payment'
import { partnerIdentifierPattern } from '../givenPartner'

export const partnerApplicationCursor = {
    id: '00000000-0000-4000-8000-000000000002',
    createdAt: '2026-12-20T00:00:00.000Z',
}
export const encodedPartnerApplicationCursor =
    'eyJpZCI6IjAwMDAwMDAwLTAwMDAtNDAwMC04MDAwLTAwMDAwMDAwMDAwMiIsImNyZWF0ZWRBdCI6IjIwMjYtMTItMjBUMDA6MDA6MDAuMDAwWiJ9'

export function givenApplicationContext(input: Partial<ApplicationContext> = {}): ApplicationContext {
    return {
        partnerId: '10000000-0000-4000-8000-000000000001',
        applicationId: partnerApplicationCursor.id,
        ...input,
    }
}

export function givenPartnerApplication(input: Partial<PartnerApplication> = {}): PartnerApplication {
    const context = givenApplicationContext()
    return {
        id: context.applicationId,
        partnerId: context.partnerId,
        name: 'Partner Application',
        active: true,
        createdAt: new Date(partnerApplicationCursor.createdAt),
        ...input,
    }
}

export function givenPartnerApplications(applicationCount: number) {
    return Array.from({ length: applicationCount }, (application, applicationIndex) =>
        givenPartnerApplication({
            id: `00000000-0000-4000-8000-${String(applicationCount - applicationIndex).padStart(12, '0')}`,
        }),
    )
}

export function givenPartnerApplicationInput() {
    return { name: 'Partner Application' }
}

export function givenStoredPartnerApplication(partnerId: string, input: { name: string }) {
    return {
        id: expect.stringMatching(partnerIdentifierPattern),
        partnerId,
        name: input.name,
        active: true,
        createdAt: expect.any(Date),
    }
}

export function givenPartnerApplicationConfig(input: Partial<PartnerApplicationConfig> = {}): PartnerApplicationConfig {
    return {
        ...givenPartnerApplication(),
        collectionWebhookUrl: 'https://partner.example.com/collections',
        payoutWebhookUrl: 'https://partner.example.com/payouts',
        webhookSecretConfigured: true,
        collateral: 1234.56,
        reservedCollateral: 987.65,
        collectionFee: 0.25,
        payoutFee: 0.5,
        currency: 'ZMW',
        ...input,
    }
}

export function givenEncodedApplicationCursor(value: unknown) {
    return Buffer.from(JSON.stringify(value)).toString('base64url')
}

export function givenPartnerApplicationErrors(message: string) {
    return [new NotFoundError(), new ForbiddenError(), new ConflictError(), new Error(message)]
}
