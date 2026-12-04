import { publicQuiz } from './quiz-environment';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { skinConcerns } from './skin-concerns';
import { pool } from './db';
import { createShopifyHandoff } from './shopify-results-handoff';

export const previewOrigin = 'https://eko-krasa-test.myshopify.com';
const resultsPath = '/pages/forever-personal-results';

const labels = {
  nasolabial_fold: 'Носогубні складки',
  pores_forehead: 'Помітні пори на лобі',
  pores_left_cheek: 'Помітні пори на лівій щоці',
  pores_right_cheek: 'Помітні пори на правій щоці',
  pores_jaw: 'Помітні пори в зоні підборіддя',
  forehead_wrinkle: 'Лінії на лобі',
  eye_finelines: 'Тонкі лінії навколо очей',
  crows_feet: 'Лінії біля зовнішніх кутиків очей',
  eye_pouch: 'Припухлість під очима',
  dark_circle: 'Темні кола під очима',
  skin_spot: 'Плями на шкірі',
  blackhead: 'Чорні цятки',
  acne: 'Видимі висипання',
};

// Internal display cutoff for the observed 0–1 provider response format.
const minimumConfidence = 0.85;

export function normalizeScan(scan) {
  if (!scan || typeof scan !== 'object' || Array.isArray(scan)) return {};
  const validated = {};
  for (const field of Object.keys(labels)) {
    const entry = scan[field];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const { value, confidence } = entry;
    if ((value === 0 || value === 1) && Number.isFinite(confidence) && confidence >= 0 && confidence <= 1) {
      validated[field] = { value, confidence };
    }
  }
  return validated;
}

const goals = {
  'Сяйво': 'Ви хочете більше сяйва. Почніть із регулярного зволоження та зверніть увагу, як змінюється вигляд шкіри.',
  'Чиста шкіра': 'Вас цікавить чистіша шкіра. Почніть із м’якого очищення та відстежуйте реакцію шкіри на нові засоби.',
  'Омолодження': 'Ви хочете, щоб вікові зміни були менш помітними. Почніть зі зволоження й щоденного захисту від сонця.',
};

const answerOptions = {
  skinType: ['Жирна', 'Суха', 'Комбінована', 'Нормальна'],
  waterReaction: ['Стягнутість', 'Почервоніння', 'Жирний блиск', 'Норма'],
  desiredResult: ['Сяйво', 'Чиста шкіра', 'Омолодження'],
  age: ['до 25', '25-35', '35-45', '45+'],
  hasAllergies: ['Так', 'Ні'],
};

function key(purpose) {
  return createHmac('sha256', process.env.SKIN_RESULTS_SECRET).update(purpose).digest();
}

function seal(purpose, payload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(purpose), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

function open(purpose, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{38,180000}$/.test(token)) return null;
  try {
    const bytes = Buffer.from(token, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key(purpose), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
  } catch {
    return null;
  }
}

export function sealAnalysis(scan) {
  return seal('facepp-scan', { id: randomUUID(), expires: Date.now() + 60 * 60000, scan });
}

export function validateSubmission({ analysisToken, answers: submitted, consent, questionnaireId } = {}) {
  if (consent?.storage !== true || typeof consent.crm !== 'boolean') return null;
  const questionnaireOnly = analysisToken == null && typeof questionnaireId === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(questionnaireId);
  const analysis = questionnaireOnly ? null : open('facepp-scan', analysisToken);
  if (!questionnaireOnly && (!analysis || analysis.expires <= Date.now())) return null;
  const concerns = submitted?.mainProblem;
  const selected = typeof concerns === 'string' ? [concerns] : concerns;
  if (!Array.isArray(selected) || !selected.length || selected.length > skinConcerns.length ||
      new Set(selected).size !== selected.length || selected.some((value) => !skinConcerns.includes(value))) return null;
  const primaryConcern = submitted.primaryConcern ?? selected[0];
  if (!selected.includes(primaryConcern)) return null;
  const answers = { mainProblem: selected, primaryConcern };
  for (const [field, options] of Object.entries(answerOptions)) {
    if (!options.includes(submitted?.[field])) return null;
    answers[field] = submitted[field];
  }
  const name = typeof submitted?.name === 'string' ? submitted.name.trim() : '';
  const email = typeof submitted?.email === 'string' ? submitted.email.trim().toLowerCase() : '';
  const phone = submitted?.phone;
  if (!name || name.length > 100 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  if (typeof phone !== 'string' || !/^\+380(?:67|68|96|97|98|77|50|66|95|99|75|63|73|93)\d{7}$/.test(phone)) return null;
  return {
    id: analysis?.id ?? questionnaireId,
    payload: {
      scan: analysis?.scan ?? null, answers, contact: { name, email, phone },
      consent: { storage: true, crm: consent.crm, facepp: Boolean(analysis) || consent.facepp === true, version: 'quiz-2', confirmedAt: new Date().toISOString() },
    },
  };
}

export function summarize({ scan, answers }) {
  const validated = normalizeScan(scan);
  const photo = { detected: [], absent: [], unknown: [] };
  if (scan) {
    for (const [field, label] of Object.entries(labels)) {
      const entry = validated[field];
      const status = !entry || entry.confidence < minimumConfidence ? 'unknown' : entry.value === 1 ? 'detected' : 'absent';
      photo[status].push(label);
    }
  }
  const observations = photo.detected;
  const concerns = Array.isArray(answers.mainProblem) ? answers.mainProblem : [answers.mainProblem];
  const primary = answers.primaryConcern ?? concerns[0];
  const additional = concerns.filter((concern) => concern !== primary).slice(0, 2);
  const recommendations = [goals[answers.desiredResult]];
  if (answers.hasAllergies === 'Так') recommendations.push('Перед вибором засобів перевірте склад і повідомте консультантці, яких інгредієнтів уникаєте.');
  if (answers.waterReaction === 'Почервоніння' || concerns.includes('Чутливість')) {
    recommendations.push('Під час консультації почніть з реакції шкіри на воду та засоби, якими вже користуєтеся.');
  } else if (answers.skinType === 'Суха' || answers.waterReaction === 'Стягнутість') {
    recommendations.push('Під час підбору догляду зверніть увагу на відчуття стягнутості після очищення.');
  }
  if (observations.includes(labels.eye_pouch) || observations.includes(labels.dark_circle) || concerns.includes('Набряки')) {
    recommendations.push('Обговоріть догляд за зоною навколо очей окремо від решти обличчя.');
  }
  return {
    answers, observations, recommendations,
    trialFocus: [primary, ...additional],
    overview: {
      source: scan ? 'photo' : 'questionnaire',
      primary, additional, concerns,
      photo,
    },
  };
}

const resultsTable = publicQuiz ? 'forever_skin_results_public' : 'forever_skin_results_preview';
let tableReady;
function ensureTable() {
  tableReady ??= pool.query(`
    CREATE TABLE IF NOT EXISTS ${resultsTable} (
      id uuid PRIMARY KEY,
      access_hash text UNIQUE NOT NULL,
      payload text NOT NULL,
      crm_status text NOT NULL DEFAULT 'not_requested',
      crm_claimed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `).then(() => pool.query(`ALTER TABLE ${resultsTable} ADD COLUMN IF NOT EXISTS crm_claimed_at timestamptz`)).catch((error) => {
    tableReady = undefined;
    throw error;
  });
  return tableReady;
}

const hash = (token) => createHash('sha256').update(token).digest('hex');

export async function saveResult({ id, payload }) {
  await ensureTable();
  const token = createHmac('sha256', key('result-link')).update(id).digest('base64url');
  const insert = await pool.query(`
    INSERT INTO ${resultsTable} (id, access_hash, payload, crm_status)
    VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING RETURNING payload
  `, [id, hash(token), seal('stored-result', payload), payload.consent.crm ? 'pending' : 'not_requested']);
  const stored = insert.rows[0] ?? (await pool.query(
    `SELECT payload FROM ${resultsTable} WHERE id = $1`, [id]
  )).rows[0];
  const saved = stored && open('stored-result', stored.payload);
  if (!saved) throw new Error('Stored result is unavailable');
  const handoff = createShopifyHandoff(summarize(saved));
  return {
    payload: saved,
    url: `${previewOrigin}${resultsPath}?preview_theme_id=193256063268#${handoff}`,
  };
}

export async function readResult(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  await ensureTable();
  const { rows } = await pool.query(`SELECT payload FROM ${resultsTable} WHERE access_hash = $1`, [hash(token)]);
  const payload = rows[0] && open('stored-result', rows[0].payload);
  return payload ? summarize(payload) : null;
}

export async function claimCrmDelivery(id) {
  const { rows } = await pool.query(`
    UPDATE ${resultsTable}
    SET crm_status = 'processing', crm_claimed_at = clock_timestamp()
    WHERE id = $1 AND (
      crm_status IN ('pending', 'failed', 'shopify_unavailable', 'shopify_customer_access', 'shopify_authorization', 'shop_not_installed')
      OR (crm_status = 'processing' AND crm_claimed_at < clock_timestamp() - interval '1 minute')
    )
    RETURNING crm_claimed_at
  `, [id]);
  return rows[0]?.crm_claimed_at ?? null;
}

export async function getCrmStatus(id) {
  const { rows } = await pool.query(`SELECT crm_status FROM ${resultsTable} WHERE id = $1`, [id]);
  return rows[0]?.crm_status;
}

export async function recordCrmStatus(id, claim, status) {
  // PostgreSQL retains sub-millisecond precision that JavaScript Date truncates.
  await pool.query(`UPDATE ${resultsTable}
    SET crm_status = $3
    WHERE id = $1 AND crm_status = 'processing'
      AND date_trunc('milliseconds', crm_claimed_at) = $2`, [id, claim, status]);
}
