import type { ExecutionContext } from '@nestjs/common'
import { of } from 'rxjs'
import { AdminController } from '../../../src/handlers/admin/adminController'
import { SchemaValidationInterceptor } from '../../../src/middleware/schemaValidationInterceptor'

export const partnerId = '00000000-0000-4000-8000-000000000001'

export function givenPartnerResponse() {
    return {
        message: 'Ok',
        data: {
            partner: {
                id: partnerId,
                name: 'Partner',
                email: 'partner@example.com',
                active: true,
                createdAt: new Date('2026-12-22T00:00:00.000Z'),
            },
        },
    }
}

export function givenSchemaValidation(
    handler: Function = AdminController.prototype.getAdminPartner,
    response: unknown = givenPartnerResponse(),
    changes: Record<string, unknown> = {},
) {
    const request = {
        body: undefined,
        params: { partnerId },
        query: {},
        headers: {},
        rawBody: undefined as unknown,
        ...changes,
    }
    const context = {
        getHandler: () => handler,
        switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext
    const next = { handle: jest.fn(() => of(response)) }
    return { interceptor: new SchemaValidationInterceptor(), context, next, request }
}
