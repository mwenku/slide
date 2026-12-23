import {
    CreatePartnerApplicationRequest,
    GetPartnerApplicationsQueryParams,
    PartnerApplicationParams,
    PatchPartnerApplicationRequest,
    PatchPartnerApplicationWebhookConfigurationRequest,
} from '@slide/core'
import type { ZodType } from 'zod'
import { ValidationError } from '../../../src/errors'
import { validateInput } from '../../../src/utils/validateInput'

const applicationId = '00000000-0000-4000-8000-000000000002'
const invalidName = { name: ['Too small: expected string to have >=1 characters'] }
const requiredField = { _root: ['At least one field is required'] }
const invalidWebhook = 'Webhook URL must use HTTPS without credentials or fragments'
const maximumWebhookUrl = `https://example.com/${'a'.repeat(2028)}`
type InvalidInput = { input: unknown; errors: Record<string, string[]> }
type ApplicationSchema = { name: string; schema: ZodType; application: { name?: string } }

function expectValidationError(schema: ZodType, input: unknown, validationErrors: Record<string, string[]>) {
    try {
        validateInput(schema, input)
    } catch (error) {
        expect(error).toBeInstanceOf(ValidationError)
        const validationError = error as ValidationError
        expect({ ...validationError, message: validationError.message }).toStrictEqual({
            statusCode: 400,
            message: 'Validation error',
            validationErrors,
        })
        return
    }
    throw new Error('Expected validation error')
}

describe('PartnerApplicationParams', () => {
    it('preserves a valid application identifier', () => {
        expect(validateInput(PartnerApplicationParams, { appId: applicationId })).toStrictEqual({
            appId: applicationId,
        })
    })

    it.each<InvalidInput>([
        { input: { appId: '' }, errors: { appId: ['Invalid UUID'] } },
        { input: { appId: 'invalid' }, errors: { appId: ['Invalid UUID'] } },
        { input: { appId: `${applicationId} ` }, errors: { appId: ['Invalid UUID'] } },
        { input: {}, errors: { appId: ['Invalid input: expected string, received undefined'] } },
        { input: { appId: null }, errors: { appId: ['Invalid input: expected string, received null'] } },
        { input: { appId: 1 }, errors: { appId: ['Invalid input: expected string, received number'] } },
        {
            input: { appId: applicationId, partnerId: applicationId },
            errors: { _root: ['Unrecognized key: "partnerId"'] },
        },
        { input: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid parameters %j', ({ input, errors }) => {
        expectValidationError(PartnerApplicationParams, input, errors)
    })
})

describe('CreatePartnerApplicationRequest', () => {
    it.each([' Application ', 'A', 'A'.repeat(120)])('trims a valid application name %p', (name) => {
        expect(validateInput(CreatePartnerApplicationRequest, { name })).toStrictEqual({ name: name.trim() })
    })

    it.each<InvalidInput>([
        { input: {}, errors: { name: ['Invalid input: expected string, received undefined'] } },
        { input: { name: '' }, errors: invalidName },
        { input: { name: ' \t\n' }, errors: invalidName },
        { input: { name: 'A'.repeat(121) }, errors: { name: ['Too big: expected string to have <=120 characters'] } },
        { input: { name: null }, errors: { name: ['Invalid input: expected string, received null'] } },
        { input: { name: 1 }, errors: { name: ['Invalid input: expected string, received number'] } },
        { input: { name: 'Application', active: true }, errors: { _root: ['Unrecognized key: "active"'] } },
        {
            input: { name: 'Application', partnerId: applicationId },
            errors: { _root: ['Unrecognized key: "partnerId"'] },
        },
        { input: null, errors: { _root: ['Invalid input: expected object, received null'] } },
        { input: [], errors: { _root: ['Invalid input: expected object, received array'] } },
    ])('rejects invalid creation details %j', ({ input, errors }) => {
        expectValidationError(CreatePartnerApplicationRequest, input, errors)
    })
})

describe('PatchPartnerApplicationRequest', () => {
    it.each([
        { input: { name: ' Renamed ' }, output: { name: 'Renamed' } },
        { input: { name: 'A' }, output: { name: 'A' } },
        { input: { name: 'A'.repeat(120) }, output: { name: 'A'.repeat(120) } },
        { input: { active: false }, output: { active: false } },
        { input: { active: true }, output: { active: true } },
        { input: { name: ' Renamed ', active: false }, output: { name: 'Renamed', active: false } },
    ])('preserves only validated changes %j', ({ input, output }) => {
        expect(validateInput(PatchPartnerApplicationRequest, input)).toStrictEqual(output)
    })

    it.each<InvalidInput>([
        { input: {}, errors: requiredField },
        { input: { name: undefined }, errors: requiredField },
        { input: { active: undefined }, errors: requiredField },
        { input: { name: undefined, active: undefined }, errors: requiredField },
        { input: { name: '' }, errors: invalidName },
        { input: { name: ' ' }, errors: invalidName },
        { input: { name: 'A'.repeat(121) }, errors: { name: ['Too big: expected string to have <=120 characters'] } },
        { input: { name: null }, errors: { name: ['Invalid input: expected string, received null'] } },
        { input: { name: 1 }, errors: { name: ['Invalid input: expected string, received number'] } },
        { input: { active: 'false' }, errors: { active: ['Invalid input: expected boolean, received string'] } },
        { input: { active: null }, errors: { active: ['Invalid input: expected boolean, received null'] } },
        {
            input: { name: '', active: 'false' },
            errors: { ...invalidName, active: ['Invalid input: expected boolean, received string'] },
        },
        { input: { active: false, id: applicationId }, errors: { _root: ['Unrecognized key: "id"'] } },
        { input: { name: 'Application', apiKey: 'plaintext' }, errors: { _root: ['Unrecognized key: "apiKey"'] } },
        { input: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid application changes %j', ({ input, errors }) => {
        expectValidationError(PatchPartnerApplicationRequest, input, errors)
    })
})

describe('GetPartnerApplicationsQueryParams', () => {
    it.each([
        { input: {}, output: { limit: 20 } },
        { input: { limit: '1' }, output: { limit: 1 } },
        { input: { limit: '100' }, output: { limit: 100 } },
        { input: { cursor: 'a' }, output: { limit: 20, cursor: 'a' } },
        { input: { limit: '1', cursor: 'a'.repeat(512) }, output: { limit: 1, cursor: 'a'.repeat(512) } },
    ])('parses list query values %j', ({ input, output }) => {
        expect(validateInput(GetPartnerApplicationsQueryParams, input)).toStrictEqual(output)
    })

    it.each(['', '0', '-1', '01', '1.5', '1e2', ' 1', '1 ', 'Infinity'])('rejects invalid limit syntax %p', (limit) => {
        expectValidationError(
            GetPartnerApplicationsQueryParams,
            { limit },
            {
                limit: ['Invalid string: must match pattern /^[1-9]\\d*$/'],
            },
        )
    })

    it.each<InvalidInput>([
        { input: { limit: '101' }, errors: { limit: ['Too big: expected number to be <=100'] } },
        { input: { limit: 20 }, errors: { limit: ['Invalid input: expected string, received number'] } },
        { input: { limit: ['20'] }, errors: { limit: ['Invalid input: expected string, received array'] } },
        { input: { limit: null }, errors: { limit: ['Invalid input: expected string, received null'] } },
        { input: { cursor: '' }, errors: { cursor: ['Too small: expected string to have >=1 characters'] } },
        {
            input: { cursor: 'a'.repeat(513) },
            errors: { cursor: ['Too big: expected string to have <=512 characters'] },
        },
        { input: { cursor: 1 }, errors: { cursor: ['Invalid input: expected string, received number'] } },
        { input: { cursor: null }, errors: { cursor: ['Invalid input: expected string, received null'] } },
        { input: { offset: '0' }, errors: { _root: ['Unrecognized key: "offset"'] } },
        { input: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid list queries %j', ({ input, errors }) => {
        expectValidationError(GetPartnerApplicationsQueryParams, input, errors)
    })
})

describe('PatchPartnerApplicationWebhookConfigurationRequest', () => {
    it.each([
        { webhookUrl: 'https://example.com/webhook' },
        { webhookUrl: maximumWebhookUrl },
        { webhookUrl: null },
        { collectionWebhookUrl: 'https://example.com/collection' },
        { payoutWebhookUrl: 'https://example.com/payout?source=partner' },
        { collectionWebhookUrl: maximumWebhookUrl },
        { payoutWebhookUrl: maximumWebhookUrl },
        { collectionWebhookUrl: null },
        { payoutWebhookUrl: null },
        { webhookSecret: 's'.repeat(32) },
        { webhookSecret: 's'.repeat(256) },
        { collectionWebhookUrl: null, payoutWebhookUrl: null, webhookSecret: 's'.repeat(32) },
        {
            collectionWebhookUrl: 'https://example.com/collection',
            payoutWebhookUrl: 'https://example.com/payout',
            webhookSecret: 's'.repeat(32),
        },
    ])('preserves valid webhook changes %j', (input) => {
        expect(validateInput(PatchPartnerApplicationWebhookConfigurationRequest, input)).toStrictEqual(input)
    })

    it.each(['webhookUrl', 'collectionWebhookUrl', 'payoutWebhookUrl'])('rejects unsafe %s values', (field) => {
        for (const value of [
            'http://example.com/webhook',
            'ftp://example.com/webhook',
            'https:example.com/webhook',
            'https:/example.com/webhook',
            'https://@example.com/webhook',
            'https://:@example.com/webhook',
            'https://example.com\\webhook',
            'https://user@example.com/webhook',
            'https://user:password@example.com/webhook',
            'https://example.com/webhook#fragment',
            'https://example.com/webhook#',
            ' https://example.com/webhook',
            'https://example.com/webhook ',
            'https://example.com/web hook',
            'https://exa\tmple.com/webhook',
            'https://exa\nmple.com/webhook',
        ]) {
            expectValidationError(
                PatchPartnerApplicationWebhookConfigurationRequest,
                { [field]: value },
                { [field]: [invalidWebhook] },
            )
        }
    })

    it.each(['webhookUrl', 'collectionWebhookUrl', 'payoutWebhookUrl'])(
        'rejects invalid %s types and lengths',
        (field) => {
            expectValidationError(
                PatchPartnerApplicationWebhookConfigurationRequest,
                { [field]: '' },
                { [field]: [invalidWebhook] },
            )
            expectValidationError(
                PatchPartnerApplicationWebhookConfigurationRequest,
                { [field]: 'invalid' },
                { [field]: [invalidWebhook] },
            )
            expectValidationError(
                PatchPartnerApplicationWebhookConfigurationRequest,
                { [field]: 1 },
                {
                    [field]: ['Invalid input: expected string, received number'],
                },
            )
            expectValidationError(
                PatchPartnerApplicationWebhookConfigurationRequest,
                { [field]: `${maximumWebhookUrl}a` },
                {
                    [field]: ['Too big: expected string to have <=2048 characters'],
                },
            )
        },
    )

    it.each<InvalidInput>([
        { input: {}, errors: requiredField },
        { input: { webhookUrl: undefined }, errors: requiredField },
        { input: { collectionWebhookUrl: undefined }, errors: requiredField },
        { input: { payoutWebhookUrl: undefined }, errors: requiredField },
        { input: { webhookSecret: undefined }, errors: requiredField },
        {
            input: { webhookSecret: '' },
            errors: { webhookSecret: ['Too small: expected string to have >=32 characters'] },
        },
        {
            input: { webhookSecret: 's'.repeat(31) },
            errors: { webhookSecret: ['Too small: expected string to have >=32 characters'] },
        },
        {
            input: { webhookSecret: 's'.repeat(257) },
            errors: { webhookSecret: ['Too big: expected string to have <=256 characters'] },
        },
        {
            input: { webhookSecret: null },
            errors: { webhookSecret: ['Invalid input: expected string, received null'] },
        },
        { input: { webhookSecret: 1 }, errors: { webhookSecret: ['Invalid input: expected string, received number'] } },
        {
            input: { collectionWebhookUrl: null, collateral: '1000' },
            errors: { _root: ['Unrecognized key: "collateral"'] },
        },
        {
            input: { payoutWebhookUrl: null, reservedCollateral: '0' },
            errors: { _root: ['Unrecognized key: "reservedCollateral"'] },
        },
        {
            input: { collectionWebhookUrl: null, webhookSecretConfigured: true },
            errors: { _root: ['Unrecognized key: "webhookSecretConfigured"'] },
        },
        { input: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid webhook changes %j', ({ input, errors }) => {
        expectValidationError(PatchPartnerApplicationWebhookConfigurationRequest, input, errors)
    })
})

describe.each<ApplicationSchema>([
    {
        name: 'CreatePartnerApplicationRequest',
        schema: CreatePartnerApplicationRequest,
        application: { name: 'Application' },
    },
    { name: 'PatchPartnerApplicationRequest', schema: PatchPartnerApplicationRequest, application: {} },
])('$name webhook configuration', ({ schema, application }) => {
    it.each([
        { webhookUrl: 'https://example.com/webhook' },
        { webhookUrl: null },
        { collectionWebhookUrl: 'https://example.com/collection' },
        { payoutWebhookUrl: 'https://example.com/payout' },
        { collectionWebhookUrl: null, payoutWebhookUrl: null },
        { webhookSecret: 's'.repeat(32) },
        { webhookSecret: 's'.repeat(256) },
        { webhookUrl: 'https://example.com/webhook', webhookSecret: 's'.repeat(32) },
        {
            collectionWebhookUrl: 'https://example.com/collection',
            payoutWebhookUrl: 'https://example.com/payout',
            webhookSecret: 's'.repeat(32),
        },
    ])('preserves valid webhook input %j', (configuration) => {
        const input = { ...application, ...configuration }

        expect(validateInput(schema, input)).toStrictEqual(input)
    })

    it.each(['webhookUrl', 'collectionWebhookUrl', 'payoutWebhookUrl'])('validates %s boundaries', (field) => {
        const input = { ...application, [field]: maximumWebhookUrl }

        expect(validateInput(schema, input)).toStrictEqual(input)
        expectValidationError(
            schema,
            { ...application, [field]: `${maximumWebhookUrl}a` },
            { [field]: ['Too big: expected string to have <=2048 characters'] },
        )
        expectValidationError(
            schema,
            { ...application, [field]: 'http://example.com/webhook' },
            { [field]: [invalidWebhook] },
        )
        expectValidationError(
            schema,
            { ...application, [field]: 1 },
            { [field]: ['Invalid input: expected string, received number'] },
        )
    })

    it.each([
        {
            input: { webhookSecret: 's'.repeat(31) },
            errors: { webhookSecret: ['Too small: expected string to have >=32 characters'] },
        },
        {
            input: { webhookSecret: 's'.repeat(257) },
            errors: { webhookSecret: ['Too big: expected string to have <=256 characters'] },
        },
        {
            input: { webhookSecret: null },
            errors: { webhookSecret: ['Invalid input: expected string, received null'] },
        },
    ])('rejects invalid signing secrets %j', ({ input, errors }) => {
        expectValidationError(schema, { ...application, ...input }, errors)
    })
})

describe.each<ApplicationSchema>([
    {
        name: 'CreatePartnerApplicationRequest',
        schema: CreatePartnerApplicationRequest,
        application: { name: 'Application' },
    },
    { name: 'PatchPartnerApplicationRequest', schema: PatchPartnerApplicationRequest, application: {} },
    {
        name: 'PatchPartnerApplicationWebhookConfigurationRequest',
        schema: PatchPartnerApplicationWebhookConfigurationRequest,
        application: {},
    },
])('$name configuration guards', ({ schema, application }) => {
    it.each([
        { webhookUrl: 'https://example.com/webhook', collectionWebhookUrl: 'https://example.com/collection' },
        { webhookUrl: 'https://example.com/webhook', payoutWebhookUrl: 'https://example.com/payout' },
        { webhookUrl: null, collectionWebhookUrl: null },
        { webhookUrl: null, payoutWebhookUrl: null },
    ])('rejects shorthand URLs mixed with per-type URLs %j', (configuration) => {
        expectValidationError(
            schema,
            { ...application, ...configuration },
            {
                webhookUrl: ['webhookUrl cannot be combined with collectionWebhookUrl or payoutWebhookUrl'],
            },
        )
    })

    it.each(['collateral', 'reservedCollateral', 'collectionFee', 'payoutFee'])(
        'rejects a public %s write',
        (field) => {
            expectValidationError(
                schema,
                { ...application, webhookUrl: null, [field]: '1' },
                { _root: [`Unrecognized key: "${field}"`] },
            )
        },
    )
})
