import { z } from 'zod'
import { GetAdminPartnersQueryParams } from './zod-schemas'

const applicationName = z.string().trim().min(1).max(120)
const webhookUrl = z
    .string()
    .max(2048)
    .refine(
        (value) => {
            const authority = value.split(/[/?#]/)[2]
            if (
                !/^https:\/\//i.test(value) ||
                /\s/.test(value) ||
                value.includes('\\') ||
                !authority ||
                authority.includes('@')
            ) {
                return false
            }
            try {
                const url = new URL(value)
                return url.protocol === 'https:' && !url.username && !url.password && !value.includes('#')
            } catch {
                return false
            }
        },
        { message: 'Webhook URL must use HTTPS without credentials or fragments' },
    )

export const PartnerApplicationParams = z.object({ appId: z.uuid() }).strict()
export const GetPartnerApplicationsQueryParams = GetAdminPartnersQueryParams
export const CreatePartnerApplicationRequest = z.object({ name: applicationName }).strict()
export const PatchPartnerApplicationRequest = z
    .object({
        name: applicationName.optional(),
        active: z.boolean().optional(),
    })
    .strict()
    .refine((input) => Object.values(input).some((value) => value !== undefined), {
        message: 'At least one field is required',
    })

export const PatchPartnerApplicationWebhookConfigurationRequest = z
    .object({
        collectionWebhookUrl: webhookUrl.nullable().optional(),
        payoutWebhookUrl: webhookUrl.nullable().optional(),
        webhookSecret: z.string().min(32).max(256).optional(),
    })
    .strict()
    .refine((input) => Object.values(input).some((value) => value !== undefined), {
        message: 'At least one field is required',
    })
