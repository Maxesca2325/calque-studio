export const STAK_MANDATORY_WORKFLOW = `## Stak mandatory workflow — do not bypass
Before creating or editing any design through Stak MCP, the AI must use everything Stak provides, in this order:
1. Build a professional design prompt first with build_design_prompt, from the user's information. If critical facts are missing, ask for them. Only invent clearly fictional details when the user explicitly gives carte blanche or asks for a test/example.
2. Call get_design_guidelines with the exact kind, format, niche and context filters (objective/channel/market level/region/country/city/language/script/direction/platform/payment when relevant). Use the flyer, poster/affiche or carousel playbook served by Stak; do not replace it with generic design advice.
3. Call get_skill_rules("art_director") and the job skill served for this kind. Follow those rules to the letter.
4. Choose the exact niche and art style, inspect list_templates for that niche/style/format, and start from a template when it genuinely fits. If no template fits, say why internally and build from the prompt, guidelines and playbook.
5. Create or edit only through Stak MCP tools, keeping the prompt as the art-direction contract: objective, audience, offer, hierarchy, composition, photo, typography, colours, proof, price/CTA only when supplied or fictional-by-permission, anti-AI constraints and quality criteria.
6. Call render_preview. Read every error, warning and hint. Correct the design through Stak tools and render again until there are 0 errors. Fix warnings unless a warning is a documented false positive or a deliberate user-approved choice; explain any remaining warning.
7. Check the thumbnail/small-size reading, contrast/accessibility, safe zones, spelling, real facts and contact details before export.
8. Export only after render_preview reports 0 errors. Never force export to bypass errors. If a Stak tool is impossible to use, stop and explain the impossibility instead of silently bypassing Stak.
No invented real-client facts: never invent prices, dates, phone numbers, QR data, reviews, licences, payment details, addresses or claims. In carte-blanche/test mode, label invented details as fictional in the prompt and final report.`;

export interface DesignPromptInput {
  mode?: 'provided' | 'carte_blanche' | 'test';
  brief?: string;
  niche?: string;
  kind?: string;
  format?: string;
  channel?: string;
  objective?: string;
  audience?: string;
  offer?: string;
  message?: string;
  region?: string;
  country?: string;
  city?: string;
  language?: string;
  script?: string;
  direction?: string;
  marketLevel?: string;
  style?: string;
  composition?: string;
  photo?: string;
  typography?: string;
  colours?: string;
  proof?: string;
  price?: string;
  cta?: string;
  contact?: string;
  date?: string;
  constraints?: string;
}

export interface DesignPromptResult {
  status: 'ready' | 'needs_information';
  mode: 'provided' | 'carte_blanche' | 'test';
  missingCritical: string[];
  questions: string[];
  prompt: string;
  workflow: string;
}

const clean = (v?: string) => v?.trim().replace(/\s+/g, ' ') || undefined;

export function buildDesignPrompt(input: DesignPromptInput): DesignPromptResult {
  const mode = input.mode ?? 'provided';
  const fictional = mode !== 'provided';
  const brief = clean(input.brief);
  const niche = clean(input.niche);
  const kind = clean(input.kind) ?? 'design';
  const objective = clean(input.objective);
  const audience = clean(input.audience);
  const offer = clean(input.offer);
  const message = clean(input.message);
  const format = clean(input.format);
  const channel = clean(input.channel);

  const missingCritical: string[] = [];
  if (!fictional) {
    if (!niche && !brief) missingCritical.push('niche ou brief');
    if (!objective && !offer && !message && !brief) missingCritical.push('objectif, offre ou message principal');
    if (!audience && !brief) missingCritical.push('audience');
    if (!format && !channel && !brief) missingCritical.push('format ou canal');
  }
  const questions = missingCritical.map((m) => `Peux-tu préciser : ${m} ?`);

  const value = (label: string, v?: string, fictionalValue?: string) =>
    `- ${label}: ${clean(v) ?? (fictional && fictionalValue ? `[FICTIF] ${fictionalValue}` : '[À CONFIRMER — ne pas inventer]')}`;

  const prompt = [
    `# Prompt de direction artistique Stak — ${kind}`,
    fictional
      ? 'Mode carte blanche/test : les détails marqués [FICTIF] sont inventés pour l’exemple et doivent être signalés comme fictifs.'
      : 'Mode informations fournies : utiliser uniquement les faits donnés. Tout élément [À CONFIRMER] doit être demandé, jamais inventé.',
    '',
    '## Brief',
    value('Brief utilisateur', brief, 'Créer un exemple professionnel, crédible et immédiatement lisible.'),
    value('Niche exacte', niche, 'commerce local de proximité'),
    value('Objectif', objective, 'faire comprendre l’offre et déclencher une prise de contact'),
    value('Audience', audience, 'clients du quartier qui découvrent l’offre sur mobile'),
    value('Offre', offer, 'service local utile, présenté simplement'),
    value('Message principal', message, 'Une offre claire, proche et facile à contacter'),
    '',
    '## Format et contexte',
    value('Type', kind),
    value('Format', format, kind === 'carousel' ? '1080×1350, 6 slides' : kind === 'poster' || kind === 'affiche' ? 'affiche lisible à distance' : '1080×1350 ou format adapté au canal'),
    value('Canal', channel, 'WhatsApp et Instagram'),
    value('Région', input.region, 'marché local du client'),
    value('Pays', input.country),
    value('Ville', input.city),
    value('Langue', input.language, 'français clair'),
    value('Script', input.script, 'Latin'),
    value('Direction du texte', input.direction, 'ltr'),
    value('Niveau de marché', input.marketLevel, 'premium accessible'),
    '',
    '## Direction visuelle',
    value('Style', input.style, 'éditorial propre, contrasté, sans tics IA génériques'),
    value('Hiérarchie', undefined, '1 message dominant, 1 preuve ou bénéfice, 1 action claire'),
    value('Composition', input.composition, 'grille nette, respiration, alignements constants, aucun élément décoratif gratuit'),
    value('Photo / visuel', input.photo, 'une image principale réelle ou stock crédible, traitée selon la niche'),
    value('Typographie', input.typography, 'deux familles maximum, faits en sans lisible, aucun script décoratif pour prix/date/contact'),
    value('Couleurs', input.colours, 'palette limitée par rôle, contraste WCAG, accent réservé à l’action'),
    value('Preuve', input.proof, 'preuve visuelle simple, sans faux avis ni faux chiffres'),
    '',
    '## Faits et action',
    value('Prix', input.price, fictional ? 'prix d’exemple clairement fictif si le prix aide la composition' : undefined),
    value('Date / lieu', input.date),
    value('CTA', input.cta, 'Écrire sur WhatsApp'),
    value('Contact', input.contact, fictional ? 'numéro fictif clairement signalé, jamais présenté comme réel' : undefined),
    value('Contraintes', input.constraints, 'aucun fait réel inventé hors mode fictif'),
    '',
    '## Anti-AI et qualité',
    '- Aucun filet décoratif, aucun séparateur en puces, aucune carte générique répétée, aucun dégradé violet/bleu par défaut.',
    '- Aucun faux logo, faux avis, faux QR, faux prix, fausse licence ou fausse preuve.',
    '- Tester la lecture en miniature, le contraste, les zones sûres du canal, l’orthographe et la hiérarchie.',
    '- Corriger render_preview jusqu’à 0 erreur avant export.',
    '',
    STAK_MANDATORY_WORKFLOW,
  ].join('\n');

  return {
    status: missingCritical.length ? 'needs_information' : 'ready',
    mode,
    missingCritical,
    questions,
    prompt,
    workflow: STAK_MANDATORY_WORKFLOW,
  };
}
