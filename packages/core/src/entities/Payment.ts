export type Operator = 'airtel' | 'mtn'
export type PaymentType = 'collection' | 'payout'
export type PaymentStatus = 'created' | 'pending' | 'successful' | 'failed' | 'unknown'
export type ApplicationContext = { partnerId: string; applicationId: string }
export type PaymentInput = {
    amount: number
    currency: 'ZMW'
    reference: string
    phoneNumber: string
    operator: Operator
}
export type PaymentRecord = PaymentInput &
    ApplicationContext & {
        id: string
        type: PaymentType
        status: PaymentStatus
        feeAmount: number
        feeApplied: boolean
        providerReference: string | null
        sandbox: boolean
        createdAt: Date
        updatedAt: Date
    }
export type TransactionRecord = ApplicationContext & {
    id: string
    paymentId: string
    type: PaymentType
    amount: number
    feeAmount: number
    currency: string
    reference: string
    operator: Operator
    createdAt: Date
}
export type ProviderNotification = {
    paymentId: string
    operator: Operator
    reference: string
    amount: number
    currency: string
    status: Exclude<PaymentStatus, 'created'>
}

export interface PaymentRepository {
    findByIdempotency(
        applicationId: string,
        type: PaymentType,
        key: string,
    ): Promise<{ payment: PaymentRecord; requestDigest: string } | null>
    create(
        context: ApplicationContext,
        type: PaymentType,
        input: PaymentInput,
        key: string,
        requestDigest: string,
        sandbox: boolean,
    ): Promise<PaymentRecord>
    get(applicationId: string, type: PaymentType, paymentId: string): Promise<PaymentRecord | null>
    list(
        applicationId: string,
        type: PaymentType,
        limit: number,
        cursor?: { id: string; createdAt: string },
    ): Promise<PaymentRecord[]>
    getTransaction(applicationId: string, transactionId: string): Promise<TransactionRecord | null>
    listTransactions(
        applicationId: string,
        limit: number,
        cursor?: { id: string; createdAt: string },
    ): Promise<TransactionRecord[]>
    applyProviderNotification(notification: ProviderNotification, expectedType?: PaymentType): Promise<PaymentRecord>
}
