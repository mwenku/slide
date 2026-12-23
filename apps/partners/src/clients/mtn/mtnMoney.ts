import { ServiceUnavailableError } from '@slide/core'

export function toMtnAmount(amount: number): string {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new ServiceUnavailableError('mtn payment amount is invalid')
    }
    const minorUnits = BigInt(amount)
    return `${minorUnits / 100n}.${(minorUnits % 100n).toString().padStart(2, '0')}`
}

export function fromMtnAmount(amount: string): number {
    if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(amount) || amount.trim() !== amount) {
        throw new ServiceUnavailableError('mtn payment amount is invalid')
    }
    const [majorUnits, decimalUnits = ''] = amount.split('.')
    const minorUnits = BigInt(majorUnits) * 100n + BigInt(decimalUnits.padEnd(2, '0'))
    if (minorUnits <= 0n || minorUnits > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new ServiceUnavailableError('mtn payment amount is invalid')
    }
    return Number(minorUnits)
}
