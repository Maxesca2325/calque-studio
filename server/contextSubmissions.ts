import { z } from 'zod';

const clean = (max: number) => z.string().trim().max(max).transform((s) => s.replace(/\s+/g, ' '));
const optionalClean = (max: number) => clean(max).optional().transform((s) => s || undefined);

export const ContextSubmissionBody = z.object({
  email: z.string().trim().toLowerCase().email('Adresse email invalide').max(254),
  name: optionalClean(100),
  country: clean(80).min(2, 'Pays requis'),
  city: optionalClean(80),
  language: clean(60).min(2, 'Langue requise'),
  format: z.enum(['flyer', 'affiche', 'carrousel', 'autre']),
  sector: optionalClean(100),
  context: z.string().trim().min(20, 'Décris le contexte en au moins 20 caractères').max(4000),
  avoid: z.string().trim().max(1500).optional().transform((s) => s || undefined),
  exampleUrl: z.string().trim().url('Lien d’exemple invalide').max(500)
    .refine((u) => /^https?:\/\//i.test(u), 'Le lien doit commencer par http:// ou https://')
    .optional().or(z.literal('').transform(() => undefined)),
  consent: z.literal(true, { errorMap: () => ({ message: 'Le consentement est requis' }) }),
  // Honeypot: real people never see or fill this field.
  website: z.string().max(200).optional().default(''),
}).strict();

export type ContextSubmission = z.infer<typeof ContextSubmissionBody>;

export function parseContextSubmission(input: unknown): ContextSubmission {
  return ContextSubmissionBody.parse(input);
}

export function isHoneypotFilled(submission: ContextSubmission): boolean {
  return submission.website.trim().length > 0;
}

/** Payload sent to the server-only Supabase RPC. The honeypot never leaves this server. */
export function contextSubmissionPayload(submission: ContextSubmission) {
  const { website: _website, ...payload } = submission;
  return payload;
}
