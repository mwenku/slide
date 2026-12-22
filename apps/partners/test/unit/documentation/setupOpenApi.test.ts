import { createOpenApiDocument } from '../../../src/documentation/openapi'
import { setupOpenApi } from '../../../src/documentation/setupOpenApi'
import { HealthController } from '../../../src/handlers/health/getHealth'
import { endpointSchemas } from '../../../src/middleware/endpointSchemas'
import { givenOpenApiServer } from './givenOpenApiServer'

jest.mock('../../../src/database', () => ({ Database: class {} }))

describe('setupOpenApi', () => {
    it('serves the complete OpenAPI document as JSON at the public versioned URL', () => {
        const { httpServer, get, reply, response } = givenOpenApiServer()

        setupOpenApi(httpServer)
        get.mock.calls[0][1](undefined, response)

        expect(get.mock.calls).toStrictEqual([['/v1/openapi.json', expect.any(Function)]])
        expect(reply.mock.calls).toStrictEqual([[response, createOpenApiDocument('/v1'), 200]])
    })

    it('does not register a URL when an endpoint contract is missing', () => {
        const { httpServer, get, reply } = givenOpenApiServer()
        const handler = HealthController.prototype.getHealth
        const schema = endpointSchemas.get(handler)!
        endpointSchemas.delete(handler)

        try {
            expect(() => setupOpenApi(httpServer)).toThrow(new Error('Endpoint schema is not configured: getHealth'))
            expect(get).not.toHaveBeenCalled()
            expect(reply).not.toHaveBeenCalled()
        } finally {
            endpointSchemas.set(handler, schema)
        }
    })
})
