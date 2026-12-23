export function moneyNumber(amount: bigint) {
    const value = Number(amount)
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new Error('Money amount must be nonnegative safe integer ngwee')
    }
    return value
}
