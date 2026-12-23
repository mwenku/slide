import type {
    ApplicationContext,
    PartnerApplication,
    PartnerApplicationConfig,
    PartnerApplicationRepository,
} from '@slide/core'
import { ConflictError, ForbiddenError, NotFoundError } from '@slide/core'

export {
    expectAdminError as expectApplicationError,
    givenAdminApiKey as givenApplicationApiKey,
} from '../admin/givenAdmin'

export function givenApplicationContext(): ApplicationContext {
    return {
        partnerId: '00000000-0000-4000-8000-000000000001',
        applicationId: '00000000-0000-4000-8000-000000000002',
    }
}

export function givenApplication(changes: Partial<PartnerApplication> = {}): PartnerApplication {
    const context = givenApplicationContext()
    return {
        id: context.applicationId,
        partnerId: context.partnerId,
        name: 'Application',
        active: true,
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
        ...changes,
    }
}

export function givenApplications(applicationCount: number) {
    return Array.from({ length: applicationCount }, (application, applicationIndex) =>
        givenApplication({
            id: `00000000-0000-4000-8000-${String(applicationCount - applicationIndex).padStart(12, '0')}`,
            active: applicationIndex !== 0,
        }),
    )
}

export function givenEncodedApplicationCursor(value: unknown) {
    return Buffer.from(JSON.stringify(value)).toString('base64url')
}

export function givenApplicationErrors(message: string) {
    return [new NotFoundError(), new ForbiddenError(), new ConflictError(), new Error(message)]
}

export function givenStoredApplication(partnerId: string, name: string) {
    return {
        id: expect.stringMatching(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/),
        partnerId,
        name,
        active: true,
        createdAt: expect.any(Date),
    }
}

export function givenApplicationConfig(changes: Partial<PartnerApplicationConfig> = {}): PartnerApplicationConfig {
    return {
        ...givenApplication(),
        collectionWebhookUrl: 'https://example.com/collection',
        payoutWebhookUrl: null,
        webhookSecretConfigured: true,
        collateral: 1000,
        reservedCollateral: 100,
        collectionFee: 10,
        payoutFee: 20,
        currency: 'ZMW',
        ...changes,
    }
}

export function givenApplicationRepository() {
    return {
        create: jest.fn(),
        get: jest.fn(),
        list: jest.fn(),
        update: jest.fn(),
        getConfig: jest.fn(),
        updateWebhookConfiguration: jest.fn(),
        rotateApiKey: jest.fn(),
        revokeApiKey: jest.fn(),
    }
}

export function expectNoApplicationRepositoryCalls(repository: PartnerApplicationRepository) {
    for (const method of Object.values(repository)) {
        expect(method).not.toHaveBeenCalled()
    }
}
