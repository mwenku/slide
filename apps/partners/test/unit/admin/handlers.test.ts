import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@slide/core'
import { getAdminPartner } from '../../../src/handlers/admin/getAdminPartner'
import { getAdminPartners } from '../../../src/handlers/admin/getAdminPartners'
import { patchAdminPartner } from '../../../src/handlers/admin/patchAdminPartner'
import { postAdminGeneratePartnerApiKey } from '../../../src/handlers/admin/postAdminGeneratePartnerApiKey'
import { postAdminPartner } from '../../../src/handlers/admin/postAdminPartner'
import { logger } from '../../../src/logger'
import { givenPartner } from '../givenFixtures'
import {
    expectAdminError,
    expectNoRepositoryCalls,
    givenAdminApiKey,
    givenAdminRepository,
    givenEncodedAdminCursor,
    givenStoredAdminPartner,
} from './givenAdmin'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

beforeEach(() => jest.resetAllMocks())

const partnerId = '00000000-0000-4000-8000-000000000003'
const input = { name: 'Partner', email: 'partner@example.com' }
const maximumEmail = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com`
const invalidName = { name: ['Too small: expected string to have >=1 characters'] }
const invalidIdentifier = { partnerId: ['Invalid UUID'] }
const partnerCursor = { id: '00000000-0000-4000-8000-000000000002', createdAt: '2026-12-20T00:00:00.000Z' }
const encodedPartnerCursor =
    'eyJpZCI6IjAwMDAwMDAwLTAwMDAtNDAwMC04MDAwLTAwMDAwMDAwMDAwMiIsImNyZWF0ZWRBdCI6IjIwMjYtMTItMjBUMDA6MDA6MDAuMDAwWiJ9'
type InvalidBody = { body: unknown; errors: Record<string, string[]> }

describe('postAdminPartner', () => {
    it.each([
        { name: ' Partner ', email: input.email },
        { name: 'P', email: input.email },
        { name: 'P'.repeat(120), email: maximumEmail },
    ])('creates a partner with validated details %j', async ({ name, email }) => {
        const repository = givenAdminRepository()
        const partner = { ...givenPartner(), name: name.trim(), email }
        repository.create.mockResolvedValueOnce(partner)

        const response = await postAdminPartner({ name, email }, repository)

        expect(response).toStrictEqual({
            message: 'Ok',
            data: { partner, apiKey: expect.stringMatching(/^slide_sk_[a-f0-9]{64}$/) },
        })
        expect(repository.create.mock.calls).toStrictEqual([
            [givenStoredAdminPartner({ name: name.trim(), email }), givenAdminApiKey(response.data.apiKey)],
        ])
        expect(repository.create.mock.calls[0][1].digest).not.toBe(response.data.apiKey)
        expect(repository.get).not.toHaveBeenCalled()
        expect(repository.update).not.toHaveBeenCalled()
    })

    it.each<InvalidBody>([
        { body: { ...input, name: '' }, errors: invalidName },
        { body: { ...input, name: ' ' }, errors: invalidName },
        {
            body: { ...input, name: 'P'.repeat(121) },
            errors: { name: ['Too big: expected string to have <=120 characters'] },
        },
        { body: { ...input, name: 1 }, errors: { name: ['Invalid input: expected string, received number'] } },
        { body: { email: input.email }, errors: { name: ['Invalid input: expected string, received undefined'] } },
        { body: { name: input.name }, errors: { email: ['Invalid input: expected string, received undefined'] } },
        { body: { ...input, email: 'invalid' }, errors: { email: ['Invalid email address'] } },
        { body: { ...input, email: ' partner@example.com' }, errors: { email: ['Invalid email address'] } },
        { body: { ...input, email: null }, errors: { email: ['Invalid input: expected string, received null'] } },
        {
            body: { ...input, email: maximumEmail.replace('.com', 'a.com') },
            errors: { email: ['Too big: expected string to have <=254 characters'] },
        },
        { body: { name: '', email: 'invalid' }, errors: { ...invalidName, email: ['Invalid email address'] } },
        { body: { ...input, active: true }, errors: { _root: ['Unrecognized key: "active"'] } },
        { body: { ...input, id: partnerId }, errors: { _root: ['Unrecognized key: "id"'] } },
        { body: { ...input, apiKey: 'plaintext' }, errors: { _root: ['Unrecognized key: "apiKey"'] } },
        { body: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid creation input %j before writing', async ({ body, errors }) => {
        const repository = givenAdminRepository()

        await expectAdminError(postAdminPartner(body, repository), new ValidationError(errors))
        expectNoRepositoryCalls(repository)
    })

    it.each([new ConflictError(), new Error('create failed')])(
        'propagates a failed atomic creation %p',
        async (error) => {
            const repository = givenAdminRepository()
            repository.create.mockRejectedValueOnce(error)

            await expect(postAdminPartner(input, repository)).rejects.toBe(error)
            expect(repository.create.mock.calls).toStrictEqual([[givenStoredAdminPartner(input), givenAdminApiKey()]])
        },
    )
})

describe('getAdminPartner', () => {
    it.each([true, false])('returns the full safe partner response when active is %p', async (active) => {
        const repository = givenAdminRepository()
        const partner = { ...givenPartner(), id: partnerId, active }
        repository.get.mockResolvedValueOnce(partner)

        await expect(getAdminPartner(partnerId, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { partner },
        })
        expect(repository.get.mock.calls).toStrictEqual([[partnerId]])
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
    })

    it.each(['', 'invalid', `${partnerId} `])('rejects an invalid identifier %p before reading', async (identifier) => {
        const repository = givenAdminRepository()

        await expectAdminError(getAdminPartner(identifier, repository), new ValidationError(invalidIdentifier))
        expectNoRepositoryCalls(repository)
    })

    it('returns the exact missing partner error', async () => {
        const repository = givenAdminRepository()
        repository.get.mockResolvedValueOnce(null)

        await expectAdminError(getAdminPartner(partnerId, repository), new NotFoundError())
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Partner lookup rejected for missing partner', partnerId }],
        ])
        expect(repository.get.mock.calls).toStrictEqual([[partnerId]])
    })

    it('propagates a read failure', async () => {
        const repository = givenAdminRepository()
        const error = new Error('read failed')
        repository.get.mockRejectedValueOnce(error)

        await expect(getAdminPartner(partnerId, repository)).rejects.toBe(error)
        expect(repository.get.mock.calls).toStrictEqual([[partnerId]])
    })
})

describe('getAdminPartners', () => {
    it.each([
        { query: {}, limit: 20 },
        { query: { limit: '1' }, limit: 1 },
        { query: { limit: '100' }, limit: 100 },
    ])('returns a complete page without a cursor for list limits %j', async ({ query, limit }) => {
        const repository = givenAdminRepository()
        const partners = Array.from({ length: limit }, () => givenPartner())
        repository.list.mockResolvedValueOnce(partners)

        await expect(getAdminPartners(query, repository)).resolves.toStrictEqual({ message: 'Ok', data: { partners } })
        expect(repository.list.mock.calls).toStrictEqual([[limit + 1, undefined]])
    })

    it.each([1, 20, 100])('returns an empty list without a next cursor for limit %i', async (limit) => {
        const repository = givenAdminRepository()
        repository.list.mockResolvedValueOnce([])

        await expect(getAdminPartners({ limit: String(limit) }, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { partners: [] },
        })
        expect(repository.list.mock.calls).toStrictEqual([[limit + 1, undefined]])
    })

    it.each([1, 20, 100])('decodes the complete cursor for limit %i and includes inactive partners', async (limit) => {
        const repository = givenAdminRepository()
        const partner = { ...givenPartner(), active: false }
        repository.list.mockResolvedValueOnce([partner])

        await expect(
            getAdminPartners({ limit: String(limit), cursor: encodedPartnerCursor }, repository),
        ).resolves.toStrictEqual({
            message: 'Ok',
            data: { partners: [partner] },
        })
        expect(repository.list.mock.calls).toStrictEqual([[limit + 1, partnerCursor]])
    })

    it.each([1, 20, 100])(
        'excludes the lookahead partner and encodes the last included partner for limit %i',
        async (limit) => {
            const repository = givenAdminRepository()
            const lastPartner = { ...givenPartner(), id: partnerCursor.id }
            const partners = [...Array.from({ length: limit - 1 }, () => givenPartner()), lastPartner]
            const lookaheadPartner = { ...givenPartner(), id: '00000000-0000-4000-8000-000000000001' }
            repository.list.mockResolvedValueOnce([...partners, lookaheadPartner])

            await expect(getAdminPartners({ limit: String(limit) }, repository)).resolves.toStrictEqual({
                message: 'Ok',
                data: { partners, cursor: encodedPartnerCursor },
            })
            expect(repository.list.mock.calls).toStrictEqual([[limit + 1, undefined]])
        },
    )

    it('continues from the last included identifier when partner timestamps are equal', async () => {
        const repository = givenAdminRepository()
        const firstPartner = { ...givenPartner(), id: partnerId }
        const secondPartner = { ...givenPartner(), id: partnerCursor.id }
        const thirdPartner = { ...givenPartner(), id: '00000000-0000-4000-8000-000000000001', active: false }
        repository.list
            .mockResolvedValueOnce([firstPartner, secondPartner, thirdPartner])
            .mockResolvedValueOnce([thirdPartner])

        const firstPage = await getAdminPartners({ limit: '2' }, repository)
        const secondPage = await getAdminPartners({ limit: '2', cursor: firstPage.data.cursor }, repository)

        expect(firstPage).toStrictEqual({
            message: 'Ok',
            data: { partners: [firstPartner, secondPartner], cursor: encodedPartnerCursor },
        })
        expect(secondPage).toStrictEqual({ message: 'Ok', data: { partners: [thirdPartner] } })
        expect(repository.list.mock.calls).toStrictEqual([
            [3, undefined],
            [3, partnerCursor],
        ])
    })

    it('continues from the last included timestamp when partner timestamps differ', async () => {
        const repository = givenAdminRepository()
        const firstPartner = { ...givenPartner(), createdAt: new Date('2026-12-21T12:00:00.000Z') }
        const secondPartner = {
            ...givenPartner(),
            id: partnerCursor.id,
            createdAt: new Date('2026-12-20T10:00:00.000Z'),
        }
        const thirdPartner = { ...givenPartner(), createdAt: new Date('2026-12-19T09:00:00.000Z') }
        const cursor = { id: secondPartner.id, createdAt: '2026-12-20T10:00:00.000Z' }
        repository.list
            .mockResolvedValueOnce([firstPartner, secondPartner, thirdPartner])
            .mockResolvedValueOnce([thirdPartner])

        const firstPage = await getAdminPartners({ limit: '2' }, repository)
        const secondPage = await getAdminPartners({ limit: '2', cursor: firstPage.data.cursor }, repository)

        expect(firstPage).toStrictEqual({
            message: 'Ok',
            data: { partners: [firstPartner, secondPartner], cursor: givenEncodedAdminCursor(cursor) },
        })
        expect(secondPage).toStrictEqual({ message: 'Ok', data: { partners: [thirdPartner] } })
        expect(repository.list.mock.calls).toStrictEqual([
            [3, undefined],
            [3, cursor],
        ])
    })

    it.each(['', '0', '-1', '01', '1.5', '1e2', ' 1', '1 ', 'Infinity'])(
        'rejects an invalid limit string %p',
        async (limit) => {
            const repository = givenAdminRepository()

            await expectAdminError(
                getAdminPartners({ limit }, repository),
                new ValidationError({
                    limit: ['Invalid string: must match pattern /^[1-9]\\d*$/'],
                }),
            )
            expectNoRepositoryCalls(repository)
        },
    )

    it.each<{ query: unknown; errors: Record<string, string[]> }>([
        { query: { limit: '101' }, errors: { limit: ['Too big: expected number to be <=100'] } },
        { query: { limit: 20 }, errors: { limit: ['Invalid input: expected string, received number'] } },
        { query: { limit: ['20'] }, errors: { limit: ['Invalid input: expected string, received array'] } },
        { query: { cursor: '' }, errors: { cursor: ['Too small: expected string to have >=1 characters'] } },
        {
            query: { cursor: 'a'.repeat(513) },
            errors: { cursor: ['Too big: expected string to have <=512 characters'] },
        },
        { query: { cursor: 1 }, errors: { cursor: ['Invalid input: expected string, received number'] } },
        { query: { offset: '0' }, errors: { _root: ['Unrecognized key: "offset"'] } },
        { query: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid list input %j before reading', async ({ query, errors }) => {
        const repository = givenAdminRepository()

        await expectAdminError(getAdminPartners(query, repository), new ValidationError(errors))
        expectNoRepositoryCalls(repository)
    })

    it.each([
        'invalid',
        '!',
        '=',
        'abc+def',
        'abc/def',
        'abc def',
        'abc\ndef',
        'a',
        '____',
        Buffer.from('not json').toString('base64url'),
        givenEncodedAdminCursor(null),
        givenEncodedAdminCursor([]),
        givenEncodedAdminCursor(true),
        givenEncodedAdminCursor(123),
        givenEncodedAdminCursor('cursor'),
        givenEncodedAdminCursor({}),
        givenEncodedAdminCursor({ id: partnerCursor.id }),
        givenEncodedAdminCursor({ createdAt: partnerCursor.createdAt }),
        givenEncodedAdminCursor({ ...partnerCursor, id: 'partner-id' }),
        givenEncodedAdminCursor({ ...partnerCursor, id: 123 }),
        givenEncodedAdminCursor({ ...partnerCursor, createdAt: 'invalid-date' }),
        givenEncodedAdminCursor({ ...partnerCursor, createdAt: '2026-12-20' }),
        givenEncodedAdminCursor({ ...partnerCursor, createdAt: '2026-12-20T00:00:00Z' }),
        givenEncodedAdminCursor({ ...partnerCursor, createdAt: '2026-12-20T00:00:00.00Z' }),
        givenEncodedAdminCursor({ ...partnerCursor, createdAt: '2026-12-20T00:00:00.0000Z' }),
        givenEncodedAdminCursor({ ...partnerCursor, createdAt: '2026-12-20T00:00:00.000+00:00' }),
        givenEncodedAdminCursor({ ...partnerCursor, createdAt: 123 }),
        givenEncodedAdminCursor({ ...partnerCursor, extra: true }),
        givenEncodedAdminCursor({ ...partnerCursor, apiKey: `slide_sk_${'a'.repeat(64)}` }),
    ])('rejects a malformed cursor %p before reading', async (cursor) => {
        const repository = givenAdminRepository()

        await expectAdminError(
            getAdminPartners({ cursor }, repository),
            new ValidationError({ cursor: ['Invalid cursor'] }),
        )
        expectNoRepositoryCalls(repository)
    })

    it.each([undefined, encodedPartnerCursor])('propagates a list failure for cursor %p', async (cursor) => {
        const repository = givenAdminRepository()
        const error = new Error('list failed')
        repository.list.mockRejectedValueOnce(error)

        await expect(getAdminPartners({ cursor }, repository)).rejects.toBe(error)
        expect(repository.list.mock.calls).toStrictEqual([[21, cursor === undefined ? undefined : partnerCursor]])
    })
})

describe('patchAdminPartner', () => {
    const partnerUpdates = [
        { body: { name: ' Renamed ' }, changes: { name: 'Renamed' } },
        { body: { name: 'P' }, changes: { name: 'P' } },
        { body: { name: 'P'.repeat(120) }, changes: { name: 'P'.repeat(120) } },
        { body: { email: 'new@example.com' }, changes: { email: 'new@example.com' } },
        { body: { email: maximumEmail }, changes: { email: maximumEmail } },
        { body: { active: false }, changes: { active: false } },
        { body: { active: true }, changes: { active: true } },
        {
            body: { name: ' Renamed ', email: 'new@example.com', active: false },
            changes: { name: 'Renamed', email: 'new@example.com', active: false },
        },
    ]

    it.each(partnerUpdates)('forwards only validated partner changes %j', async ({ body, changes }) => {
        const repository = givenAdminRepository()
        const partner = { ...givenPartner(), id: partnerId, ...changes }
        repository.update.mockResolvedValueOnce(partner)

        await expect(patchAdminPartner(partnerId, body, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { partner },
        })
        expect(repository.update.mock.calls).toStrictEqual([[partnerId, changes]])
        expect(repository.rotateApiKey).not.toHaveBeenCalled()
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
    })

    it.each<InvalidBody>([
        { body: {}, errors: { _root: ['At least one field is required'] } },
        { body: { name: undefined }, errors: { _root: ['At least one field is required'] } },
        { body: { name: ' ' }, errors: invalidName },
        { body: { name: 'P'.repeat(121) }, errors: { name: ['Too big: expected string to have <=120 characters'] } },
        { body: { email: 'invalid' }, errors: { email: ['Invalid email address'] } },
        {
            body: { email: maximumEmail.replace('.com', 'a.com') },
            errors: { email: ['Too big: expected string to have <=254 characters'] },
        },
        { body: { email: ' partner@example.com' }, errors: { email: ['Invalid email address'] } },
        { body: { email: null }, errors: { email: ['Invalid input: expected string, received null'] } },
        { body: { name: null }, errors: { name: ['Invalid input: expected string, received null'] } },
        { body: { active: 'false' }, errors: { active: ['Invalid input: expected boolean, received string'] } },
        { body: { active: null }, errors: { active: ['Invalid input: expected boolean, received null'] } },
        { body: { name: 'Partner', id: partnerId }, errors: { _root: ['Unrecognized key: "id"'] } },
        { body: { active: false, apiKey: 'plaintext' }, errors: { _root: ['Unrecognized key: "apiKey"'] } },
        { body: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid updates %j before writing', async ({ body, errors }) => {
        const repository = givenAdminRepository()

        await expectAdminError(patchAdminPartner(partnerId, body, repository), new ValidationError(errors))
        expectNoRepositoryCalls(repository)
    })

    it('rejects an invalid update identifier before writing', async () => {
        const repository = givenAdminRepository()

        await expectAdminError(
            patchAdminPartner('invalid', { active: false }, repository),
            new ValidationError(invalidIdentifier),
        )
        expectNoRepositoryCalls(repository)
    })

    it.each(partnerUpdates)('returns the exact missing partner error for update %j', async ({ body, changes }) => {
        const repository = givenAdminRepository()
        repository.update.mockResolvedValueOnce(null)

        await expectAdminError(patchAdminPartner(partnerId, body, repository), new NotFoundError())
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Partner update rejected for missing partner', partnerId }],
        ])
        expect(repository.update.mock.calls).toStrictEqual([[partnerId, changes]])
    })

    it.each([new ConflictError(), new Error('update failed')])('propagates an update failure %p', async (error) => {
        const repository = givenAdminRepository()
        repository.update.mockRejectedValueOnce(error)

        await expect(patchAdminPartner(partnerId, { active: false }, repository)).rejects.toBe(error)
        expect(repository.update.mock.calls).toStrictEqual([[partnerId, { active: false }]])
    })
})

describe('postAdminGeneratePartnerApiKey', () => {
    it('returns only the new key and stores its complete digest record for the requested partner', async () => {
        const repository = givenAdminRepository()
        repository.rotateApiKey.mockResolvedValueOnce('rotated')

        const response = await postAdminGeneratePartnerApiKey(partnerId, repository)

        expect(response).toStrictEqual({
            message: 'Ok',
            data: { apiKey: expect.stringMatching(/^slide_sk_[a-f0-9]{64}$/) },
        })
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([[partnerId, givenAdminApiKey(response.data.apiKey)]])
        expect(repository.rotateApiKey.mock.calls[0][1].digest).not.toBe(response.data.apiKey)
        expect(repository.update).not.toHaveBeenCalled()
        expect(repository.create).not.toHaveBeenCalled()
    })

    it.each(['', 'invalid', `${partnerId} `])(
        'rejects an invalid rotation identifier %p before writing',
        async (identifier) => {
            const repository = givenAdminRepository()

            await expectAdminError(
                postAdminGeneratePartnerApiKey(identifier, repository),
                new ValidationError(invalidIdentifier),
            )
            expectNoRepositoryCalls(repository)
        },
    )

    it.each([
        { result: 'notFound', error: new NotFoundError() },
        { result: 'inactive', error: new ForbiddenError() },
    ])('rejects rotation when the partner is $result', async ({ result, error }) => {
        const repository = givenAdminRepository()
        repository.rotateApiKey.mockResolvedValueOnce(result)

        await expectAdminError(postAdminGeneratePartnerApiKey(partnerId, repository), error)
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([[partnerId, givenAdminApiKey()]])
        expect(repository.update).not.toHaveBeenCalled()
    })

    it.each([new ConflictError(), new Error('rotation failed')])(
        'propagates a repository failure %p',
        async (error) => {
            const repository = givenAdminRepository()
            repository.rotateApiKey.mockRejectedValueOnce(error)

            await expect(postAdminGeneratePartnerApiKey(partnerId, repository)).rejects.toBe(error)
            expect(repository.rotateApiKey.mock.calls).toStrictEqual([[partnerId, givenAdminApiKey()]])
        },
    )
})
