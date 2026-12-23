import { RequestMethod } from '@nestjs/common'
import {
    GUARDS_METADATA,
    HEADERS_METADATA,
    HTTP_CODE_METADATA,
    METHOD_METADATA,
    PATH_METADATA,
} from '@nestjs/common/constants'
import { ConflictError, NotFoundError, ValidationError } from '@slide/core'
import 'reflect-metadata'
import type { RecoveryRepository } from '../../../src/async/recoveryRepository'
import { AdminGuard } from '../../../src/auth'
import { RecoveryController } from '../../../src/handlers/recovery/recoveryController'
import { expectAdminError } from '../admin/givenAdmin'
import { givenJob } from '../async/givenPaymentWorker'
import { givenRecoveryJobRecord } from '../async/givenRecovery'

jest.mock('../../../src/database', () => ({ Database: class {} }))

function givenRecoveryController() {
    const repository = {
        list: jest.fn(),
        reconcilePayment: jest.fn(),
        retryPaymentSubmission: jest.fn(),
        retryWebhookDelivery: jest.fn(),
    }
    return { repository, controller: new RecoveryController(repository as unknown as RecoveryRepository) }
}

function expectRepositoryCalls(
    repository: ReturnType<typeof givenRecoveryController>['repository'],
    calledMethod?: 'reconcilePayment' | 'retryPaymentSubmission' | 'retryWebhookDelivery',
    recordId?: string,
) {
    for (const method of Object.keys(repository) as (keyof typeof repository)[]) {
        expect(repository[method].mock.calls).toStrictEqual(method === calledMethod ? [[recordId]] : [])
    }
}

describe('RecoveryController metadata', () => {
    it('requires administrative authentication for every recovery endpoint', () => {
        expect(Reflect.getMetadata(PATH_METADATA, RecoveryController)).toBe('admin')
        expect(Reflect.getMetadata(GUARDS_METADATA, RecoveryController)).toStrictEqual([AdminGuard])
    })

    it.each([
        { method: 'getRecoveryJobs', path: 'recovery/jobs', requestMethod: RequestMethod.GET, statusCode: undefined },
        {
            method: 'postPaymentReconciliation',
            path: 'payments/:paymentId/reconcile',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
        },
        {
            method: 'postWebhookDeliveryRetry',
            path: 'webhook-deliveries/:jobId/retry',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
        },
        {
            method: 'postPaymentSubmissionRetry',
            path: 'payments/:paymentId/retry-submission',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
        },
    ] as const)(
        'registers $method with its exact route and no-store response',
        ({ method, path, requestMethod, statusCode }) => {
            const handler = RecoveryController.prototype[method]

            expect({
                path: Reflect.getMetadata(PATH_METADATA, handler),
                requestMethod: Reflect.getMetadata(METHOD_METADATA, handler),
                statusCode: Reflect.getMetadata(HTTP_CODE_METADATA, handler),
                headers: Reflect.getMetadata(HEADERS_METADATA, handler),
                guards: Reflect.getMetadata(GUARDS_METADATA, handler),
            }).toStrictEqual({
                path,
                requestMethod,
                statusCode,
                headers: [{ name: 'Cache-Control', value: 'no-store' }],
                guards: undefined,
            })
        },
    )
})

describe('RecoveryController job listing', () => {
    it('returns dead-job summaries with an exclusive cursor when another page exists', async () => {
        const fixture = givenRecoveryController()
        const job = givenRecoveryJobRecord(givenJob({ status: 'dead' }))
        const cursor = { id: job.id, createdAt: job.createdAt.toISOString() }
        const encodedCursor = Buffer.from(JSON.stringify(cursor)).toString('base64url')
        fixture.repository.list.mockResolvedValueOnce([job, { ...job, id: '00000000-0000-4000-8000-000000000099' }])

        await expect(fixture.controller.getRecoveryJobs({ limit: '1', cursor: encodedCursor })).resolves.toStrictEqual({
            message: 'Ok',
            data: { jobs: [job], cursor: encodedCursor },
        })

        expect(fixture.repository.list.mock.calls).toStrictEqual([[2, cursor]])
        expect(fixture.repository.reconcilePayment.mock.calls).toStrictEqual([])
        expect(fixture.repository.retryWebhookDelivery.mock.calls).toStrictEqual([])
    })

    it('omits the cursor after the last page', async () => {
        const fixture = givenRecoveryController()
        fixture.repository.list.mockResolvedValueOnce([])

        await expect(fixture.controller.getRecoveryJobs({})).resolves.toStrictEqual({
            message: 'Ok',
            data: { jobs: [] },
        })

        expect(fixture.repository.list.mock.calls).toStrictEqual([[21, undefined]])
    })

    it('rejects an out-of-range page size before reading any jobs', async () => {
        const fixture = givenRecoveryController()

        await expectAdminError(
            fixture.controller.getRecoveryJobs({ limit: '101' }),
            new ValidationError({ limit: ['Too big: expected number to be <=100'] }),
        )

        expectRepositoryCalls(fixture.repository)
    })

    it('rejects an invalid pagination cursor before reading any jobs', async () => {
        const fixture = givenRecoveryController()

        await expectAdminError(
            fixture.controller.getRecoveryJobs({ cursor: 'invalid-cursor' }),
            new ValidationError({ cursor: ['Invalid cursor'] }),
        )

        expectRepositoryCalls(fixture.repository)
    })

    it('preserves a listing error instead of returning empty success', async () => {
        const fixture = givenRecoveryController()
        const error = new Error('Read failed')
        fixture.repository.list.mockRejectedValueOnce(error)

        await expect(fixture.controller.getRecoveryJobs({})).rejects.toBe(error)
    })
})

describe.each([
    { method: 'postPaymentReconciliation', repositoryMethod: 'reconcilePayment', identifier: 'paymentId' },
    { method: 'postWebhookDeliveryRetry', repositoryMethod: 'retryWebhookDelivery', identifier: 'jobId' },
    { method: 'postPaymentSubmissionRetry', repositoryMethod: 'retryPaymentSubmission', identifier: 'paymentId' },
] as const)('RecoveryController.$method', ({ method, repositoryMethod, identifier }) => {
    it.each([undefined, {}])('queues recovery for an empty body %p', async (body) => {
        const fixture = givenRecoveryController()
        const job = givenRecoveryJobRecord()
        const recordId = identifier === 'paymentId' ? job.paymentId : job.id
        fixture.repository[repositoryMethod].mockResolvedValueOnce(job)

        await expect(fixture.controller[method](recordId, body)).resolves.toStrictEqual({
            message: 'Ok',
            data: { job },
        })

        expectRepositoryCalls(fixture.repository, repositoryMethod, recordId)
    })

    it('rejects an invalid path identifier without queueing recovery', async () => {
        const fixture = givenRecoveryController()

        await expectAdminError(
            fixture.controller[method]('invalid', {}),
            new ValidationError({ [identifier]: ['Invalid UUID'] }),
        )

        expectRepositoryCalls(fixture.repository)
    })

    it('rejects a body that attempts to force a payment status', async () => {
        const fixture = givenRecoveryController()
        const job = givenJob()

        await expectAdminError(
            fixture.controller[method](identifier === 'paymentId' ? job.paymentId : job.id, { status: 'successful' }),
            new ValidationError({ _root: ['Unrecognized key: "status"'] }),
        )

        expectRepositoryCalls(fixture.repository)
    })

    it.each([new NotFoundError(), new ConflictError('Only dead webhook deliveries can be retried')])(
        'propagates recovery rejection %p without returning success',
        async (error) => {
            const fixture = givenRecoveryController()
            const job = givenJob()
            const recordId = identifier === 'paymentId' ? job.paymentId : job.id
            fixture.repository[repositoryMethod].mockRejectedValueOnce(error)

            await expect(fixture.controller[method](recordId, {})).rejects.toBe(error)

            expect(fixture.repository[repositoryMethod].mock.calls).toStrictEqual([[recordId]])
        },
    )
})
