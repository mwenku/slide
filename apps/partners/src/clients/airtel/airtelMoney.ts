import { ServiceUnavailableError } from '@slide/core'

export function toAirtelAmount(amount: number): number {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new ServiceUnavailableError('airtel payment amount is invalid')
    }
    const kwacha = amount / 100
    const decimalAmount = /^(\d+)(?:\.(\d{1,2}))?$/.exec(JSON.stringify(kwacha))
    if (
        !decimalAmount ||
        BigInt(decimalAmount[1]) * 100n + BigInt((decimalAmount[2] ?? '').padEnd(2, '0')) !== BigInt(amount)
    ) {
        throw new ServiceUnavailableError('airtel payment amount is invalid')
    }
    return kwacha
}
