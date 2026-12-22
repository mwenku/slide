import { Injectable } from '@nestjs/common'
import type { Operator, PaymentProvider, PaymentProviderRegistry } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'

@Injectable()
export class PaymentProviders implements PaymentProviderRegistry {
    get(operator: Operator): PaymentProvider {
        throw new ServiceUnavailableError(`${operator} provider is not configured`)
    }
}
