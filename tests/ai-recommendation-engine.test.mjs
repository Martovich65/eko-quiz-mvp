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

test('ingredient explanations are matched to questionnaire and photo, all four Infinity products present', () => {
  const oil = {...baseline, mainProblem:['Чорні цятки/вугрі','Постакне','Розширені пори'], primaryConcern:'Чорні цятки/вугрі', skinType:'Комбінована', waterReaction:'Жирний блиск'};
  const result = generateRecommendations(report(oil,['Видимі висипання'],'photo'),'visual-example');
  assert.equal(result.recommendationEngine.version,'2.1.0');
  assert.equal(result.recommendationEngine.offer,'infinity');
  assert.match(result.recommendations[0],/висипання/);
  assert.match(result.recommendations[0],/сліди після висипань/);
  assert.match(result.recommendations[0],/помітні пори/);
  assert.match(result.recommendations[0],/комбінован/);
  assert.match(result.recommendations[0],/алое вера/i);
  assert.match(result.recommendations[1],/кокос/i);
  assert.match(result.recommendations[1],/яблучн/i);
  assert.match(result.recommendations[2],/пептид/i);
  assert.match(result.recommendations[2],/гіалуронат/i);
  assert.match(result.recommendations[3],/ніацинамід/i);
  assert.match(result.recommendations[3],/гранат/i);
  assert.match(result.recommendations[4],/колаген/i);
  assert.match(result.recommendations[4],/рибу та пшеницю/i);
  assert.equal(result.recommendations.length,6);
  for (const product of ['Hydrating Cleanser','Firming Serum','Restoring Crème','Firming Complex']) {
    assert.ok(result.recommendations.join(' ').includes(product));
  }
  const dry = generateRecommendations(report(), 'dry');
  assert.match(dry.recommendations[1],/гліцерин/i);
  assert.match(dry.recommendations[2],/гіалуронат/i);
  assert.match(dry.recommendations[3],/сквалан/i);
  assert.match(dry.recommendations[3],/жожоба/i);
});

test('photo-source isolation; no unverified observation or Infinity upsell for other offers', () => {
  const noPhoto = generateRecommendations(report(baseline,['Видимі висипання'],'questionnaire'),'test');
  assert.doesNotMatch(noPhoto.recommendations.join(' '),/селфі|На фото|висипання/i);
  const allergy = generateRecommendations(report({...baseline,hasAllergies:'Так'}),'allergy');
  assert.equal(allergy.recommendationEngine.offer,'consultation');
  assert.doesNotMatch(allergy.recommendations.join(' '),/Forever by Infinity|Firming Complex|Hydrating Cleanser/);
  assert.match(allergy.recommendations.join(' '),/алергії/);
  const basic = generateRecommendations(report({...baseline,mainProblem:['Розширені пори'],primaryConcern:'Розширені пори',desiredResult:'Чиста шкіра'}),'basic');
  assert.equal(basic.recommendationEngine.offer,'universal');
  assert.doesNotMatch(basic.recommendations.join(' '),/Forever by Infinity|Firming Complex|Hydrating Cleanser/);
  assert.match(basic.recommendations[0],/Універсальн(?:ий набір|ого набору)/);
});

test('multiple session seeds keep ingredient facts and offer consistent', () => {
  const variants = new Set();
  for (let n=0;n<200;n++) {
    const result = generateRecommendations(report(), 'ingredient-case-'+n);
    assert.equal(result.recommendationEngine.offer,'infinity');
    assert.match(result.recommendations[4],/рибу та пшеницю/);
    assert.doesNotMatch(result.recommendations.join(' '),/25%|гарантован|виліковує|органічн|SPF/);
    variants.add(result.recommendations.join(' '));
  }
  assert.ok(variants.size >= 180);
  console.log('Distinct ingredient-aware texts:', variants.size, 'of 200 sessions');
});

test('shared knowledge: selected risk and matching hope appear in sequence before facts and set value', async () => {
  const { CONCERN_GUIDANCE, EXTRA_GUIDANCE, KNOWLEDGE_VERSION, COMMERCIAL_RULES, PRODUCT_KNOWLEDGE } =
    await import('../lib/forever-intelligent-knowledge-base.js');
  assert.equal(Object.keys(CONCERN_GUIDANCE).length, 10);
  assert.equal(Object.keys(PRODUCT_KNOWLEDGE).length, 4);
  assert.equal(COMMERCIAL_RULES.target.shareOfSoldSets, 0.8);
  assert.equal(COMMERCIAL_RULES.logicPrivilegePercent, 5);
  for (const [need, input] of [
    ['Зморшки', {...baseline, skinType:'Нормальна',waterReaction:'Норма'}],
    ['dryness', baseline],
    ['Пігментація', {...baseline, mainProblem:['Пігментація'],primaryConcern:'Пігментація',skinType:'Нормальна',waterReaction:'Норма',desiredResult:'Сяйво'}],
    ['Тьмяний колір', {...baseline,mainProblem:['Тьмяний колір'],primaryConcern:'Тьмяний колір',skinType:'Нормальна',waterReaction:'Норма',desiredResult:'Сяйво'}],
    ['Чорні цятки/вугрі', {...baseline,mainProblem:['Чорні цятки/вугрі'],primaryConcern:'Чорні цятки/вугрі',skinType:'Комбінована',waterReaction:'Жирний блиск'}],
    ['Розширені пори', {...baseline,mainProblem:['Розширені пори'],primaryConcern:'Розширені пори',skinType:'Жирна',waterReaction:'Жирний блиск'}],
  ]) {
    const guidance = CONCERN_GUIDANCE[need] ?? EXTRA_GUIDANCE[need];
    for (let i=0;i<60;i++) {
      const result = generateRecommendations(report(input), need+'-'+i);
      assert.equal(result.recommendationEngine.knowledgeVersion,KNOWLEDGE_VERSION);
      assert.equal(result.recommendationEngine.guidance,need);
      assert.equal(result.recommendationEngine.offer,'infinity');
      const opening = result.recommendations[0];
      const risk = guidance.risk.find(t=>opening.includes(t));
      const hope = guidance.hope.find(t=>opening.includes(t));
      assert.ok(risk && hope && opening.indexOf(risk)<opening.indexOf(hope), need);
      assert.deepEqual(result.recommendationEngine.steps,COMMERCIAL_RULES.steps);
      for (const product of Object.values(PRODUCT_KNOWLEDGE)) {
        assert.ok(result.recommendations.slice(1,5).some(t=>t.includes(product.name)),product.name);
      }
      assert.match(result.recommendations[5],/пакет|комплектаці|пропозиці/);
    }
  }
});

test('sensitive and individual requests bypass commercial deterioration messaging', () => {
  for (const answers of [
    {...baseline,hasAllergies:'Так'},
    {...baseline,waterReaction:'Почервоніння'},
    {...baseline,primaryConcern:'Акне / Висипання',mainProblem:['Акне / Висипання']},
    {...baseline,primaryConcern:'Набряки',mainProblem:['Набряки']},
  ]) {
    const result = generateRecommendations(report(answers),'safe');
    assert.equal(result.recommendationEngine.offer,'consultation');
    assert.ok(!result.recommendationEngine.steps.includes('risk'));
    assert.doesNotMatch(result.recommendations.join(' '),/Forever by Infinity|Firming Complex|(?:^|\s)акційн|погіршення|стануть помітнішими/);
  }
});

test('actual dry-skin test case: integrated opening, all seven stages and distinct new text survive Shopify handoff', async () => {
  const {createDecipheriv, verify} = await import('node:crypto');
  const {privateKey, publicKey} = generateKeyPairSync('ec', {namedCurve:'prime256v1'});
  const old = process.env.SKIN_HANDOFF_SIGNING_KEY;
  process.env.SKIN_HANDOFF_SIGNING_KEY = Buffer.from(privateKey.export({type:'pkcs8', format:'pem'})).toString('base64');
  try {
    for(let i=0;i<60;i++){
      const r = generateRecommendations(report(), 'dry-live-case-v21-'+i);
      assert.equal(r.recommendationEngine.version, '2.1.0');
      assert.deepEqual(r.recommendationEngine.steps, ['concern','risk','hope','ingredient_reason','set_value','desire','next_step']);
      assert.match(r.recommendations[0], /зморшки/i);
      assert.match(r.recommendations[0], /стягнутість|стягує/i);
      assert.match(r.recommendations[0], /волог|зволож/i);
      assert.doesNotMatch(r.recommendations[0],/Ви звернули увагу на зморшки й бажаєте доглядати|не варто відкладати увагу до зволоження|Є можливість зробити щоденний догляд комфортнішим/);
      assert.match(r.recommendations[5],/оберіть/i);
      const params = new URLSearchParams(createShopifyHandoff(r));
      const raw = Buffer.from(params.get('packet'),'base64url');
      const decipher = createDecipheriv('aes-256-gcm',Buffer.from(params.get('access'),'base64url'),raw.subarray(0,12));
      decipher.setAAD(Buffer.from('forever:eko-krasa-test:193256063268:v1'));
      decipher.setAuthTag(raw.subarray(-16));
      const clear = Buffer.concat([decipher.update(raw.subarray(12,-16)),decipher.final()]);
      assert.equal(verify('sha256',clear.subarray(64),{key:publicKey,dsaEncoding:'ieee-p1363'},clear.subarray(0,64)),true);
      assert.deepEqual(JSON.parse(clear.subarray(64)).recommendations,r.recommendations);
    }
  } finally { if(old === undefined) delete process.env.SKIN_HANDOFF_SIGNING_KEY; else process.env.SKIN_HANDOFF_SIGNING_KEY=old; }
});

test('each basic-care path has a specific argument and next action without unverified ingredients or an Infinity upsell', () => {
  for (const primaryConcern of ['Розширені пори','Чорні цятки/вугрі','Тьмяний колір','Пігментація']){
    const answers={...baseline,mainProblem:[primaryConcern],primaryConcern,desiredResult:'Чиста шкіра',age:'25-35',skinType:'Комбінована',waterReaction:'Жирний блиск'};
    for(let i=0;i<20;i++){
      const result=generateRecommendations(report(answers),primaryConcern+i);
      assert.equal(result.recommendationEngine.offer,'universal');
      assert.equal(result.recommendations.length,3);
      assert.match(result.recommendations[0],/Універсальний набір/);
      assert.match(result.recommendations[1],/очищення|вмивання/);
      assert.match(result.recommendations[2],/набір|набору/i);
      assert.doesNotMatch(result.recommendations.join(' '),/Forever by Infinity|Firming Complex|Hydrating Cleanser/);
    }
  }
});
