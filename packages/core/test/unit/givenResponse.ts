import {
    ApiKeyResponseSchema,
    CollectionResponseSchema,
    CollectionsResponseSchema,
    CreatePartnerApplicationResponseSchema,
    CreatePartnerResponseSchema,
    EmptyResponseSchema,
    ErrorResponseSchema,
    HealthResponseSchema,
    PartnerApplicationConfigResponseSchema,
    PartnerApplicationResponseSchema,
    PartnerApplicationsResponseSchema,
    PartnerResponseSchema,
    PartnersResponseSchema,
    PaymentSchema,
    PaymentWebhookSchema,
    PayoutResponseSchema,
    PayoutsResponseSchema,
    ProviderWebhookResponseSchema,
    TransactionResponseSchema,
    TransactionsResponseSchema,
    ValidationErrorResponseSchema,
} from '@slide/core'
import type { ZodType } from 'zod'
import { givenPartnerApplication, givenPartnerApplicationConfig } from './applications/givenPartnerApplication'
import { givenPartner } from './givenPartner'
import { givenEncodedPaymentCursor, givenPayment } from './payments/givenPayment'
import { givenTransaction } from './transactions/givenTransaction'

type ResponseCase = { name: string; schema: ZodType; response: Record<string, unknown> }
type ResponseField = { name: string; path: (string | number)[]; value: unknown }

export function givenResponseRecords() {
    const partner = givenPartner()
    const application = givenPartnerApplication()
    const configuration = givenPartnerApplicationConfig()
    const payment = givenPayment()
    const transaction = givenTransaction()

    return {
        partner: { ...partner, createdAt: partner.createdAt.toISOString() },
        application: { ...application, createdAt: application.createdAt.toISOString() },
        configuration: { ...configuration, createdAt: configuration.createdAt.toISOString() },
        payment: {
            ...payment,
            amount: payment.amount / 100,
            feeAmount: payment.feeAmount / 100,
            createdAt: payment.createdAt.toISOString(),
            updatedAt: payment.updatedAt.toISOString(),
        },
        transaction: {
            ...transaction,
            amount: transaction.amount / 100,
            feeAmount: transaction.feeAmount / 100,
            createdAt: transaction.createdAt.toISOString(),
        },
        apiKey: `slide_sk_${'a'.repeat(64)}`,
        cursor: givenEncodedPaymentCursor(),
    }
}

export function givenPaginatedResponseCases(): ResponseCase[] {
    const { partner, application, payment, transaction } = givenResponseRecords()

    return [
        {
            name: 'PartnersResponseSchema',
            schema: PartnersResponseSchema,
            response: { message: 'Ok', data: { partners: [partner] } },
        },
        {
            name: 'PartnerApplicationsResponseSchema',
            schema: PartnerApplicationsResponseSchema,
            response: { message: 'Ok', data: { apps: [application] } },
        },
        {
            name: 'CollectionsResponseSchema',
            schema: CollectionsResponseSchema,
            response: { message: 'Ok', data: { collections: [payment] } },
        },
        {
            name: 'PayoutsResponseSchema',
            schema: PayoutsResponseSchema,
            response: { message: 'Ok', data: { payouts: [{ ...payment, type: 'payout' }] } },
        },
        {
            name: 'TransactionsResponseSchema',
            schema: TransactionsResponseSchema,
            response: { message: 'Ok', data: { transactions: [transaction] } },
        },
    ]
}

export function givenResponseCases(): ResponseCase[] {
    const { partner, application, configuration, payment, transaction, apiKey } = givenResponseRecords()

    return [
        {
            name: 'PartnerResponseSchema',
            schema: PartnerResponseSchema,
            response: { message: 'Ok', data: { partner } },
        },
        {
            name: 'CreatePartnerResponseSchema',
            schema: CreatePartnerResponseSchema,
            response: { message: 'Ok', data: { partner, apiKey } },
        },
        { name: 'ApiKeyResponseSchema', schema: ApiKeyResponseSchema, response: { message: 'Ok', data: { apiKey } } },
        {
            name: 'PartnerApplicationResponseSchema',
            schema: PartnerApplicationResponseSchema,
            response: { message: 'Ok', data: { application } },
        },
        {
            name: 'CreatePartnerApplicationResponseSchema',
            schema: CreatePartnerApplicationResponseSchema,
            response: { message: 'Ok', data: { application, apiKey } },
        },
        {
            name: 'PartnerApplicationConfigResponseSchema',
            schema: PartnerApplicationConfigResponseSchema,
            response: { message: 'Ok', data: { config: configuration } },
        },
        { name: 'EmptyResponseSchema', schema: EmptyResponseSchema, response: { message: 'Ok', data: {} } },
        {
            name: 'CollectionResponseSchema',
            schema: CollectionResponseSchema,
            response: { message: 'Ok', data: { collection: payment } },
        },
        {
            name: 'PayoutResponseSchema',
            schema: PayoutResponseSchema,
            response: { message: 'Ok', data: { payout: { ...payment, type: 'payout' } } },
        },
        {
            name: 'TransactionResponseSchema',
            schema: TransactionResponseSchema,
            response: { message: 'Ok', data: { transaction } },
        },
        {
            name: 'ProviderWebhookResponseSchema',
            schema: ProviderWebhookResponseSchema,
            response: { message: 'Ok', data: { received: true } },
        },
        { name: 'HealthResponseSchema', schema: HealthResponseSchema, response: { status: 'ok', service: 'partners' } },
        { name: 'ErrorResponseSchema', schema: ErrorResponseSchema, response: { message: 'Not found' } },
        {
            name: 'ValidationErrorResponseSchema',
            schema: ValidationErrorResponseSchema,
            response: { message: 'Validation error', validationErrors: { name: ['Name is required'] } },
        },
        { name: 'PaymentSchema', schema: PaymentSchema, response: payment },
        {
            name: 'PaymentWebhookSchema',
            schema: PaymentWebhookSchema,
            response: { type: 'collection.successful', payment: { ...payment, status: 'successful' } },
        },
        ...givenPaginatedResponseCases(),
    ]
}

export function givenResponseFields(value: unknown, path: (string | number)[] = []): ResponseField[] {
    if (value === null || typeof value !== 'object') {
        return []
    }
    return Object.entries(value).flatMap(([key, fieldValue]) => {
        const fieldPath = [...path, Array.isArray(value) ? Number(key) : key]
        return [
            { name: fieldPath.join('.'), path: fieldPath, value: fieldValue },
            ...givenResponseFields(fieldValue, fieldPath),
        ]
    })
}

export function givenRequiredResponseFields(response: Record<string, unknown>) {
    return givenResponseFields(response).flatMap((field) => {
        if (typeof field.path[field.path.length - 1] === 'number') {
            return []
        }
        if (field.path[0] === 'validationErrors' && field.path.length > 1) {
            return []
        }
        return [field]
    })
}

export function givenStrictResponseObjects(response: Record<string, unknown>) {
    const fields: ResponseField[] = [{ name: 'response', path: [], value: response }, ...givenResponseFields(response)]

    return fields.flatMap((field) => {
        if (
            field.value === null ||
            typeof field.value !== 'object' ||
            Array.isArray(field.value) ||
            field.name === 'validationErrors'
        ) {
            return []
        }
        return [field]
    })
}

export function givenChangedResponse(response: Record<string, unknown>, path: (string | number)[], value: unknown) {
    if (path.length === 0) {
        return value
    }
    const changedResponse = structuredClone(response)
    let parent: Record<string | number, unknown> = changedResponse
    for (const key of path.slice(0, -1)) {
        parent = parent[key] as Record<string | number, unknown>
    }
    const field = path[path.length - 1]
    if (value === undefined) {
        delete parent[field]
        return changedResponse
    }
    parent[field] = value
    return changedResponse
}

export function givenWrongResponseType(value: unknown) {
    if (typeof value === 'string' || value === null) {
        return 1
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
        return String(value)
    }
    return null
}
