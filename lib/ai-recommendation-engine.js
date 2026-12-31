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
export const ENGINE_VERSION = '1.1.0';

const FOCUS = {
  'Акне / Висипання': ['Розумію, що вас непокоять висипання.', 'Ви хочете бачити шкіру чистішою, і висипання зараз турбують вас найбільше.', 'Почнімо з того, що вас найбільше хвилює: висипань.'],
  'Постакне': ['Вам хочеться, щоб сліди після висипань були менш помітними.', 'Розумію ваше бажання бачити рівніший тон шкіри після висипань.', 'Помітні сліди після висипань — те, на чому ви хочете зосередитися.'],
  'Розширені пори': ['Ви хочете, щоб шкіра виглядала гладенькою і пори менше впадали в око.', 'Вас турбує вигляд розширених пор.', 'Розумію, чому вам хочеться бачити рівнішу текстуру шкіри.'],
  'Чорні цятки/вугрі': ['Ви найбільше хочете позбутися помітних чорних цяток.', 'Розумію ваше бажання бачити шкіру чистішою, без помітних чорних цяток.', 'Чорні цятки — перше, що ви хотіли б змінити у вигляді своєї шкіри.'],
  'Купероз': ['Вас найбільше непокоїть почервоніння.', 'Ви зазначили купероз — у підборі догляду варто бути особливо уважними.', 'Розумію, що для вас дуже важливо підібрати комфортний догляд через почервоніння.'],
  'Зморшки': ['З ваших відповідей бачу, що вам хочеться більш гладенької шкіри.', 'Ви хочете, щоб зморшки менше впадали в око.', 'Розумію ваше бажання зберегти пружний, свіжий вигляд шкіри.'],
  'Чутливість': ['Для вас особливо важливо, щоб догляд був комфортним.', 'Ви зазначили чутливість шкіри, і це важливо врахувати.', 'Розумію, що вам не хочеться знову зіткнутися з дискомфортом від косметики.'],
  'Пігментація': ['Вам хочеться бачити рівніший тон шкіри.', 'Пігментні плями — головне, що ви хотіли б зробити менш помітним.', 'Розумію ваше бажання бачити більш однорідний тон обличчя.'],
  'Набряки': ['Вам хочеться мати свіжіший вигляд обличчя, особливо там, де турбує припухлість.', 'Ви зазначили набряки, і саме цей запит для вас найважливіший.', 'Розумію, що припухлість може турбувати вас найбільше.'],
  'Тьмяний колір': ['Вам хочеться повернути шкірі свіжий, доглянутий вигляд.', 'Ви хотіли б бачити більше природного сяйва у дзеркалі.', 'Розумію ваше бажання зробити вигляд шкіри більш свіжим.'],
};
const CONCERN_NAMES = {
  'Акне / Висипання':'висипання', 'Постакне':'сліди після висипань', 'Розширені пори':'помітні пори',
  'Чорні цятки/вугрі':'чорні цятки', 'Купероз':'почервоніння', 'Зморшки':'вікові лінії',
  'Чутливість':'чутливість шкіри', 'Пігментація':'пігментні плями', 'Набряки':'припухлість', 'Тьмяний колір':'тьмяний тон',
};
const PHOTO_WORDS = {
  'Носогубні складки':'носогубні складки', 'Лінії на лобі':'лінії на лобі',
  'Тонкі лінії навколо очей':'тонкі лінії навколо очей', 'Лінії біля зовнішніх кутиків очей':'лінії біля кутиків очей',
  'Помітні пори на лобі':'помітні пори на лобі', 'Помітні пори на лівій щоці':'пори на лівій щоці', 'Помітні пори на правій щоці':'пори на правій щоці',
  'Помітні пори в зоні підборіддя':'пори на підборідді', 'Чорні цятки':'чорні цятки', 'Видимі висипання':'висипання',
  'Припухлість під очима':'припухлість під очима', 'Темні кола під очима':'темні кола під очима', 'Плями на шкірі':'плями на шкірі',
};
const CARE = {
  'Акне / Висипання':'Не намагайтеся прибрати висипання агресивним очищенням.',
  'Постакне':'Важливо врахувати характер слідів і не поспішати з інтенсивним відлущуванням.',
  'Розширені пори':'Я б почала з м’якого очищення, щоб шкіра залишалася комфортною на дотик.',
  'Чорні цятки/вугрі':'Важливо очищати шкіру делікатно, а не терти її до скрипу.',
  'Купероз':'Спочатку важливо з’ясувати, на які засоби реагує шкіра.',
  'Зморшки':'Почнімо з регулярного зволоження та антивікового догляду.',
  'Чутливість':'Спочатку варто уточнити, як шкіра переносить різні компоненти.',
  'Пігментація':'Для рівнішого вигляду важливо також не забувати про щоденний захист від сонця.',
  'Набряки':'Причини припухлості можуть бути різними, тому не варто покладатися лише на косметику.',
  'Тьмяний колір':'Почнімо з очищення та зволоження, щоб підтримувати доглянутий вигляд.',
};

// Contextual statements, verified ingredient names and conservative cosmetic roles.
// These fragments are selected by needs, not randomly substituted between products.
const INGREDIENT_COPY = {
  cleanser: {
    oil: [
      'Hydrating Cleanser: очищувальні компоненти з кокоса та яблучних амінокислот допомагають змити надлишок шкірного жиру. Соняшникова олія доповнює м’яку формулу.',
      'Почніть із Hydrating Cleanser: м’які очищувальні речовини на основі кокосових і яблучних компонентів допоможуть змити забруднення без жорсткого очищення.',
      'Для щоденного вмивання — Hydrating Cleanser з компонентами кокоса, яблучними амінокислотами та соняшниковою олією. Його завдання — дбайливе очищення.',
    ],
    moisture: [
      'Hydrating Cleanser з алое вера, гліцерином і соняшниковою олією — делікатний перший крок, коли хочеться м’якого, комфортного очищення.',
      'Почніть з Hydrating Cleanser: крім м’яких очищувальних компонентів, він містить алое вера та гліцерин, які цінують за зволожувальні властивості.',
      'Hydrating Cleanser з алое, соняшниковою олією та гліцерином створений для м’якого очищення, яким варто починати щоденний догляд.',
    ],
  },
  serum: {
    age: [
      'Для антивікового етапу — Firming Serum з комплексом пептидів, гіалуронатами та алое вера. Пептиди входять до формули догляду за пружністю шкіри, а гіалуронати допомагають утримувати вологу.',
      'Firming Serum поєднує антивікові пептиди та зволожувальні гіалуронати. Це саме той етап догляду, на якому варто зосередитися, якщо вас цікавить вигляд вікових ліній.',
      'У Firming Serum, крім алое вера, є пептиди та дві форми гіалуронату натрію. Сироватка створена для антивікового догляду з акцентом на зволоження та пружний вигляд.',
    ],
    moisture: [
      'Далі — Firming Serum з двома формами гіалуронату натрію та гліцерином. Ці зволожувальні компоненти доповнюють антивікову формулу з пептидами.',
      'Мені подобається поєднання алое вера, гліцерину та гіалуронатів у Firming Serum: вони допомагають підтримувати зволожений вигляд шкіри, а пептиди доповнюють антивіковий догляд.',
      'Firming Serum містить гіалуронати, які допомагають утримувати вологу, а також пептиди. Це зволожувальний етап вашого антивікового догляду.',
    ],
  },
  creme: {
    tone: [
      'Restoring Crème з ніацинамідом, екстрактами граната й зеленого чаю — цікавий вибір для щоденного догляду за тоном і текстурою. Алое та сквалан доповнюють зволожувальну формулу.',
      'Для доглянутого, рівнішого на вигляд тону зверніть увагу на Restoring Crème: у ньому є ніацинамід (вітамін B3), гранат та асаї, а також пом’якшувальні компоненти.',
      'Завершіть догляд Restoring Crème з ніацинамідом та рослинними екстрактами граната й асаї. У складі також є гіалуронат і сквалан для зволоження та м’якості.',
    ],
    moisture: [
      'Restoring Crème містить сквалан, ефіри жожоба та гіалуронат натрію. Ці компоненти цінують за пом’якшення й зволоження; вони доповнять попередні етапи.',
      'На завершення — Restoring Crème. Поєднання сквалану, жожоба, бета-глюкану та зволожувальних цукрів особливо цікаве, коли шкірі бракує комфорту.',
      'У Restoring Crème є сквалан, ефіри жожоба, ніацинамід і гіалуронат: формула створена для зволоження, м’якості та підтримання доглянутого вигляду.',
    ],
    oil: [
      'Restoring Crème з ніацинамідом і скваланом доповнює очищення зволоженням. Звертайте увагу на комфорт різних ділянок обличчя.',
      'Restoring Crème містить ніацинамід, гіалуронат натрію та сквалан. Він доповнює догляд, у якому важливо поєднати очищення з підтримкою зволоженості.',
      'Щоб не зводити весь догляд лише до очищення, зверніть увагу на Restoring Crème з алое, ніацинамідом та пом’якшувальним скваланом.',
    ],
  },
  complex: [
    'Особливість набору — Firming Complex, окрема харчова добавка з морським колагеном, фітоцерамідами, вітаміном C і біотином. Вітамін C сприяє нормальному утворенню колагену. Добавка містить рибу та пшеницю; важливо врахувати склад і обмеження на упаковці.',
    'Forever by Infinity доповнює зовнішній догляд Firming Complex: у його складі морський колаген, фітоцераміди пшениці, концентрат дині, вітамін C і біотин. Це харчова добавка; містить рибу та пшеницю, тому перевірте маркування перед вживанням.',
    'Три засоби працюють у вашому щоденному косметичному догляді, а Firming Complex — окрема харчова добавка з колагеном, фітоцерамідами, вітаміном C і біотином. Біотин сприяє підтриманню нормального стану шкіри. Добавка містить рибу та пшеницю; перевірте обмеження на упаковці.',
  ],
};

const AGE_CUES = new Set(['Носогубні складки', 'Лінії на лобі', 'Тонкі лінії навколо очей', 'Лінії біля зовнішніх кутиків очей']);
const PORE_CUES = new Set(['Помітні пори на лобі', 'Помітні пори на лівій щоці', 'Помітні пори на правій щоці', 'Помітні пори в зоні підборіддя', 'Чорні цятки']);
const KNOWN_CONCERNS = new Set(Object.keys(FOCUS));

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
  return choose('photo', ['На вашому селфі видно ' + shown + '.', 'На фото можна помітити ' + shown + '.']);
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
  const intro = FOCUS[primary] ? choose('focus:' + primary, FOCUS[primary]) : 'Почнімо з ваших потреб у догляді.';
  const extra = selected.filter(c => c !== primary).slice(0,2).map(c => CONCERN_NAMES[c]);
  const additional = extra.length ? choose('additional', ['Ви згадали й інші особливості: ' + joinLabels(extra) + '.', 'Ви також зазначили ' + joinLabels(extra) + '.']) : '';
  const photo = photoSentence(detected, primary, choose);
  const context = skinContext(answers, choose);
  const opening = [intro, additional, photo, context].filter(Boolean).join(' ');
  const recommendations = [];
  if (offer === 'infinity') {
    const dry = answers.skinType === 'Суха' || answers.waterReaction === 'Стягнутість';
    const oily = answers.skinType === 'Жирна' || answers.skinType === 'Комбінована' || answers.waterReaction === 'Жирний блиск';
    const pores = selected.some(c => ['Розширені пори','Чорні цятки/вугрі'].includes(c)) || detected.some(l => PORE_CUES.has(l));
    const tone = selected.some(c => ['Тьмяний колір','Пігментація','Постакне'].includes(c)) || answers.desiredResult === 'Сяйво' || detected.includes('Плями на шкірі');
    const age = selected.includes('Зморшки') || answers.desiredResult === 'Омолодження' || detected.some(l => AGE_CUES.has(l));
    const bridge = choose('bridge', [
      'Я б обрала Forever by Infinity: це готова антивікова система з трьома косметичними засобами на основі алое вера й окремим комплексом для внутрішнього застосування.',
      'Саме тому рекомендую розглянути Forever by Infinity — антивіковий набір, у якому очищення, сироватка та крем з алое вера доповнюються окремою харчовою добавкою.',
      'Замість пошуку окремих засобів пропоную Forever by Infinity: продуманий антивіковий догляд з алое вера, який об’єднує три зовнішні засоби та Firming Complex.',
    ]);
    recommendations.push([opening, bridge].filter(Boolean).join(' '));
    recommendations.push(choose('cleanser', INGREDIENT_COPY.cleanser[(oily || pores) && !dry ? 'oil' : 'moisture']));
    recommendations.push(choose('serum', INGREDIENT_COPY.serum[dry || !age ? 'moisture' : 'age']));
    recommendations.push(choose('creme', INGREDIENT_COPY.creme[tone ? 'tone' : dry || !oily ? 'moisture' : 'oil']));
    recommendations.push(choose('complex', INGREDIENT_COPY.complex));
    // No static prices, fictitious deadlines or promises of clearing skin.
    recommendations.push(choose('close', [
      'Уявіть ранковий догляд, після якого приємно бачити в дзеркалі свіжу, зволожену шкіру. Не потрібно самостійно збирати засоби: оберіть свій набір Forever by Infinity та почніть піклуватися про себе вже сьогодні.',
      'Ви вже знаєте, чому варто приділити увагу. Зробіть наступний крок: перегляньте комплектації та оберіть Forever by Infinity на запропонованих умовах.',
      'Хочеться, щоб щоденний догляд був простим і приємним. Оберіть зручну комплектацію Forever by Infinity нижче й почніть дбати про свіжий, доглянутий вигляд шкіри.',
      'Не потрібно відкладати турботу про себе до особливої нагоди. Перегляньте варіанти Forever by Infinity та оберіть комплект, з якого зручно почати вже зараз.',
    ]));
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
    recommendationEngine: { version: ENGINE_VERSION, offer, reason },
  };
}
