import { NotFoundError, ValidationError } from '@slide/core'
import { deletePartnerApplicationApiKey } from '../../../src/handlers/applications/deletePartnerApplicationApiKey'
import { getPartnerApplication } from '../../../src/handlers/applications/getPartnerApplication'
import { getPartnerApplications } from '../../../src/handlers/applications/getPartnerApplications'
import { patchPartnerApplication } from '../../../src/handlers/applications/patchPartnerApplication'
import { postPartnerApplication } from '../../../src/handlers/applications/postPartnerApplication'
import { postPartnerApplicationApiKey } from '../../../src/handlers/applications/postPartnerApplicationApiKey'
import { getPartnerConfig } from '../../../src/handlers/partner/getPartnerConfig'
import { patchPartnerConfig } from '../../../src/handlers/partner/patchPartnerConfig'
import { postPartnerApiKey } from '../../../src/handlers/partner/postPartnerApiKey'
import { logger } from '../../../src/logger'
import {
    expectApplicationError,
    expectNoApplicationRepositoryCalls,
    givenApplication,
    givenApplicationApiKey,
    givenApplicationConfig,
    givenApplicationContext,
    givenApplicationErrors,
    givenApplicationRepository,
    givenApplications,
    givenEncodedApplicationCursor,
    givenStoredApplication,
} from './givenApplications'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

beforeEach(() => jest.resetAllMocks())

const context = givenApplicationContext()
const invalidIdentifier = { appId: ['Invalid UUID'] }
type InvalidInput = { input: unknown; errors: Record<string, string[]> }

describe('postPartnerApplication', () => {
    it('creates an active application for the authenticated partner with a trimmed name', async () => {
        const repository = givenApplicationRepository()
        const application = givenApplication()
        repository.create.mockResolvedValueOnce(application)

        const response = await postPartnerApplication(context.partnerId, { name: ' Application ' }, repository)

        expect(response).toStrictEqual({ message: 'Ok', data: { application, apiKey: response.data.apiKey } })
        expect(response.data.apiKey).toMatch(/^slide_sk_[a-f0-9]{64}$/)
        expect(repository.create.mock.calls).toStrictEqual([
            [givenStoredApplication(context.partnerId, 'Application'), givenApplicationApiKey(response.data.apiKey)],
        ])
        expect(repository.rotateApiKey).not.toHaveBeenCalled()
    })

    it.each([
        { webhookUrl: 'https://example.com/webhook' },
        { collectionWebhookUrl: 'https://example.com/collection' },
        { payoutWebhookUrl: 'https://example.com/payout' },
        {
            collectionWebhookUrl: 'https://example.com/collection',
            payoutWebhookUrl: 'https://example.com/payout',
        },
    ])('generates and returns one signing secret when creating configured webhooks with %j', async (configuration) => {
        const repository = givenApplicationRepository()
        const application = givenApplication()
        repository.create.mockResolvedValueOnce(application)

        const response = await postPartnerApplication(
            context.partnerId,
            { name: 'Application', ...configuration },
            repository,
        )

        expect(response).toStrictEqual({
            message: 'Ok',
            data: { application, apiKey: response.data.apiKey, webhookSecret: response.data.webhookSecret },
        })
        expect(response.data.webhookSecret).toMatch(/^[a-f0-9]{64}$/)
        expect(repository.create.mock.calls).toStrictEqual([
            [
                givenStoredApplication(context.partnerId, 'Application'),
                givenApplicationApiKey(response.data.apiKey),
                { ...configuration, webhookSecret: response.data.webhookSecret },
            ],
        ])
    })

    it.each([
        { webhookUrl: 'https://example.com/webhook', webhookSecret: 's'.repeat(32) },
        {
            collectionWebhookUrl: 'https://example.com/collection',
            payoutWebhookUrl: 'https://example.com/payout',
            webhookSecret: 's'.repeat(32),
        },
        { webhookUrl: null },
        { collectionWebhookUrl: null, payoutWebhookUrl: null },
        { webhookSecret: 's'.repeat(32) },
    ])('does not return a signing secret for explicit or disabled webhook configuration %j', async (configuration) => {
        const repository = givenApplicationRepository()
        const application = givenApplication()
        repository.create.mockResolvedValueOnce(application)

        const response = await postPartnerApplication(
            context.partnerId,
            { name: 'Application', ...configuration },
            repository,
        )

        expect(response).toStrictEqual({ message: 'Ok', data: { application, apiKey: response.data.apiKey } })
        expect(repository.create.mock.calls).toStrictEqual([
            [
                givenStoredApplication(context.partnerId, 'Application'),
                givenApplicationApiKey(response.data.apiKey),
                configuration,
            ],
        ])
    })

    it.each<InvalidInput>([
        { input: { name: ' ' }, errors: { name: ['Too small: expected string to have >=1 characters'] } },
        {
            input: { name: 'Application', partnerId: context.partnerId },
            errors: { _root: ['Unrecognized key: "partnerId"'] },
        },
        { input: null, errors: { _root: ['Invalid input: expected object, received null'] } },
        {
            input: { name: 'Application', webhookUrl: 'http://example.com/webhook' },
            errors: { webhookUrl: ['Webhook URL must use HTTPS without credentials or fragments'] },
        },
        {
            input: { name: 'Application', webhookSecret: 's'.repeat(31) },
            errors: { webhookSecret: ['Too small: expected string to have >=32 characters'] },
        },
        {
            input: { name: 'Application', webhookUrl: null, collectionWebhookUrl: null },
            errors: { webhookUrl: ['webhookUrl cannot be combined with collectionWebhookUrl or payoutWebhookUrl'] },
        },
    ])('rejects invalid application details %j before writing', async ({ input, errors }) => {
        const repository = givenApplicationRepository()

        await expectApplicationError(
            postPartnerApplication(context.partnerId, input, repository),
            new ValidationError(errors),
        )
        expectNoApplicationRepositoryCalls(repository)
    })

    it.each(givenApplicationErrors('Application creation failed'))(
        'propagates an atomic creation failure %p',
        async (error) => {
            const repository = givenApplicationRepository()
            repository.create.mockRejectedValueOnce(error)

            await expect(postPartnerApplication(context.partnerId, { name: 'Application' }, repository)).rejects.toBe(
                error,
            )
            expect(repository.create.mock.calls).toStrictEqual([
                [givenStoredApplication(context.partnerId, 'Application'), givenApplicationApiKey()],
            ])
        },
    )

    it('propagates a configured application creation failure after generating its secret', async () => {
        const repository = givenApplicationRepository()
        const error = new Error('Configured application creation failed')
        repository.create.mockRejectedValueOnce(error)

        await expect(
            postPartnerApplication(
                context.partnerId,
                { name: 'Application', webhookUrl: 'https://example.com/webhook' },
                repository,
            ),
        ).rejects.toBe(error)
        expect(repository.create.mock.calls).toStrictEqual([
            [
                givenStoredApplication(context.partnerId, 'Application'),
                givenApplicationApiKey(),
                { webhookUrl: 'https://example.com/webhook', webhookSecret: expect.stringMatching(/^[a-f0-9]{64}$/) },
            ],
        ])
    })
})

describe('getPartnerApplications', () => {
    it.each([
        { query: {}, limit: 20 },
        { query: { limit: '1' }, limit: 1 },
        { query: { limit: '100' }, limit: 100 },
    ])('returns exactly the validated list limit without a continuation cursor %j', async ({ query, limit }) => {
        const repository = givenApplicationRepository()
        const applications = givenApplications(limit)
        repository.list.mockResolvedValueOnce(applications)

        await expect(getPartnerApplications(context.partnerId, query, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { apps: applications },
        })
        expect(repository.list.mock.calls).toStrictEqual([[context.partnerId, limit + 1, undefined]])
    })

    it('returns an empty application list without a cursor', async () => {
        const repository = givenApplicationRepository()
        repository.list.mockResolvedValueOnce([])

        await expect(getPartnerApplications(context.partnerId, {}, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { apps: [] },
        })
        expect(repository.list.mock.calls).toStrictEqual([[context.partnerId, 21, undefined]])
    })

    it('decodes an incoming cursor and returns the last included application cursor', async () => {
        const repository = givenApplicationRepository()
        const application = givenApplication()
        const nextApplication = givenApplication({ id: '00000000-0000-4000-8000-000000000003' })
        const cursor = { id: '00000000-0000-4000-8000-000000000004', createdAt: application.createdAt.toISOString() }
        const encodedCursor = givenEncodedApplicationCursor(cursor)
        const nextCursor = givenEncodedApplicationCursor({
            id: application.id,
            createdAt: application.createdAt.toISOString(),
        })
        repository.list.mockResolvedValueOnce([application, nextApplication])

        await expect(
            getPartnerApplications(context.partnerId, { limit: '1', cursor: encodedCursor }, repository),
        ).resolves.toStrictEqual({
            message: 'Ok',
            data: { apps: [application], cursor: nextCursor },
        })
        expect(repository.list.mock.calls).toStrictEqual([[context.partnerId, 2, cursor]])
    })

    it.each([1, 20, 100])('excludes the lookahead application for limit %i', async (limit) => {
        const repository = givenApplicationRepository()
        const applications = givenApplications(limit + 1)
        const returnedApplications = applications.slice(0, limit)
        const lastApplication = returnedApplications[limit - 1]
        const cursor = givenEncodedApplicationCursor({
            id: lastApplication.id,
            createdAt: lastApplication.createdAt.toISOString(),
        })
        repository.list.mockResolvedValueOnce(applications)

        await expect(
            getPartnerApplications(context.partnerId, { limit: String(limit) }, repository),
        ).resolves.toStrictEqual({
            message: 'Ok',
            data: { apps: returnedApplications, cursor },
        })
        expect(repository.list.mock.calls).toStrictEqual([[context.partnerId, limit + 1, undefined]])
    })

    it.each([
        ['2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'],
        ['2026-12-21T00:00:00.000Z', '2026-12-20T00:00:00.000Z', '2026-12-19T00:00:00.000Z'],
    ])(
        'continues from the last included ID and timestamp for %j',
        async (firstTimestamp, secondTimestamp, thirdTimestamp) => {
            const repository = givenApplicationRepository()
            const firstApplication = givenApplication({
                id: '00000000-0000-4000-8000-000000000004',
                createdAt: new Date(firstTimestamp),
            })
            const secondApplication = givenApplication({
                id: '00000000-0000-4000-8000-000000000003',
                createdAt: new Date(secondTimestamp),
            })
            const thirdApplication = givenApplication({ active: false, createdAt: new Date(thirdTimestamp) })
            const cursor = { id: secondApplication.id, createdAt: secondTimestamp }
            repository.list
                .mockResolvedValueOnce([firstApplication, secondApplication, thirdApplication])
                .mockResolvedValueOnce([thirdApplication])

            const firstPage = await getPartnerApplications(context.partnerId, { limit: '2' }, repository)
            const secondPage = await getPartnerApplications(
                context.partnerId,
                { limit: '2', cursor: firstPage.data.cursor },
                repository,
            )

            expect(firstPage).toStrictEqual({
                message: 'Ok',
                data: { apps: [firstApplication, secondApplication], cursor: givenEncodedApplicationCursor(cursor) },
            })
            expect(secondPage).toStrictEqual({ message: 'Ok', data: { apps: [thirdApplication] } })
            expect(repository.list.mock.calls).toStrictEqual([
                [context.partnerId, 3, undefined],
                [context.partnerId, 3, cursor],
            ])
        },
    )

    it.each<InvalidInput>([
        { input: { limit: '0' }, errors: { limit: ['Invalid string: must match pattern /^[1-9]\\d*$/'] } },
        { input: { limit: '101' }, errors: { limit: ['Too big: expected number to be <=100'] } },
        { input: { limit: 1 }, errors: { limit: ['Invalid input: expected string, received number'] } },
        { input: { cursor: '' }, errors: { cursor: ['Too small: expected string to have >=1 characters'] } },
        { input: { cursor: 'invalid' }, errors: { cursor: ['Invalid cursor'] } },
        { input: { offset: '0' }, errors: { _root: ['Unrecognized key: "offset"'] } },
    ])('rejects invalid list input %j before reading', async ({ input, errors }) => {
        const repository = givenApplicationRepository()

        await expectApplicationError(
            getPartnerApplications(context.partnerId, input, repository),
            new ValidationError(errors),
        )
        expectNoApplicationRepositoryCalls(repository)
    })

    it.each([
        '!',
        'abc+def',
        Buffer.from('not json').toString('base64url'),
        givenEncodedApplicationCursor(null),
        givenEncodedApplicationCursor([]),
        givenEncodedApplicationCursor({}),
        givenEncodedApplicationCursor({ id: 'invalid', createdAt: '2026-12-21T00:00:00.000Z' }),
        givenEncodedApplicationCursor({ id: context.applicationId, createdAt: 'invalid' }),
        givenEncodedApplicationCursor({ id: context.applicationId, createdAt: '2026-12-21T00:00:00Z' }),
        givenEncodedApplicationCursor({
            id: context.applicationId,
            createdAt: '2026-12-21T00:00:00.000Z',
            partnerId: context.partnerId,
        }),
    ])('rejects a malformed cursor %p before repository access', async (cursor) => {
        const repository = givenApplicationRepository()

        await expectApplicationError(
            getPartnerApplications(context.partnerId, { cursor }, repository),
            new ValidationError({ cursor: ['Invalid cursor'] }),
        )
        expectNoApplicationRepositoryCalls(repository)
    })

    it.each(givenApplicationErrors('Application list failed'))('propagates a listing failure %p', async (error) => {
        const repository = givenApplicationRepository()
        repository.list.mockRejectedValueOnce(error)

        await expect(getPartnerApplications(context.partnerId, {}, repository)).rejects.toBe(error)
        expect(repository.list.mock.calls).toStrictEqual([[context.partnerId, 21, undefined]])
    })
})

describe('getPartnerApplication', () => {
    it.each([true, false])('returns the complete application when active is %p', async (active) => {
        const repository = givenApplicationRepository()
        const application = givenApplication({ active })
        repository.get.mockResolvedValueOnce(application)

        await expect(
            getPartnerApplication(context.partnerId, context.applicationId, repository),
        ).resolves.toStrictEqual({
            message: 'Ok',
            data: { application },
        })
        expect(repository.get.mock.calls).toStrictEqual([[context]])
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
    })

    it.each(['', 'invalid', `${context.applicationId} `])(
        'rejects an invalid application identifier %p before reading',
        async (applicationId) => {
            const repository = givenApplicationRepository()

            await expectApplicationError(
                getPartnerApplication(context.partnerId, applicationId, repository),
                new ValidationError(invalidIdentifier),
            )
            expectNoApplicationRepositoryCalls(repository)
        },
    )

    it('returns the exact missing application error', async () => {
        const repository = givenApplicationRepository()
        repository.get.mockResolvedValueOnce(null)

        await expectApplicationError(
            getPartnerApplication(context.partnerId, context.applicationId, repository),
            new NotFoundError(),
        )
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Application lookup rejected for missing or unowned application', ...context }],
        ])
        expect(repository.get.mock.calls).toStrictEqual([[context]])
    })

    it.each(givenApplicationErrors('Application read failed'))(
        'propagates an application read failure %p',
        async (error) => {
            const repository = givenApplicationRepository()
            repository.get.mockRejectedValueOnce(error)

            await expect(getPartnerApplication(context.partnerId, context.applicationId, repository)).rejects.toBe(
                error,
            )
            expect(repository.get.mock.calls).toStrictEqual([[context]])
        },
    )
})

describe('patchPartnerApplication', () => {
    it.each([
        { body: { name: ' Renamed ' }, changes: { name: 'Renamed' } },
        { body: { active: false }, changes: { active: false } },
        { body: { active: true }, changes: { active: true } },
        { body: { name: ' Renamed ', active: false }, changes: { name: 'Renamed', active: false } },
        { body: { name: ' Renamed ', active: true }, changes: { name: 'Renamed', active: true } },
        {
            body: { webhookUrl: 'https://example.com/webhook', webhookSecret: 's'.repeat(32) },
            changes: { webhookUrl: 'https://example.com/webhook', webhookSecret: 's'.repeat(32) },
        },
        { body: { webhookUrl: null }, changes: { webhookUrl: null } },
        {
            body: { collectionWebhookUrl: 'https://example.com/collection' },
            changes: { collectionWebhookUrl: 'https://example.com/collection' },
        },
        {
            body: { payoutWebhookUrl: 'https://example.com/payout' },
            changes: { payoutWebhookUrl: 'https://example.com/payout' },
        },
        { body: { webhookSecret: 's'.repeat(32) }, changes: { webhookSecret: 's'.repeat(32) } },
        {
            body: { name: ' Renamed ', active: false, webhookUrl: null },
            changes: { name: 'Renamed', active: false, webhookUrl: null },
        },
    ])('forwards validated application changes %j', async ({ body, changes }) => {
        const repository = givenApplicationRepository()
        const application = givenApplication()
        repository.update.mockResolvedValueOnce(application)

        await expect(
            patchPartnerApplication(context.partnerId, context.applicationId, body, repository),
        ).resolves.toStrictEqual({
            message: 'Ok',
            data: { application },
        })
        expect(repository.update.mock.calls).toStrictEqual([[context, changes]])
        expect(repository.updateWebhookConfiguration).not.toHaveBeenCalled()
    })

    it.each<InvalidInput>([
        { input: {}, errors: { _root: ['At least one field is required'] } },
        { input: { name: ' ' }, errors: { name: ['Too small: expected string to have >=1 characters'] } },
        { input: { active: 'false' }, errors: { active: ['Invalid input: expected boolean, received string'] } },
        {
            input: { webhookUrl: 'http://example.com/webhook' },
            errors: { webhookUrl: ['Webhook URL must use HTTPS without credentials or fragments'] },
        },
        {
            input: { webhookSecret: 's'.repeat(31) },
            errors: { webhookSecret: ['Too small: expected string to have >=32 characters'] },
        },
        {
            input: { webhookUrl: null, payoutWebhookUrl: null },
            errors: { webhookUrl: ['webhookUrl cannot be combined with collectionWebhookUrl or payoutWebhookUrl'] },
        },
        {
            input: { active: false, partnerId: context.partnerId },
            errors: { _root: ['Unrecognized key: "partnerId"'] },
        },
    ])('rejects invalid application updates %j before writing', async ({ input, errors }) => {
        const repository = givenApplicationRepository()

        await expectApplicationError(
            patchPartnerApplication(context.partnerId, context.applicationId, input, repository),
            new ValidationError(errors),
        )
        expectNoApplicationRepositoryCalls(repository)
    })

    it('rejects an invalid update identifier before writing', async () => {
        const repository = givenApplicationRepository()

        await expectApplicationError(
            patchPartnerApplication(context.partnerId, 'invalid', { active: false }, repository),
            new ValidationError(invalidIdentifier),
        )
        expectNoApplicationRepositoryCalls(repository)
    })

    it.each(givenApplicationErrors('Application update failed'))('propagates update failure %p', async (error) => {
        const repository = givenApplicationRepository()
        repository.update.mockRejectedValueOnce(error)

        await expect(
            patchPartnerApplication(context.partnerId, context.applicationId, { active: false }, repository),
        ).rejects.toBe(error)
        expect(repository.update.mock.calls).toStrictEqual([[context, { active: false }]])
    })

    it('propagates the required signing secret error for a first webhook update', async () => {
        const repository = givenApplicationRepository()
        const input = { webhookUrl: 'https://example.com/webhook' }
        const error = new ValidationError({
            webhookSecret: ['Webhook secret is required when a webhook URL is configured'],
        })
        repository.update.mockRejectedValueOnce(error)

        await expectApplicationError(
            patchPartnerApplication(context.partnerId, context.applicationId, input, repository),
            error,
        )
        expect(repository.update.mock.calls).toStrictEqual([[context, input]])
        expect(repository.create).not.toHaveBeenCalled()
    })
})

describe('postPartnerApplicationApiKey', () => {
    it('returns the generated application key and stores its digest for the authenticated partner', async () => {
        const repository = givenApplicationRepository()
        repository.rotateApiKey.mockResolvedValueOnce(undefined)

        const response = await postPartnerApplicationApiKey(context.partnerId, context.applicationId, repository)

        expect(response).toStrictEqual({ message: 'Ok', data: { apiKey: response.data.apiKey } })
        expect(response.data.apiKey).toMatch(/^slide_sk_[a-f0-9]{64}$/)
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([
            [context, givenApplicationApiKey(response.data.apiKey), undefined],
        ])
        expect(repository.create).not.toHaveBeenCalled()
    })

    it.each(['', 'invalid', `${context.applicationId} `])(
        'rejects an invalid key rotation identifier %p before writing',
        async (applicationId) => {
            const repository = givenApplicationRepository()

            await expectApplicationError(
                postPartnerApplicationApiKey(context.partnerId, applicationId, repository),
                new ValidationError(invalidIdentifier),
            )
            expectNoApplicationRepositoryCalls(repository)
        },
    )

    it.each(givenApplicationErrors('Application key rotation failed'))(
        'propagates rotation failure %p',
        async (error) => {
            const repository = givenApplicationRepository()
            repository.rotateApiKey.mockRejectedValueOnce(error)

            await expect(
                postPartnerApplicationApiKey(context.partnerId, context.applicationId, repository),
            ).rejects.toBe(error)
            expect(repository.rotateApiKey.mock.calls).toStrictEqual([[context, givenApplicationApiKey(), undefined]])
        },
    )
})

describe('deletePartnerApplicationApiKey', () => {
    it('revokes keys for the selected application and returns empty response data', async () => {
        const repository = givenApplicationRepository()
        repository.revokeApiKey.mockResolvedValueOnce(undefined)

        await expect(
            deletePartnerApplicationApiKey(context.partnerId, context.applicationId, repository),
        ).resolves.toStrictEqual({ message: 'Ok', data: {} })
        expect(repository.revokeApiKey.mock.calls).toStrictEqual([[context]])
        expect(repository.rotateApiKey).not.toHaveBeenCalled()
    })

    it.each(['', 'invalid', `${context.applicationId} `])(
        'rejects an invalid revocation identifier %p before writing',
        async (applicationId) => {
            const repository = givenApplicationRepository()

            await expectApplicationError(
                deletePartnerApplicationApiKey(context.partnerId, applicationId, repository),
                new ValidationError(invalidIdentifier),
            )
            expectNoApplicationRepositoryCalls(repository)
        },
    )

    it.each(givenApplicationErrors('Application key revocation failed'))(
        'propagates revocation failure %p',
        async (error) => {
            const repository = givenApplicationRepository()
            repository.revokeApiKey.mockRejectedValueOnce(error)

            await expect(
                deletePartnerApplicationApiKey(context.partnerId, context.applicationId, repository),
            ).rejects.toBe(error)
            expect(repository.revokeApiKey.mock.calls).toStrictEqual([[context]])
        },
    )
})

describe('getPartnerConfig', () => {
    it.each([
        {},
        {
            active: false,
            collectionWebhookUrl: null,
            payoutWebhookUrl: null,
            webhookSecretConfigured: false,
            collateral: 0,
            reservedCollateral: 0,
            collectionFee: 0,
            payoutFee: 0,
        },
        { collateral: Number.MAX_SAFE_INTEGER / 100, reservedCollateral: Number.MAX_SAFE_INTEGER / 100 },
    ])('returns the complete safe config and numeric kwacha balances for %j', async (changes) => {
        const repository = givenApplicationRepository()
        const config = givenApplicationConfig(changes)
        repository.getConfig.mockResolvedValueOnce(config)

        await expect(getPartnerConfig(context, repository)).resolves.toStrictEqual({ message: 'Ok', data: { config } })
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        expect(repository.getConfig.mock.calls).toStrictEqual([[context]])
    })

    it('returns the exact missing application config error', async () => {
        const repository = givenApplicationRepository()
        repository.getConfig.mockResolvedValueOnce(null)

        await expectApplicationError(getPartnerConfig(context, repository), new NotFoundError())
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Application configuration lookup rejected for unavailable application', ...context }],
        ])
        expect(repository.getConfig.mock.calls).toStrictEqual([[context]])
    })

    it.each(givenApplicationErrors('Application config read failed'))(
        'propagates a config read failure %p',
        async (error) => {
            const repository = givenApplicationRepository()
            repository.getConfig.mockRejectedValueOnce(error)

            await expect(getPartnerConfig(context, repository)).rejects.toBe(error)
            expect(repository.getConfig.mock.calls).toStrictEqual([[context]])
        },
    )
})

describe('patchPartnerConfig', () => {
    it.each([
        { webhookUrl: 'https://example.com/webhook' },
        { webhookUrl: null },
        { collectionWebhookUrl: 'https://example.com/updated-collection' },
        { payoutWebhookUrl: 'https://example.com/updated-payout' },
        { collectionWebhookUrl: null },
        { payoutWebhookUrl: null },
        { collectionWebhookUrl: null, payoutWebhookUrl: null },
        { webhookSecret: 's'.repeat(32) },
        {
            collectionWebhookUrl: 'https://example.com/updated-collection',
            payoutWebhookUrl: 'https://example.com/updated-payout',
        },
        {
            collectionWebhookUrl: null,
            payoutWebhookUrl: 'https://example.com/updated-payout',
            webhookSecret: 's'.repeat(32),
        },
        {
            collectionWebhookUrl: 'https://example.com/updated-collection',
            payoutWebhookUrl: null,
            webhookSecret: 's'.repeat(32),
        },
        {
            collectionWebhookUrl: 'https://example.com/updated-collection',
            payoutWebhookUrl: 'https://example.com/updated-payout',
            webhookSecret: 's'.repeat(32),
        },
        { collectionWebhookUrl: null, payoutWebhookUrl: null, webhookSecret: 's'.repeat(32) },
    ])('forwards validated webhook configuration changes %j', async (body) => {
        const repository = givenApplicationRepository()
        const config = givenApplicationConfig({
            collectionWebhookUrl: null,
            payoutWebhookUrl: null,
            collateral: Number.MAX_SAFE_INTEGER / 100,
            reservedCollateral: Number.MAX_SAFE_INTEGER / 100,
        })
        repository.updateWebhookConfiguration.mockResolvedValueOnce(config)

        await expect(patchPartnerConfig(context, body, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { config },
        })
        expect(repository.updateWebhookConfiguration.mock.calls).toStrictEqual([[context, body]])
        expect(repository.update).not.toHaveBeenCalled()
    })

    it.each<InvalidInput>([
        { input: {}, errors: { _root: ['At least one field is required'] } },
        {
            input: { collectionWebhookUrl: 'invalid' },
            errors: { collectionWebhookUrl: ['Webhook URL must use HTTPS without credentials or fragments'] },
        },
        {
            input: { payoutWebhookUrl: 'http://example.com/webhook' },
            errors: { payoutWebhookUrl: ['Webhook URL must use HTTPS without credentials or fragments'] },
        },
        {
            input: { webhookSecret: 's'.repeat(31) },
            errors: { webhookSecret: ['Too small: expected string to have >=32 characters'] },
        },
        {
            input: { collectionWebhookUrl: null, collateral: '1' },
            errors: { _root: ['Unrecognized key: "collateral"'] },
        },
        {
            input: { webhookUrl: null, payoutWebhookUrl: null },
            errors: { webhookUrl: ['webhookUrl cannot be combined with collectionWebhookUrl or payoutWebhookUrl'] },
        },
    ])('rejects invalid config changes %j before writing', async ({ input, errors }) => {
        const repository = givenApplicationRepository()

        await expectApplicationError(patchPartnerConfig(context, input, repository), new ValidationError(errors))
        expectNoApplicationRepositoryCalls(repository)
    })

    it.each([
        ...givenApplicationErrors('Application config update failed'),
        new ValidationError({ webhookSecret: ['Webhook secret is required when a webhook URL is configured'] }),
    ])('propagates a config update failure %p', async (error) => {
        const repository = givenApplicationRepository()
        const body = { collectionWebhookUrl: 'https://example.com/collection' }
        repository.updateWebhookConfiguration.mockRejectedValueOnce(error)

        await expect(patchPartnerConfig(context, body, repository)).rejects.toBe(error)
        expect(repository.updateWebhookConfiguration.mock.calls).toStrictEqual([[context, body]])
    })
})

describe('postPartnerApiKey', () => {
    it('rotates the authenticated application key using its current credential identifier', async () => {
        const repository = givenApplicationRepository()
        const apiKeyId = '00000000-0000-4000-8000-000000000003'
        repository.rotateApiKey.mockResolvedValueOnce(undefined)

        const response = await postPartnerApiKey(context, apiKeyId, repository)

        expect(response).toStrictEqual({ message: 'Ok', data: { apiKey: response.data.apiKey } })
        expect(response.data.apiKey).toMatch(/^slide_sk_[a-f0-9]{64}$/)
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([
            [context, givenApplicationApiKey(response.data.apiKey), apiKeyId],
        ])
        expect(repository.revokeApiKey).not.toHaveBeenCalled()
    })

    it.each(givenApplicationErrors('Current application key rotation failed'))(
        'propagates authenticated rotation failure %p',
        async (error) => {
            const repository = givenApplicationRepository()
            const apiKeyId = '00000000-0000-4000-8000-000000000003'
            repository.rotateApiKey.mockRejectedValueOnce(error)

            await expect(postPartnerApiKey(context, apiKeyId, repository)).rejects.toBe(error)
            expect(repository.rotateApiKey.mock.calls).toStrictEqual([[context, givenApplicationApiKey(), apiKeyId]])
        },
    )
})
