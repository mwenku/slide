import { ngweeToKwacha } from './money'

export function paymentAmounts<Payment extends { amount: number; feeAmount: number }>(payment: Payment) {
    return {
        ...payment,
        amount: ngweeToKwacha(payment.amount),
        feeAmount: ngweeToKwacha(payment.feeAmount),
    }
}
