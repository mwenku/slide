import { readFileSync } from 'node:fs'

const reference = JSON.parse(readFileSync(new URL('./.generated/sidebar.json', import.meta.url), 'utf8'))

export default {
    guides: [
        {
            type: 'category',
            label: 'Get started',
            collapsed: false,
            items: ['getting-started', 'authentication', 'applications'],
        },
        {
            type: 'category',
            label: 'Payments',
            collapsed: false,
            items: ['customer-lookup', 'collections', 'funding-and-balances', 'payouts', 'payment-statuses'],
        },
        {
            type: 'category',
            label: 'Integration essentials',
            collapsed: false,
            items: ['webhooks', 'idempotency', 'pagination', 'errors'],
        },
    ],
    apiReference: ['api-reference', ...reference],
}
