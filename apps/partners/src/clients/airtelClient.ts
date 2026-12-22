import { ServiceUnavailableError } from '@slide/core'
import { z } from 'zod'
import type { OperatorTokenDependencies } from '../../utils/operatorToken'
import { OperatorToken } from '../../utils/operatorToken'

export type AirtelClientParams = {
    tokenUrl: string
    clientId: string
    clientSecret: string
}

const credentialSchema = z.string().refine((value) => value.trim().length > 0 && !/[\x00-\x1F\x7F]/.test(value))
const authenticationParamsSchema = z
    .object({
        tokenUrl: z.string().min(1),
        clientId: credentialSchema,
        clientSecret: credentialSchema,
    })
    .strict()
const tokenRequestSchema = z
    .object({
        client_id: credentialSchema,
        client_secret: credentialSchema,
        grant_type: z.literal('client_credentials'),
    })
    .strict()

export class AirtelClient {
    private token?: OperatorToken

    constructor(
        private readonly params: AirtelClientParams = {
            tokenUrl: process.env.AIRTEL_TOKEN_URL ?? '',
            clientId: process.env.AIRTEL_CLIENT_ID ?? '',
            clientSecret: process.env.AIRTEL_CLIENT_SECRET ?? '',
        },
        private readonly dependencies?: OperatorTokenDependencies,
    ) {}

    async getAccessToken() {
        const params = authenticationParamsSchema.safeParse(this.params)
        if (!params.success) {
            throw new ServiceUnavailableError('airtel authentication is not configured')
        }
        const { tokenUrl, clientId, clientSecret } = params.data
        const request = tokenRequestSchema.safeParse({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: 'client_credentials',
        })
        if (!request.success) {
            throw new ServiceUnavailableError('airtel authentication is not configured')
        }
        this.token ??= new OperatorToken(
            'airtel',
            {
                url: tokenUrl,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(request.data),
            },
            this.dependencies,
        )
        return this.token.getAccessToken()
    }

    invalidateAccessToken() {
        this.token?.invalidateAccessToken()
    }
}
