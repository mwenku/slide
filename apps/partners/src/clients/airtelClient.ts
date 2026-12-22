import { ServiceUnavailableError } from '@slide/core'
import type { OperatorTokenDependencies } from '../../utils/operatorToken'
import { OperatorToken } from '../../utils/operatorToken'
import {
    AirtelAuthenticationParamsSchema as authenticationParamsSchema,
    AirtelTokenRequestSchema as tokenRequestSchema,
} from '../../zod-schemas'
import { logger } from '../logger'

export type AirtelClientParams = {
    tokenUrl: string
    clientId: string
    clientSecret: string
}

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
            logger.warn({ message: 'Airtel authentication configuration rejected', operator: 'airtel' })
            throw new ServiceUnavailableError('airtel authentication is not configured')
        }
        const { tokenUrl, clientId, clientSecret } = params.data
        const request = tokenRequestSchema.safeParse({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: 'client_credentials',
        })
        if (!request.success) {
            logger.warn({ message: 'Airtel token request configuration rejected', operator: 'airtel' })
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
