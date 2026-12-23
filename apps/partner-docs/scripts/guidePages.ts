export const guidePages = [
    { id: 'getting-started', slug: '/', title: 'Getting started' },
    { id: 'authentication', title: 'Authentication' },
    { id: 'applications', title: 'Applications and API keys' },
    { id: 'customer-lookup', title: 'Look up a customer' },
    { id: 'collections', title: 'Collect payments' },
    { id: 'payouts', title: 'Send payouts' },
    { id: 'funding-and-balances', title: 'Funding and balances' },
    { id: 'webhooks', title: 'Receive webhooks' },
    { id: 'payment-statuses', title: 'Payment statuses' },
    { id: 'idempotency', title: 'Idempotency and retries' },
    { id: 'pagination', title: 'Pagination' },
    { id: 'errors', title: 'Errors and troubleshooting' },
    { id: 'api-reference', slug: '/reference', title: 'API reference' },
].map((page) => ({
    ...page,
    slug: page.slug ?? `/guides/${page.id}`,
    source: `${page.id}.md`,
}))
