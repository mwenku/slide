import type { PaymentType } from '@slide/core'
import { ConflictError, ServiceUnavailableError, validateInput } from '@slide/core'
import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { OperatorToken, readOperatorJsonResponse, type OperatorTokenDependencies } from '../../utils/operatorToken'

export type MtnCredentials = {
    userId: string
    credential: string
    subscriptionKey: string
}

export type MtnClientParams = {
    environment: string
    collection?: MtnCredentials
    payout?: MtnCredentials
    callbackHost?: string
}

const apiUserIdSchema = z
    .object({
        apiUserId: z
            .string()
            .refine(
                (value) =>
                    value.length === 36 &&
                    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value),
                { message: 'Invalid UUID' },
            ),
    })
    .strict()
const apiUserRequestSchema = z
    .object({
        providerCallbackHost: z
            .string()
            .max(253)
            .refine(
                (value) =>
                    value.trim() === value &&
                    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value),
                { message: 'Expected a hostname without a scheme, port, or path' },
            )
            .optional(),
    })
    .strict()
const apiKeyResponseSchema = z
    .object({
        apiKey: z
            .string()
            .min(1)
            .max(4096)
            .refine((value) => !/[^\x21-\x7E]/.test(value)),
    })
    .strict()
const credentialSchema = z
    .string()
    .min(1)
    .refine((value) => !/[\s\u0000-\u001f\u007f-\u009f]/.test(value))
const credentialsSchema = z
    .object({
        userId: credentialSchema.refine((value) => !value.includes(':')),
        credential: credentialSchema,
        subscriptionKey: credentialSchema,
    })
    .strict()
const paymentTypeSchema = z.enum(['collection', 'payout'])
const authenticationParamsSchema = z
    .object({
        environment: z.enum(['sandbox', 'production']),
        type: paymentTypeSchema,
    })
    .strict()
const sandboxParamsSchema = authenticationParamsSchema.extend({ environment: z.literal('sandbox') })

export class MtnClient {
    private readonly params: MtnClientParams
    private readonly tokens: Partial<Record<PaymentType, OperatorToken>> = {}

    constructor(
        params: MtnClientParams = {
            environment: process.env.MTN_ENVIRONMENT ?? '',
            collection: {
                userId: process.env.MTN_COLLECTION_USER_ID ?? '',
                credential: process.env.MTN_COLLECTION_CREDENTIAL ?? '',
                subscriptionKey: process.env.MTN_COLLECTION_SUBSCRIPTION_KEY ?? '',
            },
            payout: {
                userId: process.env.MTN_PAYOUT_USER_ID ?? '',
                credential: process.env.MTN_PAYOUT_CREDENTIAL ?? '',
                subscriptionKey: process.env.MTN_PAYOUT_SUBSCRIPTION_KEY ?? '',
            },
            callbackHost: process.env.MTN_CALLBACK_HOST || undefined,
        },
        private readonly dependencies: OperatorTokenDependencies = { fetch, now: Date.now },
    ) {
        this.params = Object.freeze({
            environment: params.environment,
            collection: params.collection && Object.freeze({ ...params.collection }),
            payout: params.payout && Object.freeze({ ...params.payout }),
            callbackHost: params.callbackHost,
        })
    }

    async getAccessToken(type: PaymentType): Promise<string> {
        const params = authenticationParamsSchema.safeParse({ environment: this.params.environment, type })
        if (!params.success) {
            throw new ServiceUnavailableError('mtn authentication is not configured')
        }

        const existingToken = this.tokens[type]
        if (existingToken) {
            return existingToken.getAccessToken()
        }

        const parsedCredentials = credentialsSchema.safeParse(this.params[type])
        if (!parsedCredentials.success) {
            throw new ServiceUnavailableError('mtn authentication is not configured')
        }

        const credentials = parsedCredentials.data
        const { environment } = params.data
        const baseUrl =
            environment === 'sandbox' ? 'https://sandbox.momodeveloper.mtn.com' : 'https://momoapi.momo.africa'
        const product = type === 'collection' ? 'collection' : 'disbursement'
        const tokenPath =
            environment === 'sandbox' && type === 'collection' ? '/collection/token/' : `/${product}/token`
        const token = new OperatorToken(
            'mtn',
            {
                url: `${baseUrl}${tokenPath}`,
                headers: {
                    Authorization: `Basic ${Buffer.from(`${credentials.userId}:${credentials.credential}`).toString('base64')}`,
                    'Ocp-Apim-Subscription-Key': credentials.subscriptionKey,
                    'X-Target-Environment': environment === 'sandbox' ? 'sandbox' : 'mtnzambia',
                },
            },
            this.dependencies,
        )
        this.tokens[type] = token
        return token.getAccessToken()
    }

    invalidateAccessToken(type: PaymentType): void {
        if (!paymentTypeSchema.safeParse(type).success) {
            return
        }
        this.tokens[type]?.invalidateAccessToken()
    }

    async createSandboxApiUser(type: PaymentType, apiUserId: string = randomUUID()) {
        const subscriptionKey = this.getSandboxSubscriptionKey(type)
        validateInput(apiUserIdSchema, { apiUserId })
        const body = validateInput(apiUserRequestSchema, { providerCallbackHost: this.params.callbackHost })
        const response = await this.requestSandbox(subscriptionKey, '/v1_0/apiuser', apiUserId, body)
        await response.body?.cancel().catch(() => undefined)
        return { apiUserId }
    }

    async createSandboxApiKey(type: PaymentType, apiUserId: string): Promise<string> {
        const subscriptionKey = this.getSandboxSubscriptionKey(type)
        validateInput(apiUserIdSchema, { apiUserId })
        const response = await this.requestSandbox(subscriptionKey, `/v1_0/apiuser/${apiUserId}/apikey`)
        try {
            const body = apiKeyResponseSchema.parse(await readOperatorJsonResponse(response))
            return body.apiKey
        } catch {
            throw new ServiceUnavailableError('mtn sandbox provisioning failed')
        }
    }

    private getSandboxSubscriptionKey(type: PaymentType) {
        if (!sandboxParamsSchema.safeParse({ environment: this.params.environment, type }).success) {
            throw new ServiceUnavailableError('mtn sandbox provisioning is not configured')
        }
        return this.params[type]?.subscriptionKey ?? ''
    }

    private async requestSandbox(
        subscriptionKey: string,
        path: string,
        referenceId?: string,
        body?: { providerCallbackHost?: string },
    ) {
        if (!credentialSchema.safeParse(subscriptionKey).success) {
            throw new ServiceUnavailableError('mtn sandbox provisioning is not configured')
        }
        try {
            const response = await this.dependencies.fetch(`https://sandbox.momodeveloper.mtn.com${path}`, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Ocp-Apim-Subscription-Key': subscriptionKey,
                    ...(referenceId && { 'X-Reference-Id': referenceId }),
                    ...(body && { 'Content-Type': 'application/json' }),
                },
                ...(body && { body: JSON.stringify(body) }),
                redirect: 'error',
                cache: 'no-store',
                signal: AbortSignal.timeout(10000),
            })
            if (response.status !== 201) {
                await response.body?.cancel().catch(() => undefined)
                if (response.status === 409) {
                    throw new ConflictError('MTN sandbox resource already exists')
                }
                throw new Error()
            }
            return response
        } catch (error) {
            if (error instanceof ConflictError) {
                throw error
            }
            throw new ServiceUnavailableError('mtn sandbox provisioning failed')
        }
    }
}
