import { readFileSync, writeFileSync } from 'node:fs';
import { CONCERN_GUIDANCE, EXTRA_GUIDANCE, PRODUCT_KNOWLEDGE, COMMERCIAL_RULES, KNOWLEDGE_VERSION, INGREDIENT_COPY } from '../lib/forever-intelligent-knowledge-base.js';
const mdPath = new URL('../docs/Forever_Intelligent_Knowledge_Base.md', import.meta.url);
const personaPath = new URL('../docs/Forever_AI_Sales_Skincare_Consultant_Persona_v3_Irina.md', import.meta.url);
const m = [
  '# Forever Intelligent Knowledge Base — '+KNOWLEDGE_VERSION,
  'Единый источник для квиза: lib/forever-intelligent-knowledge-base.js. Этот документ генерируется из него командой node scripts/sync-irina-knowledge.mjs. Для Ирины это материал для ручной загрузки в базу знаний Shopify Inbox; автоматическая интеграция не подтверждена.',
  '## Коммерческая последовательность',
  'Осознание потребности → возможные последствия без изменения неподходящего ухода → надежда на достижимое улучшение → релевантные свойства компонентов → ценность набора → выбор доступного предложения и оплата.',
  COMMERCIAL_RULES.policy,
  'Цель: '+(COMMERCIAL_RULES.target.shareOfSoldSets*100)+'% количества проданных наборов Infinite. Только при соответствии потребностям; не принуждать к покупке. Пакеты: '+COMMERCIAL_RULES.packages.join(', ')+'. Logic: статус привилегированного клиента, пожизненные '+COMMERCIAL_RULES.logicPrivilegePercent+'% на последующие покупки по подтверждённым условиям. '+COMMERCIAL_RULES.reviewDays+' дней — возможный ориентир личной оценки, не гарантия результата.',
  '## Проверяемые составы и аргументы',
];
for(const product of Object.values(PRODUCT_KNOWLEDGE)) {
  m.push('### '+product.name, 'Назначение: '+product.role+'.', 'Компоненты: '+product.ingredients.join('; ')+'.', ...(product.caution?[product.caution]:[]), 'Источник состава: '+product.source);
}
m.push('## Аргументы по компонентам');
for (const [product, tracks] of Object.entries(INGREDIENT_COPY)) {
  if(Array.isArray(tracks)) m.push('### '+product, ...tracks);
  else for(const [track,copies] of Object.entries(tracks)) m.push('### '+product+'.'+track, ...copies);
}
m.push('## Матрица потребностей, риска и надежды');
for(const [need,g] of Object.entries({...CONCERN_GUIDANCE,...EXTRA_GUIDANCE})) {
  m.push('### '+need, ...(g.focus?['Осознание: '+g.focus.join(' / ')]:[]), 'Риск: '+(g.risk.join(' / ')||'Не использовать эмоциональную срочность.'), 'Надежда: '+g.hope.join(' / '), 'Подбор аргументов: '+(g.ingredientReasons.join(', ')||'Индивидуальный подбор, без автоматической рекомендации средства.'));
}
m.push('## Применение в диалоге','Используй не все варианты сразу, а один уместный ход, связывая его с сообщённой потребностью и подтверждёнными компонентами. Не повторяй опасения, если они уже прозвучали. При готовности выбрать пакет не повторяй консультацию — помоги оформить. При индивидуальной консультации, аллергии или выраженной реакции не используй страх для продажи. Результаты квиза использовать только при фактически доступном разрешённом контексте. Не имитировать доступ к селфи и CRM.','## Контроль качества','Проверять подлинность состава и утверждений, доступность пакета, отсутствие ложных прогнозов/гарантий и повтора. 80% — цель статистики, а не повод рекомендовать набор всем.');
writeFileSync(mdPath,m.join('\n\n')+'\n');
const block = [
  'Общая база знаний v'+KNOWLEDGE_VERSION+': «потребность → риск сохранения/возможного усиления → надежда → конкретные компоненты → ценность набора → следующий шаг». Если уместно, объясни одним предложением последствия сохранения неподходящего ухода, не прогнозируй обязательное ухудшение и не связывай его с отсутствием покупки. Сразу переключись на достижимую цель, подбери 1–3 факта из базы знаний и предложи подходящее решение. При чувствительности, аллергии, подозрении на заболевание, отказе или готовности купить не используй коммерческий страх. Не повторяй уже обсуждённый страх.',
  'Примеры направлений надежды: морщины — пептиды и гиалуронаты сыворотки; сухость — алое, глицерин, гиалуронаты, сквалан и жожоба; поры и блеск — деликатное очищение и комфорт; тон — ниацинамид и растительные экстракты крема; комплекс — три наружных средства и отдельная добавка. Для каждого случая выбери релевантное объяснение, а не перечень всего состава. Детальные варианты риска и надежды — в документе Forever Intelligent Knowledge Base.',
].join('\n\n');
let persona=readFileSync(personaPath,'utf8');
const marker=/<!-- SHARED-KNOWLEDGE-START -->[\s\S]*?<!-- SHARED-KNOWLEDGE-END -->/;
if(!marker.test(persona)) throw new Error('Missing Persona knowledge markers');
persona=persona.replace(marker, '<!-- SHARED-KNOWLEDGE-START -->\n'+block+'\n<!-- SHARED-KNOWLEDGE-END -->');
if(persona.length>25000) throw new Error('Persona exceeds 25000: '+persona.length);
writeFileSync(personaPath,persona);
console.log('Knowledge '+KNOWLEDGE_VERSION+' synchronized, Persona '+persona.length+' characters.');
