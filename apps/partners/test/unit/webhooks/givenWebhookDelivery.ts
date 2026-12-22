import type { LookupAddress, LookupAllOptions } from 'node:dns'
import { EventEmitter } from 'node:events'
import type { ClientRequest, IncomingMessage } from 'node:http'
import type { RequestOptions } from 'node:https'
import { encryptWebhookSecret } from '../../../src/clients/webhookSecrets'

export function givenWebhookInput() {
    return {
        eventId: 'event-1',
        url: 'https://hooks.example.com/payments?source=slide',
        secretEncrypted: encryptWebhookSecret('test-webhook-secret'),
        payload: { paymentId: 'payment-1', status: 'successful' },
    }
}

export function givenWebhookDelivery(
    automaticallyRespond = true,
    addresses: LookupAddress[] = [{ address: '93.184.216.34', family: 4 }],
) {
    const outgoingRequest = Object.assign(new EventEmitter(), { end: jest.fn(), destroy: jest.fn() })
    const incomingResponse = Object.assign(new EventEmitter(), {
        statusCode: 204 as number | undefined,
        complete: true,
        resume: jest.fn(),
        destroy: jest.fn(),
    })
    let receiveResponse: (response: IncomingMessage) => void
    const request = jest.fn((options: RequestOptions, callback: (response: IncomingMessage) => void) => {
        receiveResponse = callback
        return outgoingRequest as unknown as ClientRequest
    })
    const receive = () => receiveResponse(incomingResponse as unknown as IncomingMessage)
    const respond = () => {
        receive()
        incomingResponse.emit('end')
    }
    if (automaticallyRespond) outgoingRequest.end.mockImplementationOnce(respond)
    const lookup = jest.fn<Promise<LookupAddress[]>, [string, LookupAllOptions]>().mockResolvedValueOnce(addresses)
    const now = jest.fn<number, []>().mockReturnValueOnce(1_700_000_000_999)
    return { dependencies: { lookup, request, now }, outgoingRequest, incomingResponse, receive, respond }
}
