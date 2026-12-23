import { Injectable } from '@nestjs/common'
import type { Operator, PaymentProvider, PaymentProviderRegistry, PaymentType } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { Database } from '../database'
import { logger } from '../logger'
import { AirtelClient } from './airtel/airtelClient'
import { AirtelPaymentProvider } from './airtel/airtelPaymentProvider'
import { MtnClient } from './mtn/mtnClient'
import { MtnPaymentProvider } from './mtn/mtnPaymentProvider'

@Injectable()
export class PaymentProviders implements PaymentProviderRegistry {
    constructor(
        private readonly mtnClient: MtnClient = new MtnClient(),
        private readonly database?: Database,
        private readonly airtelClient: AirtelClient = new AirtelClient(),
    ) {}

    get(operator: Operator, type?: PaymentType): PaymentProvider {
        const airtelConfigured = type
            ? this.airtelClient.isConfigured(type)
            : this.airtelClient.isConfigured('collection') || this.airtelClient.isConfigured('payout')
        if (operator === 'airtel' && this.database && airtelConfigured) {
            return new AirtelPaymentProvider(this.airtelClient, this.database)
        }
        const mtnConfigured = type
            ? this.mtnClient.isConfigured(type)
            : this.mtnClient.isConfigured('collection') || this.mtnClient.isConfigured('payout')
        if (operator === 'mtn' && this.database && mtnConfigured) {
            return new MtnPaymentProvider(this.mtnClient, this.database)
        }

        logger.warn({ message: 'Payment provider is not configured', operator })
        throw new ServiceUnavailableError(`${operator} provider is not configured`)
    }
}
