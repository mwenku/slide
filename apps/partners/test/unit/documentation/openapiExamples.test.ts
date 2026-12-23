import { EmptyBodySchema } from '@slide/core'
import { createOpenApiDocument } from '../../../src/documentation/openapi'
import { endpointSchemas } from '../../../src/middleware/endpointSchemas'
import {
    givenOpenApiEndpointSchema,
    givenOpenApiOperation,
    givenOpenApiOperations,
    givenOpenApiRequiredParameterExamples,
} from './givenOpenApi'

jest.mock('../../../src/database', () => ({ Database: class {} }))

describe('OpenAPI request examples', () => {
    it('provides a runtime-valid example for every supported JSON request body', () => {
        const operations = givenOpenApiOperations().filter(
            (operation) => operation.requestBody?.content['application/json'].example !== undefined,
        )
        const expectedOperationIds = [...endpointSchemas]
            .filter(([, schema]) => schema.body !== EmptyBodySchema && !schema.rawBody)
            .map(([handler]) => handler.name)
            .sort()

        expect(operations.map((operation) => operation.operationId).sort()).toStrictEqual(expectedOperationIds)
        for (const operation of operations) {
            const example = operation.requestBody!.content['application/json'].example

            expect(operation.requestBody!.content['application/json'].schema.examples).toStrictEqual([example])
            expect(givenOpenApiEndpointSchema(operation.operationId).body.parse(example)).toStrictEqual(example)
        }
    })

    it.each([
        { operationId: 'postAdminPartner', changes: { email: 'invalid' }, message: 'Invalid email address' },
        { operationId: 'patchAdminPartner', changes: { email: 'invalid' }, message: 'Invalid email address' },
        {
            operationId: 'postPartnerApplication',
            changes: { name: '' },
            message: 'Too small: expected string to have >=1 characters',
        },
        {
            operationId: 'patchPartnerApplication',
            changes: { name: '' },
            message: 'Too small: expected string to have >=1 characters',
        },
        {
            operationId: 'patchPartnerConfig',
            changes: { webhookSecret: 'fixture' },
            message: 'Too small: expected string to have >=32 characters',
        },
        {
            operationId: 'postCollection',
            changes: { amount: 1.005 },
            message: 'Amount must be representable as a positive whole number of ngwee',
        },
        {
            operationId: 'postPayout',
            changes: { amount: 1.005 },
            message: 'Amount must be representable as a positive whole number of ngwee',
        },
        {
            operationId: 'postCollection',
            changes: { phoneNumber: 'invalid-phone' },
            message: 'Invalid string: must match pattern /^\\+260\\d{9}$/',
        },
        {
            operationId: 'postPayout',
            changes: { phoneNumber: 'invalid-phone' },
            message: 'Invalid string: must match pattern /^\\+260\\d{9}$/',
        },
    ])('rejects invalid changes to the $operationId example', ({ operationId, changes, message }) => {
        const example = givenOpenApiOperation(operationId).requestBody!.content['application/json'].example
        const result = givenOpenApiEndpointSchema(operationId).body.safeParse({ ...example, ...changes })

        expect(result.success).toBe(false)
        expect(result.error?.issues.map((issue) => ({ path: issue.path, message: issue.message }))).toStrictEqual([
            { path: Object.keys(changes), message },
        ])
    })

    it('provides runtime-valid examples for every required path and header parameter', () => {
        for (const parameter of givenOpenApiRequiredParameterExamples()) {
            expect(parameter.schema.parse({ [parameter.name]: parameter.example })).toStrictEqual({
                [parameter.name]: parameter.name === 'phoneNumber' ? '260961234567' : parameter.example,
            })
        }
    })

    it.each(['', undefined, null])('rejects %p for every required parameter example', (example) => {
        for (const parameter of givenOpenApiRequiredParameterExamples()) {
            const result = parameter.schema.safeParse({ [parameter.name]: example })

            expect(result.success).toBe(false)
            expect(result.error?.issues.map((issue) => issue.path)).toStrictEqual([[parameter.name]])
        }
    })

    it('leaves all provider callback bodies without examples', () => {
        for (const [handler, schema] of endpointSchemas) {
            if (!schema.rawBody) continue

            expect(givenOpenApiOperation(handler.name).requestBody).toStrictEqual({
                required: false,
                content: { 'application/json': { schema: {} } },
            })
        }
    })

    it.each(['postPaymentReconciliation', 'postPaymentSubmissionRetry', 'postWebhookDeliveryRetry'])(
        'does not advertise a body that can alter financial outcomes through %s',
        (operationId) => {
            const operation = givenOpenApiOperation(operationId)
            const contract = givenOpenApiEndpointSchema(operationId)

            expect(operation.requestBody).toBeUndefined()
            expect(contract.body.safeParse({}).success).toBe(true)
            expect(contract.body.safeParse({ status: 'successful' }).success).toBe(false)
        },
    )

    it('keeps administrative examples out of the public document', () => {
        const publicOperations = givenOpenApiOperations(createOpenApiDocument())
        const administrativeOperationIds = givenOpenApiOperations()
            .filter((operation) => operation.security.some((requirement) => 'adminBearer' in requirement))
            .map((operation) => operation.operationId)

        expect(
            publicOperations.filter((operation) => administrativeOperationIds.includes(operation.operationId)),
        ).toStrictEqual([])
        expect(JSON.stringify(createOpenApiDocument()).match(/Example partner|partner@example\.com/)).toBeNull()
    })
})
