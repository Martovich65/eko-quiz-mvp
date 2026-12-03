import { publicQuiz, resultsEnabled } from '../../../lib/quiz-environment';
import { readResult, previewOrigin, recordCrmStatus, saveResult, summarize, validateSubmission } from '../../../lib/personal-skin-results';
import { createQuizCustomer } from '../../../lib/shopify-quiz-customer';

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
      return data ? res.status(200).json(data) : res.status(404).json({ error: 'Result unavailable' });
    }

    if (req.method !== 'POST') return res.status(405).end();
    if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).end();
    const submission = validateSubmission(req.body);
    if (!submission) return res.status(400).json({ error: 'Invalid or expired submission' });
    const result = await saveResult(submission);
    if (result.inserted && submission.payload.consent.crm) {
      const { contact, consent } = submission.payload;
      const summary = summarize(submission.payload);
      const status = await createQuizCustomer({
        contact, resultId: submission.id, consent, summary,
      }).catch(() => 'failed');
      await recordCrmStatus(submission.id, status).catch(() => {});
    }
    return res.status(200).json({ url: result.url });
  } catch {
    return res.status(503).json({ error: 'Result service unavailable' });
  }
}
