import { createHash } from 'node:crypto';

// Local, deterministic generation. No paid model or external requests.
// Product knowledge: user-provided ingredient and anti-age knowledge bases,
// cross-checked against the Ukrainian manufacturer's catalogue (2026-12-31):
// https://foreverliving.ua/uk/e-shop/product/554/?state=ua
// https://foreverliving.ua/uk/e-shop/product/555/?state=ua
// https://foreverliving.ua/uk/e-shop/product/556/?state=ua
// https://foreverliving.ua/uk/e-shop/product/558/?state=ua
// Only composition and conservative cosmetic roles are used. In-vitro,
// oral-versus-topical and quantitative efficacy claims are not transferred.
export const ENGINE_VERSION = '2.0.0';

import { KNOWLEDGE_VERSION, CONCERN_GUIDANCE, EXTRA_GUIDANCE, CONCERN_NAMES, PHOTO_WORDS, CARE, INGREDIENT_COPY, COMMERCIAL_RULES } from './forever-intelligent-knowledge-base.js';

const AGE_CUES = new Set(['Носогубні складки', 'Лінії на лобі', 'Тонкі лінії навколо очей', 'Лінії біля зовнішніх кутиків очей']);
const PORE_CUES = new Set(['Помітні пори на лобі', 'Помітні пори на лівій щоці', 'Помітні пори на правій щоці', 'Помітні пори в зоні підборіддя', 'Чорні цятки']);
const KNOWN_CONCERNS = new Set(Object.keys(CONCERN_GUIDANCE));

function pick(seed, key, values) {
  const index = createHash('sha256').update(String(seed)).update('|').update(key).digest().readUInt32BE(0) % values.length;
  return values[index];
}

/** Select the offer independently from the wording; only validated observations count. */
export function selectOffer(answers, detected = []) {
  const selected = Array.isArray(answers.mainProblem) ? answers.mainProblem : [answers.mainProblem];
  const primary = answers.primaryConcern ?? selected[0];
  const has = (concern) => selected.includes(concern);
  // A positive intolerance answer is not permission for automatic product selection.
  if (answers.hasAllergies === 'Так' || answers.waterReaction === 'Почервоніння' ||
      has('Чутливість') || has('Купероз')) return { offer: 'consultation', reason: 'sensitivity_or_allergy' };
  if (['Акне / Висипання', 'Постакне', 'Набряки'].includes(primary) ||
      (has('Акне / Висипання') && (has('Постакне') || detected.includes('Видимі висипання')))) {
    return { offer: 'consultation', reason: 'individual_assessment' };
  }
  const ageConcern = has('Зморшки') || detected.some((label) => AGE_CUES.has(label));
  const mature = answers.age === '35-45' || answers.age === '45+';
  if (primary === 'Зморшки' || (answers.age !== 'до 25' &&
      (answers.desiredResult === 'Омолодження' || (mature && ageConcern)))) {
    return { offer: 'infinity', reason: 'anti_age_priority' };
  }
  if (['Розширені пори', 'Чорні цятки/вугрі'].includes(primary) ||
      detected.some((label) => PORE_CUES.has(label)) || answers.desiredResult === 'Чиста шкіра') {
    return { offer: 'universal', reason: 'basic_cleaning_priority' };
  }
  if (mature && ['Тьмяний колір', 'Пігментація'].includes(primary)) {
    return { offer: 'infinity', reason: 'mature_appearance_priority' };
  }
  return { offer: 'universal', reason: 'basic_care_priority' };
}

function joinLabels(labels) {
  return labels.length < 2 ? (labels[0] || '') : labels.slice(0, -1).join(', ') + ' та ' + labels.at(-1);
}

function photoSentence(detected, primary, choose) {
  const relevant = detected.filter(label =>
    (primary === 'Зморшки' && AGE_CUES.has(label)) ||
    (['Розширені пори', 'Чорні цятки/вугрі'].includes(primary) && PORE_CUES.has(label)) ||
    (primary === 'Пігментація' && label === 'Плями на шкірі') ||
    (primary === 'Набряки' && ['Припухлість під очима','Темні кола під очима'].includes(label)) ||
    (['Акне / Висипання', 'Постакне'].includes(primary) && label === 'Видимі висипання'));
  const labels = [...new Set([...relevant, ...detected])].filter(label => PHOTO_WORDS[label]).slice(0, 2).map(label => PHOTO_WORDS[label]);
  if (!labels.length) return '';
  const shown = joinLabels(labels);
  return choose('photo', ['На Вашому селфі видно ' + shown + '.', 'На фото можна помітити ' + shown + '.']);
}

function skinContext(answers, choose) {
  if (answers.waterReaction === 'Почервоніння') return 'Ви також помічаєте почервоніння після вмивання.';
  if (answers.waterReaction === 'Стягнутість') return choose('skin', ['Після вмивання ви відчуваєте стягнутість, тому я б приділила особливу увагу м’якому очищенню та зволоженню.', 'Відчуття стягнутості після води підказує, що важливо підібрати комфортне очищення.']);
  if (answers.skinType === 'Комбінована') return choose('skin', [
    'Ви описали шкіру як комбіновану' + (answers.waterReaction === 'Жирний блиск' ? ', з блиском після вмивання' : '') + '. Варто очищати жирніші ділянки, не пересушуючи решту обличчя.',
    'Для вашої комбінованої шкіри важливий баланс між очищенням і зволоженням' + (answers.waterReaction === 'Жирний блиск' ? ', особливо з огляду на блиск після води.' : '.'),
  ]);
  if (answers.skinType === 'Жирна' || answers.waterReaction === 'Жирний блиск') return choose('skin', ['З урахуванням жирного блиску я б почала з делікатного очищення та комфортного зволоження.', 'Навіть коли шкіра схильна до жирного блиску, їй потрібен дбайливий догляд.']);
  if (answers.skinType === 'Суха') return choose('skin', ['Ви описали шкіру як суху, тому особливо важливо обрати зволожувальний догляд.', 'Для вашої сухої шкіри я б поставила на перше місце м’якість і комфорт.']);
  if (answers.skinType === 'Нормальна') return choose('skin', ['Ви описали шкіру як нормальну: варто підтримувати її звичний комфорт.', 'Для вашого типу шкіри доречний послідовний догляд без зайвих етапів.']);
  return '';
}

/** The risk/hope stage selects facts by need and never changes the chosen offer.
 * Medical or sensitive cases use hope through clarification, not sales urgency.
 */
export function selectGuidance(answers, primary, offer, reason) {
  if (offer === 'consultation') return {
    key: reason === 'sensitivity_or_allergy' ? 'sensitivity' : 'individual',
    ...EXTRA_GUIDANCE[reason === 'sensitivity_or_allergy' ? 'sensitivity' : 'individual'],
  };
  if ((answers.skinType === 'Суха' || answers.waterReaction === 'Стягнутість') &&
      (primary === 'Зморшки' || primary === 'Тьмяний колір' || !primary)) {
    return { key: 'dryness', ...EXTRA_GUIDANCE.dryness };
  }
  return { key: primary ?? 'general', ...(CONCERN_GUIDANCE[primary] ?? {
    risk: [], hope: ['Почнімо з догляду, який відповідає Вашим потребам.'], ingredientReasons: [],
  }) };
}

// Complete a set with a suitable track for each external product. The common
// guidance supplies the primary argument; actual answers and verified secondary
// observations select more relevant supporting tracks. Supplement facts are fixed.
function ingredientTracks(guidance, { dry, oily, pores, tone, age }) {
  const preferred = new Set(guidance.ingredientReasons);
  return {
    cleanser: dry ? 'moisture' : (oily || pores || preferred.has('cleanser.oil')) ? 'oil' : 'moisture',
    serum: dry ? 'moisture' : (age || preferred.has('serum.age')) ? 'age' : 'moisture',
    creme: (tone || preferred.has('creme.tone')) ? 'tone' : (dry || !oily) ? 'moisture' : 'oil',
  };
}

/** The existing Shopify contract is unchanged: first paragraph, then concise advice. */
export function generateRecommendations(summary, sessionSeed) {
  const answers = summary.answers || {};
  const overview = summary.overview || {};
  const all = Array.isArray(answers.mainProblem) ? answers.mainProblem : [answers.mainProblem];
  const selected = [...new Set(all.filter(v => KNOWN_CONCERNS.has(v)))];
  const primary = selected.includes(answers.primaryConcern) ? answers.primaryConcern : selected[0];
  const detected = overview.source === 'photo' && Array.isArray(overview.photo?.detected) ? overview.photo.detected.filter(label => Object.hasOwn(PHOTO_WORDS, label)) : [];
  const { offer, reason } = selectOffer({ ...answers, mainProblem: selected, primaryConcern: primary }, detected);
  const seed = sessionSeed || JSON.stringify([selected, answers.skinType, answers.waterReaction, answers.desiredResult, answers.age, answers.hasAllergies, detected]);
  const choose = (key, values) => pick(seed, key, values);
  const intro = CONCERN_GUIDANCE[primary] ? choose('focus:' + primary, CONCERN_GUIDANCE[primary].focus) : 'Почнімо з ваших потреб у догляді.';
  const extra = selected.filter(c => c !== primary).slice(0,2).map(c => CONCERN_NAMES[c]);
  const additional = extra.length ? choose('additional', ['Ви згадали й інші особливості: ' + joinLabels(extra) + '.', 'Ви також зазначили ' + joinLabels(extra) + '.']) : '';
  const photo = photoSentence(detected, primary, choose);
  const guidance = selectGuidance(answers, primary, offer, reason);
  // A factual transition avoids repeating the care advice immediately before risk/hope.
  const context = guidance.key === 'dryness'
    ? (answers.waterReaction === 'Стягнутість' ? 'Після вмивання Ви відчуваєте стягнутість.' : 'Ви також описали шкіру як суху.')
    : skinContext(answers, choose);
  // One concern, one bounded risk, one matching positive goal. No cross-person
  // identity lookup; stable wording on reload and variations on new sessions.
  const risk = guidance.risk.length ? choose('risk:' + guidance.key, guidance.risk) : '';
  const hope = choose('hope:' + guidance.key, guidance.hope);
  const opening = [intro, additional, photo, context, risk, hope].filter(Boolean).join(' ');
  const recommendations = [];
  if (offer === 'infinity') {
    const dry = answers.skinType === 'Суха' || answers.waterReaction === 'Стягнутість';
    const oily = answers.skinType === 'Жирна' || answers.skinType === 'Комбінована' || answers.waterReaction === 'Жирний блиск';
    const pores = selected.some(c => ['Розширені пори','Чорні цятки/вугрі'].includes(c)) || detected.some(l => PORE_CUES.has(l));
    const tone = selected.some(c => ['Тьмяний колір','Пігментація','Постакне'].includes(c)) || answers.desiredResult === 'Сяйво' || detected.includes('Плями на шкірі');
    const age = selected.includes('Зморшки') || answers.desiredResult === 'Омолодження' || detected.some(l => AGE_CUES.has(l));
    const tracks = ingredientTracks(guidance, { dry, oily, pores, tone, age });
    const introduction = choose('product-intro', [
      'Для такого догляду я б розглянула Forever by Infinity з алое вера.',
      'Моя рекомендація — Forever by Infinity, антивіковий набір із засобами на основі алое вера.',
      'Тому пропоную звернути увагу на Forever by Infinity з алое вера.',
    ]);
    recommendations.push([opening, introduction].filter(Boolean).join(' '));
    recommendations.push(choose('cleanser', INGREDIENT_COPY.cleanser[tracks.cleanser]));
    recommendations.push(choose('serum', INGREDIENT_COPY.serum[tracks.serum]));
    recommendations.push(choose('creme', INGREDIENT_COPY.creme[tracks.creme]));
    recommendations.push(choose('complex', INGREDIENT_COPY.complex));
    // The benefit follows the evidence; prices, available packages and expiry
    // are rendered by Shopify, not manufactured by this engine.
    const value = choose('set-value', [
      'Перевага набору — три засоби зовнішнього догляду з алое вера та окрема харчова добавка. Не потрібно окремо шукати засоби для кожного етапу.',
      'У наборі вже поєднані очищення, сироватка й крем, а Firming Complex — окремий комплекс для внутрішнього застосування.',
      'Замість випадкового набору засобів Ви отримуєте зрозумілу послідовність антивікового догляду й окрему харчову добавку.',
    ]);
    const next = choose('next-step', [
      'Оберіть доступну комплектацію Forever by Infinity нижче й почніть догляд, який відповідає Вашим потребам.',
      'Перегляньте доступні пропозиції Forever by Infinity і оберіть ту, яка Вам найбільше підходить.',
      'Якщо такий підхід Вам підходить, залишилося обрати доступний пакет нижче.',
      'Порівняйте доступні пакети та почніть із того, який найзручніший для Вас.',
    ]);
    recommendations.push(value + ' ' + next);
  } else if (offer === 'universal') {
    recommendations.push([opening, CARE[primary], choose('universal', [
      'Я б почала з «Універсального набору»: вам зараз важливо налагодити базовий догляд, не ускладнюючи його зайвими етапами.',
      'Для ваших поточних пріоритетів пропоную спочатку розглянути «Універсальний набір» і перевірити, чи відповідає його склад потребам шкіри.',
      'Першим варіантом я б розглянула «Універсальний набір» для щоденного базового догляду.',
    ])].filter(Boolean).join(' '));
    recommendations.push(choose('universal-close', ['Перегляньте склад і комплектацію «Універсального набору» нижче — оберіть догляд, з якого вам зручно почати сьогодні.', 'Ваш наступний крок — ознайомитися з «Універсальним набором» і зробити щоденний догляд простішим.']));
  } else {
    recommendations.push([opening, CARE[primary], choose('consultation', [
      'Я б не поспішала з вибором готового набору. Спочатку рекомендую індивідуальну консультацію, щоб підібрати догляд з урахуванням ваших відповідей.',
      'У вашому випадку найкраще почати з індивідуальної консультації, а вже потім вирішувати, які засоби підійдуть.',
      'Пропоную спочатку обговорити ваші потреби на індивідуальній консультації. Так легше обрати засоби, які відповідатимуть вашим особливостям.',
    ])].filter(Boolean).join(' '));
    if (answers.hasAllergies === 'Так') recommendations.push('Ви зазначили алергії: перед вибором повідомте, яких компонентів уникаєте.');
    if (reason === 'sensitivity_or_allergy') recommendations.push('Врахуємо переносимість компонентів, зокрема ароматизаторів, а також склад будь-якої харчової добавки.');
    if (primary === 'Акне / Висипання' || primary === 'Набряки' || primary === 'Купероз') recommendations.push('Якщо прояви стійкі, болючі або посилюються, їхню причину краще уточнити у лікаря.');
    recommendations.push(choose('consultation-close', ['Оберіть індивідуальну консультацію нижче, щоб перейти до підбору.', 'Почнімо з індивідуальної консультації — це допоможе не купувати засоби навмання.']));
  }
  return {
    ...summary, recommendations,
    recommendationEngine: { version: ENGINE_VERSION, knowledgeVersion: KNOWLEDGE_VERSION, offer, reason, guidance: guidance.key, steps: COMMERCIAL_RULES.steps.filter(step => (risk || step !== 'risk') && (offer === 'infinity' || !['ingredient_reason','set_value'].includes(step))) },
  };
}
