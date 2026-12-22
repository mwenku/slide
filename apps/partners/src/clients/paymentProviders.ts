import { Injectable } from '@nestjs/common'
import type { Operator, PaymentProvider, PaymentProviderRegistry } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { logger } from '../logger'

@Injectable()
export class PaymentProviders implements PaymentProviderRegistry {
    get(operator: Operator): PaymentProvider {
        logger.warn({ message: 'Payment provider is not configured', operator })
        throw new ServiceUnavailableError(`${operator} provider is not configured`)
    }
}
