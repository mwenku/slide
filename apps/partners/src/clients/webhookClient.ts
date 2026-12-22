import { createHmac } from 'node:crypto'
import type { LookupAddress, LookupAllOptions } from 'node:dns'
import { lookup } from 'node:dns/promises'
import type { ClientRequest, IncomingMessage } from 'node:http'
import { request, type RequestOptions } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { logger } from '../logger'
import { decryptWebhookSecret } from './webhookSecrets'

export type WebhookClientDependencies = {
    lookup: (hostname: string, options: LookupAllOptions) => Promise<LookupAddress[]>
    request: (options: RequestOptions, callback: (response: IncomingMessage) => void) => ClientRequest
    now: () => number
}

const blockedAddresses = new BlockList()
const globalAddresses = new BlockList()
const blockedIpv4Subnets: [string, number][] = [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
]

for (const [address, prefix] of blockedIpv4Subnets) {
    blockedAddresses.addSubnet(address, prefix, 'ipv4')
}

globalAddresses.addSubnet('2000::', 3, 'ipv6')
blockedAddresses.addSubnet('2001::', 23, 'ipv6')
blockedAddresses.addSubnet('2001:db8::', 32, 'ipv6')
blockedAddresses.addSubnet('2002::', 16, 'ipv6')
blockedAddresses.addSubnet('3fff::', 20, 'ipv6')

function isPublicAddress({ address, family }: LookupAddress) {
    if (address.includes('%') || isIP(address) !== family) return false
    if (family === 4) return !blockedAddresses.check(address, 'ipv4')
    if (family !== 6) return false
    return globalAddresses.check(address, 'ipv6') && !blockedAddresses.check(address, 'ipv6')
}

function getDestination(value: string) {
    let destination: URL
    try {
        destination = new URL(value)
    } catch {
        throw new Error('Invalid webhook URL')
    }

    const authority = value.split(/[/?#]/)[2]
    if (
        !/^https:\/\//i.test(value) ||
        value !== value.trim() ||
        value.includes('#') ||
        value.includes('\\') ||
        destination.protocol !== 'https:' ||
        destination.username ||
        destination.password ||
        !authority ||
        authority.includes('@')
    ) {
        throw new Error('Invalid webhook URL')
    }

    return destination
}

function getBody(payload: unknown) {
    let serialized: string | undefined
    try {
        serialized = JSON.stringify(payload)
    } catch {
        throw new Error('Invalid webhook payload')
    }

    if (serialized === undefined) throw new Error('Invalid webhook payload')
    if (Buffer.byteLength(serialized) > 64 * 1024) throw new Error('Webhook payload exceeds 65536 bytes')
    return Buffer.from(serialized)
}

export async function deliverPaymentWebhook(
    input: {
        eventId: string
        url: string
        secretEncrypted: string
        payload: unknown
    },
    dependencies: WebhookClientDependencies = { lookup, request, now: Date.now },
): Promise<void> {
    const destination = getDestination(input.url)
    const hostname = destination.hostname.replace(/^\[|\]$/g, '')
    const literalFamily = isIP(hostname)
    const body = getBody(input.payload)
    const secret = decryptWebhookSecret(input.secretEncrypted)

    return new Promise<void>((resolve, reject) => {
        let outgoingRequest: ClientRequest | undefined
        let incomingResponse: IncomingMessage | undefined
        let finished = false

        const finish = (error?: Error, failureLogged = false) => {
            if (finished) return
            finished = true
            clearTimeout(timer)
            if (error) {
                if (!failureLogged) {
                    logger.error({ message: 'Payment webhook delivery failed', eventId: input.eventId })
                }
                outgoingRequest?.destroy()
                incomingResponse?.destroy()
                reject(error)
                return
            }
            logger.log({
                message: 'Payment webhook delivered',
                eventId: input.eventId,
                status: incomingResponse?.statusCode,
            })
            resolve()
        }

        const timer = setTimeout(() => finish(new Error('Webhook delivery timed out')), 10_000)

        const send = async () => {
            let addresses: LookupAddress[]
            try {
                logger.debug({ message: 'Resolving payment webhook destination', eventId: input.eventId })
                addresses = literalFamily
                    ? [{ address: hostname, family: literalFamily }]
                    : await dependencies.lookup(hostname, { all: true, verbatim: true })
            } catch {
                if (!finished) {
                    logger.error({ message: 'Payment webhook DNS lookup failed', eventId: input.eventId })
                }
                finish(new Error('Webhook DNS lookup failed'), true)
                return
            }

            if (finished) return
            if (!addresses.length || addresses.some((address) => !isPublicAddress(address))) {
                logger.warn({ message: 'Payment webhook DNS destination rejected', eventId: input.eventId })
                finish(new Error('Webhook destination is not public'), true)
                return
            }

            const { address, family } = addresses[0]
            try {
                const timestamp = Math.floor(dependencies.now() / 1000).toString()
                const signature = createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex')
                logger.log({ message: 'Sending payment webhook', eventId: input.eventId })
                outgoingRequest = dependencies.request(
                    {
                        protocol: 'https:',
                        hostname,
                        servername: literalFamily ? '' : hostname,
                        port: destination.port || 443,
                        path: `${destination.pathname}${destination.search}`,
                        method: 'POST',
                        agent: false,
                        rejectUnauthorized: true,
                        family,
                        timeout: 10_000,
                        lookup: (_hostname, options, callback) => {
                            if (options.all) {
                                callback(null, [{ address, family }])
                                return
                            }
                            callback(null, address, family)
                        },
                        headers: {
                            'Content-Type': 'application/json',
                            'Content-Length': body.length,
                            'X-Slide-Signature': `sha256=${signature}`,
                            'X-Slide-Timestamp': timestamp,
                            'X-Slide-Event-Id': input.eventId,
                        },
                    },
                    (response) => {
                        incomingResponse = response
                        if (finished) {
                            response.destroy()
                            return
                        }

                        response.on('error', () => finish(new Error('Webhook delivery failed')))
                        response.on('aborted', () => finish(new Error('Webhook delivery failed')))
                        response.on('close', () => {
                            if (!response.complete) finish(new Error('Webhook delivery failed'))
                        })
                        response.on('end', () => {
                            if (!response.complete) {
                                finish(new Error('Webhook delivery failed'))
                                return
                            }
                            if (
                                response.statusCode === undefined ||
                                response.statusCode < 200 ||
                                response.statusCode >= 300
                            ) {
                                if (!finished) {
                                    logger.warn({
                                        message: 'Payment webhook HTTP response rejected',
                                        eventId: input.eventId,
                                        status: response.statusCode,
                                    })
                                }
                                finish(new Error('Webhook delivery returned a non-success status'), true)
                                return
                            }
                            finish()
                        })
                        response.resume()
                    },
                )
                outgoingRequest.on('error', () => finish(new Error('Webhook delivery failed')))
                outgoingRequest.on('timeout', () => finish(new Error('Webhook delivery timed out')))
                outgoingRequest.end(body)
            } catch {
                finish(new Error('Webhook delivery failed'))
            }
        }

        void send()
    })
}
