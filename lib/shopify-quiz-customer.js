import { pool } from "./db";

const shop = "eko-krasa-test.myshopify.com";

const upsertCustomer = `
  mutation SaveQuizCustomer($identifier: CustomerSetIdentifiers!, $input: CustomerSetInput!) {
    customerSet(identifier: $identifier, input: $input) {
      customer { id }
      userErrors { field message }
    }
  }
`;

const saveMetafield = `
  mutation SaveQuizResult($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id }
      userErrors { field message }
    }
  }
`;

export class CrmError extends Error {
  constructor(status) {
    super(status);
    this.status = status;
  }
}

async function shopifyMutation(query, variables, operation, token) {
  const response = await fetch(`https://${shop}/admin/api/2026-07/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(10000),
  });

  if ([401, 403].includes(response.status)) throw new CrmError('shopify_authorization');
  if (!response.ok) throw new CrmError('shopify_unavailable');

  const { data, errors } = await response.json();
  const result = data?.[operation];
  if (errors?.some(({ extensions }) => extensions?.code === 'ACCESS_DENIED')) {
    throw new CrmError('shopify_customer_access');
  }
  if (errors?.length || !result) throw new CrmError('shopify_unavailable');
  if (result.userErrors?.length) {
    const duplicate = result.userErrors.some(({ field, message }) =>
      field?.some((part) => part === 'email' || part === 'phone') && /already|taken|exists/i.test(message ?? ''));
    throw new CrmError(duplicate ? 'contact_conflict' : 'shopify_validation');
  }
  return result;
}

// Server only. Call after verifying ownership of the email and validating the
// submission. analysisSummary must come from the server-side Face++ response.
export async function saveQuizCustomer({ verifiedEmail, name, phone, answers, analysisSummary, completedAt }) {
  const email = verifiedEmail.trim().toLowerCase();
  const { rows } = await pool.query(
    "SELECT access_token FROM shops WHERE shop = $1 LIMIT 1",
    [shop]
  );
  const token = rows[0]?.access_token;
  if (!token) throw new Error("Shopify app is not installed for the quiz store");

  const { customer } = await shopifyMutation(upsertCustomer, {
    identifier: { email },
    input: { email, firstName: name, phone },
  }, "customerSet", token);

  if (!customer?.id) throw new Error("Shopify did not return a customer ID");

  await shopifyMutation(saveMetafield, {
    metafields: [{
      ownerId: customer.id,
      namespace: "eko_quiz",
      key: "latest_result",
      type: "json",
      value: JSON.stringify({ completedAt, answers, analysisSummary }),
    }],
  }, "metafieldsSet", token);

  return customer.id;
}

function formatQuizSummary({answers, overview, recommendations}) {
  const list = (items) => items?.length ? items.join(', ') : '—';
  const lines = [
    'Тип шкіри: ' + answers.skinType,
    'Основний пріоритет: ' + overview.primary,
    'Що турбує: ' + list(overview.concerns),
    'Реакція на воду: ' + answers.waterReaction,
    'Бажаний результат: ' + answers.desiredResult,
    'Вік: ' + answers.age,
    'Алергії: ' + answers.hasAllergies,
    '',
    'Джерело: ' + (overview.source === 'photo' ? 'анкета та селфі' : 'анкета'),
  ];
  if (overview.source === 'photo') lines.push(
    'Помічено: ' + list(overview.photo.detected),
    'Не помічено на цьому фото: ' + list(overview.photo.absent),
    'Не вдалося оцінити: ' + list(overview.photo.unknown),
  );
  return [...lines, '', 'Рекомендації: ' + list(recommendations)].join('\n');
}

// Unverified contacts can create a new record only. Shopify rejects duplicates
// without attaching a new quiz to an existing customer's account.
export async function createQuizCustomer({ contact, resultId, consent, summary }) {
  const { rows } = await pool.query('SELECT access_token FROM shops WHERE shop = $1 LIMIT 1', [shop]);
  const token = rows[0]?.access_token;
  if (!token) return 'shop_not_installed';

  const result = await shopifyMutation(`
    mutation CreateQuizCustomer($input: CustomerInput!) {
      customerCreate(input: $input) {
        customer { id }
        userErrors { field message }
      }
    }
  `, {
    input: {
      email: contact.email,
      firstName: contact.name,
      phone: contact.phone,
      tags: ['forever-skin-results-preview'],
      metafields: [{
        namespace: 'eko_quiz',
        key: 'latest_result',
        type: 'json',
        value: JSON.stringify({ resultId, consent, ...summary }),
      }, {
        namespace: 'eko_quiz',
        key: 'readable_summary',
        type: 'multi_line_text_field',
        value: formatQuizSummary(summary),
      }],
    },
  }, 'customerCreate', token);
  return result.customer?.id ? 'saved' : 'failed';
}
