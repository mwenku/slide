import type { ExecutionContext } from '@nestjs/common'

export function givenContext(credential?: string) {
    const request = {
        get: jest.fn(() => credential),
        partnerId: undefined as string | undefined,
    }
    const context = {
        switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext

    return { context, request }
}
