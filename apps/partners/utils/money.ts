export function moneyNumber(amount: bigint) {
    const value = Number(amount)
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new Error('Money amount must be nonnegative safe integer ngwee')
    }
    return value
}

export function kwachaToNgwee(amount: number) {
    if (!Number.isFinite(amount) || amount <= 0 || amount > Number.MAX_SAFE_INTEGER / 100) return undefined
    const [whole, fraction = ''] = amount.toString().split('.')
    if (!/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) return undefined
    const ngwee = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
    if (ngwee <= 0n || ngwee > BigInt(Number.MAX_SAFE_INTEGER)) return undefined
    return Number(ngwee)
}

export function ngweeToKwacha(amount: number) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
        throw new Error('Money amount must be nonnegative safe integer ngwee')
    }
    const kwacha = amount / 100
    if (amount !== 0 && kwachaToNgwee(kwacha) !== amount) {
        throw new Error('Money amount cannot be represented exactly')
    }
    return kwacha
}
