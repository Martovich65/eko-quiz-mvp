import { publicQuiz, resultsEnabled } from '../../../lib/quiz-environment';
import { claimCrmDelivery, getCrmStatus, readResult, previewOrigin, recordCrmStatus, saveResult, summarize, validateSubmission } from '../../../lib/personal-skin-results';
import { generateRecommendations } from '../../../lib/ai-recommendation-engine';
import { createShopifyHandoff } from '../../../lib/shopify-results-handoff';
import { CrmError, createQuizCustomer } from '../../../lib/shopify-quiz-customer';

export default async function handler(req, res) {
  if (!resultsEnabled) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Vary', 'Origin');

  if (!process.env.SKIN_RESULTS_SECRET || !process.env.SKIN_HANDOFF_SIGNING_KEY) return res.status(503).json({ error: 'Unavailable' });

  if (publicQuiz && !process.env.DATABASE_URL) return res.status(503).json({ error: "Unavailable" });

  try {
    if (!publicQuiz && req.headers.origin === previewOrigin) {
      res.setHeader('Access-Control-Allow-Origin', previewOrigin);
      if (req.method !== 'POST') return res.status(405).end();
      const data = await readResult(req.body);
      return data ? res.status(200).json(generateRecommendations(data, req.body)) : res.status(404).json({ error: 'Result unavailable' });
    }

    if (req.method !== 'POST') return res.status(405).end();
    if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).end();
    const submission = validateSubmission(req.body);
    if (!submission) return res.status(400).json({ error: 'Invalid or expired submission' });
    const result = await saveResult(submission);
    const { contact, consent } = result.payload;
    // Use the stored, validated submission and its existing UUID. Repeated
    // attempts have the same wording; a new questionnaire uses a new UUID.
    const summary = generateRecommendations(summarize(result.payload), submission.id);
    // Keep the existing saveResult/CRM implementation and signed handoff format.
    // Replace only the encrypted report fragment with the enriched report.
    const destination = new URL(result.url);
    destination.hash = createShopifyHandoff(summary);
    let status = 'not_requested';
    if (consent.crm) {
      const claim = await claimCrmDelivery(submission.id);
      if (claim) {
        status = await createQuizCustomer({contact, resultId: submission.id, consent, summary})
          .catch((error) => error instanceof CrmError ? error.status : 'shopify_unavailable');
        await recordCrmStatus(submission.id, claim, status);
        if (status !== 'saved') console.warn('quiz_crm_delivery', status);
      } else {
        status = await getCrmStatus(submission.id) ?? 'pending';
      }
    }
    const crm = status === 'saved' || status === 'not_requested' ? status :
      status === 'contact_conflict' || status === 'shopify_validation' ? 'needs_review' : 'pending';
    return res.status(200).json({ url: destination.toString(), crm });
  } catch {
    return res.status(503).json({ error: 'Result service unavailable' });
  }
}
