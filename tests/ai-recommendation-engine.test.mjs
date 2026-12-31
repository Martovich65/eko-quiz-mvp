import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, generateKeyPairSync } from 'node:crypto';
import { generateRecommendations, selectOffer } from '../lib/ai-recommendation-engine.js';
import { createShopifyHandoff } from '../lib/shopify-results-handoff.js';

const baseline = { mainProblem: ['Зморшки'], primaryConcern: 'Зморшки', skinType: 'Суха', waterReaction: 'Стягнутість', desiredResult: 'Омолодження', age: '45+', hasAllergies: 'Ні' };
const concerns = ['Акне / Висипання', 'Постакне', 'Розширені пори', 'Чорні цятки/вугрі', 'Купероз', 'Зморшки', 'Чутливість', 'Пігментація', 'Набряки', 'Тьмяний колір'];
const photoLabels = ['Носогубні складки', 'Помітні пори на лобі', 'Помітні пори на лівій щоці', 'Помітні пори на правій щоці', 'Помітні пори в зоні підборіддя', 'Лінії на лобі', 'Тонкі лінії навколо очей', 'Лінії біля зовнішніх кутиків очей', 'Припухлість під очима', 'Темні кола під очима', 'Плями на шкірі', 'Чорні цятки', 'Видимі висипання'];
function report(answers = baseline, detected = [], source = 'questionnaire') {
  return { answers, observations: detected, trialFocus: answers.mainProblem.slice(0, 3), recommendations: [], overview: { source, primary: answers.primaryConcern, concerns: answers.mainProblem, additional: answers.mainProblem.filter(c => c !== answers.primaryConcern).slice(0, 2), photo: { detected, absent: [], unknown: source === 'photo' ? photoLabels.filter(l => !detected.includes(l)) : [] } } };
}

test('offer selection and safety precedence', () => {
  assert.equal(selectOffer(baseline).offer, 'infinity');
  assert.equal(selectOffer({ ...baseline, mainProblem: ['Розширені пори'], primaryConcern: 'Розширені пори', desiredResult: 'Чиста шкіра' }).offer, 'universal');
  assert.equal(selectOffer({ ...baseline, hasAllergies: 'Так' }).offer, 'consultation');
  assert.equal(selectOffer({ ...baseline, mainProblem: ['Зморшки','Купероз'] }).offer, 'consultation');
  assert.equal(selectOffer({ ...baseline, waterReaction: 'Почервоніння' }).offer, 'consultation');
  assert.equal(selectOffer({ ...baseline, mainProblem: ['Набряки'], primaryConcern: 'Набряки' }).offer, 'consultation');
  assert.equal(selectOffer({ ...baseline, mainProblem: ['Тьмяний колір'], primaryConcern: 'Тьмяний колір', desiredResult: 'Сяйво', age: 'до 25' }).offer, 'universal');
});
test('same session stable, new sessions vary, same offer', () => {
  const input = report();
  const id = randomUUID();
  assert.deepEqual(generateRecommendations(input,id),generateRecommendations(input,id));
  const variants = new Set(Array.from({length: 100},()=> {
    const result = generateRecommendations(input,randomUUID());
    assert.equal(result.recommendationEngine.offer,'infinity');
    return result.recommendations.join(' ');
  }));
  assert.ok(variants.size >= 80, '100 sessions should produce at least 80 distinct descriptions; got ' + variants.size);
});
test('photo details come only from confirmed observations; no selfie remains valid', () => {
  const input = report(baseline, ['Лінії на лобі'], 'photo');
  const result = generateRecommendations(input, 'test');
  assert.deepEqual(result.observations,['Лінії на лобі']);
  assert.ok(result.recommendations.some(s=>s.includes('лінії на лобі')));
  const withoutPhoto = generateRecommendations(report(), 'test');
  assert.ok(withoutPhoto.recommendations.every(s=>!s.includes('На селфі')));
  assert.deepEqual(result.overview,input.overview);
});
test('every concern and offer fits the existing 8000-character encrypted Shopify envelope', () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  process.env.SKIN_HANDOFF_SIGNING_KEY = Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64');
  let max = 0, count = 0;
  for (const primaryConcern of concerns) {
    for (const skinType of ['Жирна','Суха','Комбінована','Нормальна']) {
      for (const waterReaction of ['Стягнутість','Почервоніння','Жирний блиск','Норма']) {
        for (const desiredResult of ['Сяйво','Чиста шкіра','Омолодження']) {
          for (const age of ['до 25','25-35','35-45','45+']) {
            for (const hasAllergies of ['Так','Ні']) {
              for (const selected of [[primaryConcern], concerns]) {
              const answers = { mainProblem: selected, primaryConcern, skinType,waterReaction,desiredResult,age,hasAllergies };
              const result = generateRecommendations(report(answers,photoLabels,'photo'), 'case-' + count++);
              assert.ok(result.recommendations.every(s=>typeof s==='string' && s.length>0 && !s.includes('undefined')));
              const handoff = createShopifyHandoff(result);
              const length = new URLSearchParams(handoff).get('packet').length;
              max = Math.max(max,length);
              assert.ok(length <= 8000,'Packet length '+length);
              }
            }
          }
        }
      }
    }
  }
  console.log('Verified combinations:',count,'; longest signed packet:',max);
});
