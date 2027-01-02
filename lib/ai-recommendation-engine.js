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
export const ENGINE_VERSION = '2.1.0';

import { KNOWLEDGE_VERSION, CONCERN_GUIDANCE, EXTRA_GUIDANCE, CONCERN_NAMES, PHOTO_WORDS, INGREDIENT_COPY, COMMERCIAL_RULES, SET_ARGUMENTS, DESIRE_COPY, NEXT_COPY, UNIVERSAL_ARGUMENTS } from './forever-intelligent-knowledge-base.js';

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
  return choose('photo', ['На вашому селфі видно ' + shown + '.', 'На фото також можна помітити ' + shown + '.']);
}

// State what the woman actually told us; do not turn an answer into a
// diagnosis or repeat the care advice before the risk and hope.
function skinContext(answers, choose) {
  if (answers.waterReaction === 'Почервоніння') return 'Після вмивання ви помічаєте почервоніння.';
  if (answers.waterReaction === 'Стягнутість') return choose('skin', [
    'Після вмивання ви ще й відчуваєте стягнутість.',
    'Важлива деталь — відчуття стягнутості після води.',
    'Ви також розповіли, що після вмивання шкіру стягує.',
  ]);
  if (answers.skinType === 'Комбінована') return answers.waterReaction === 'Жирний блиск'
    ? 'У вас комбінована шкіра, і після вмивання ви помічаєте блиск.'
    : 'Ви описали свою шкіру як комбіновану.';
  if (answers.skinType === 'Жирна' || answers.waterReaction === 'Жирний блиск') return answers.waterReaction === 'Жирний блиск'
    ? 'Після вмивання ви помічаєте жирний блиск.'
    : 'За вашими відповідями шкіра схильна до жирності.';
  if (answers.skinType === 'Суха') return 'Ви описали свою шкіру як суху.';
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

/**
 * Build a coherent consultation rather than a list of interchangeable statements.
 * The existing Shopify payload contract and three offer selection routes remain unchanged.
 * The renderer presents the first paragraph then the remaining explanation as separate items.
 */
export function generateRecommendations(summary, sessionSeed) {
  const answers = summary.answers || {};
  const overview = summary.overview || {};
  const all = Array.isArray(answers.mainProblem) ? answers.mainProblem : [answers.mainProblem];
  const selected = [...new Set(all.filter(v => KNOWN_CONCERNS.has(v)))];
  const primary = selected.includes(answers.primaryConcern) ? answers.primaryConcern : selected[0];
  const detected = overview.source === 'photo' && Array.isArray(overview.photo?.detected)
    ? overview.photo.detected.filter(label => Object.hasOwn(PHOTO_WORDS, label)) : [];
  const { offer, reason } = selectOffer({ ...answers, mainProblem: selected, primaryConcern: primary }, detected);
  const seed = sessionSeed || JSON.stringify([selected, answers.skinType, answers.waterReaction, answers.desiredResult, answers.age, answers.hasAllergies, detected]);
  const choose = (key, values) => pick(seed, key, values);
  const focus = CONCERN_GUIDANCE[primary]?.focus ?? ['Розгляньмо вашу потребу в догляді.'];
  let intro = choose('focus:' + primary, focus);
  const extra = selected.filter(c => c !== primary).slice(0,2).map(c => CONCERN_NAMES[c]);
  const additional = extra.length ? choose('additional', [
    'Також врахую ' + joinLabels(extra) + '.',
    'Не залишимо без уваги й інші ваші побажання: ' + joinLabels(extra) + '.',
    'Ви також відзначили ' + joinLabels(extra) + '.',
  ]) : '';
  const photo = photoSentence(detected, primary, choose);
  const guidance = selectGuidance(answers, primary, offer, reason);
  // One integrated opening for the most common overlapping needs; the
  // questionnaire's primary concern remains the focus (not an inferred one).
  const hasTightness = answers.waterReaction === 'Стягнутість';
  const combinedDryConcern = guidance.key === 'dryness' && primary === 'Зморшки' && hasTightness;
  if (combinedDryConcern) intro = choose('wrinkle-dry-opening', [
    'Ви відзначили зморшки, а після вмивання ще й відчуваєте стягнутість. Я б звернула увагу на ці два моменти разом.',
    'Вас турбують зморшки, а після води шкіру стягує. У такій ситуації я б почала з усієї щоденної процедури, а не з одного крему.',
    'Коли хочеться, щоб зморшки менше впадали в око, а стягнутість після вмивання й так турбує, варто почати з комфорту шкіри.',
  ]);
  // A risk and its corresponding positive next step belong to one coherent scenario.
  // Choose one paired alternative, not independent sentences that can contradict.
  const variant = choose('story:' + guidance.key, Array.from({length: Math.max(guidance.risk.length, guidance.hope.length)}, (_, i) => i));
  const risk = guidance.risk.length ? guidance.risk[variant % guidance.risk.length] : '';
  const hope = guidance.hope[variant % guidance.hope.length];
  const opening = [intro, additional, photo, combinedDryConcern ? '' : skinContext(answers, choose), risk, hope].filter(Boolean).join(' ');
  const recommendations = [];
  let steps;
  if (offer === 'infinity') {
    const dry = answers.skinType === 'Суха' || answers.waterReaction === 'Стягнутість';
    const oily = answers.skinType === 'Жирна' || answers.skinType === 'Комбінована' || answers.waterReaction === 'Жирний блиск';
    const pores = selected.some(c => ['Розширені пори','Чорні цятки/вугрі'].includes(c)) || detected.some(l => PORE_CUES.has(l));
    const tone = selected.some(c => ['Тьмяний колір','Пігментація','Постакне'].includes(c)) || answers.desiredResult === 'Сяйво' || detected.includes('Плями на шкірі');
    const age = selected.includes('Зморшки') || answers.desiredResult === 'Омолодження' || detected.some(l => AGE_CUES.has(l));
    const tracks = ingredientTracks(guidance, { dry, oily, pores, tone, age });
    const mainNeed = guidance.key === 'dryness' ? 'dryness' : ['Розширені пори','Чорні цятки/вугрі'].includes(primary) ? 'pores' : ['Пігментація','Тьмяний колір'].includes(primary) ? 'tone' : 'age';
    const introduction = choose('product-intro', [
      'Тому рекомендую вам Forever by Infinity — антивіковий комплекс на основі алое вера.',
      'Я б обрала Forever by Infinity — антивіковий набір, в основі трьох зовнішніх засобів якого є алое вера.',
      'Саме тому рекомендую розглянути антивіковий комплекс Forever by Infinity з алое вера.',
    ]);
    recommendations.push([opening, introduction].filter(Boolean).join(' '));
    recommendations.push(choose('cleanser', INGREDIENT_COPY.cleanser[tracks.cleanser]));
    recommendations.push(choose('serum', INGREDIENT_COPY.serum[tracks.serum]));
    recommendations.push(choose('creme', INGREDIENT_COPY.creme[tracks.creme]));
    recommendations.push(choose('complex', INGREDIENT_COPY.complex));
    // Commercial argument and personal motivation precede the action.
    const value = choose('set-value:' + mainNeed, SET_ARGUMENTS[mainNeed]);
    const desire = choose('desire:' + mainNeed, DESIRE_COPY[mainNeed]);
    const next = choose('next-step', NEXT_COPY.infinity);
    recommendations.push([value, desire, next].join(' '));
    steps = COMMERCIAL_RULES.steps;
  } else if (offer === 'universal') {
    const basicNeed = ['Розширені пори','Чорні цятки/вугрі'].includes(primary) || reason === 'basic_cleaning_priority' ? 'pores' : 'basic';
    // No proprietary composition for Logic is assumed: only the confirmed
    // basic-care role, and the next step for personalised selection.
    recommendations.push([opening, 'Для початку я рекомендую «Універсальний набір».'].join(' '));
    recommendations.push(choose('universal:' + basicNeed, UNIVERSAL_ARGUMENTS[basicNeed]));
    recommendations.push(choose('universal-close', NEXT_COPY.universal));
    steps = ['concern', ...(risk ? ['risk'] : []), 'hope', 'set_value', 'desire', 'next_step'];
  } else {
    recommendations.push(opening);
    if (answers.hasAllergies === 'Так') recommendations.push('Ви зазначили алергії. Перед вибором назвіть складники, на які у вас була реакція, щоб врахувати їх під час підбору.');
    if (reason === 'sensitivity_or_allergy') recommendations.push('Важливо врахувати переносимість складників, зокрема віддушок, і склад будь-якої харчової добавки.');
    if (primary === 'Акне / Висипання' || primary === 'Набряки' || primary === 'Купероз') recommendations.push('Якщо прояви стійкі, болючі або посилюються, їхню причину краще уточнити у лікаря.');
    recommendations.push(choose('consultation-close', NEXT_COPY.consultation));
    steps = ['concern','hope','next_step'];
  }
  return {
    ...summary, recommendations,
    recommendationEngine: { version: ENGINE_VERSION, knowledgeVersion: KNOWLEDGE_VERSION, offer, reason, guidance: guidance.key, steps },
  };
}
