import { resultsEnabled } from '../lib/quiz-environment';
import { useState, useRef, useCallback, useEffect } from 'react';
import { skinConcerns } from '../lib/skin-concerns';

function normalizeUkrainianMobile(value) {
  const input = value.trim();
  if (!/^\+?[\d\s()./-]+$/.test(input)) return null;

  const compact = input.replace(/[\s()./-]/g, '');
  const national = compact.replace(/^(?:\+380|00380|380)(?=\d{9}$)/, '0');
  if (!/^0(?:67|68|96|97|98|77|50|66|95|99|75|63|73|93)\d{7}$/.test(national)) return null;

  return '+38' + national;
}

async function addSelfieToResult(url, selfie) {
  const destination = new URL(url);
  const params = new URLSearchParams(destination.hash.slice(1));
  const access = params.get('access');
  const packet = params.get('packet');
  if (destination.origin !== 'https://eko-krasa-test.myshopify.com' || !access || !packet) return url;
  const image = new Image();
  image.src = selfie.image;
  await image.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 360 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const drawing = canvas.getContext('2d');
  if (!drawing) return url;
  drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
  let thumbnail = canvas.toDataURL('image/jpeg', 0.65);
  if (thumbnail.length > 20000) thumbnail = canvas.toDataURL('image/jpeg', 0.38);
  if (thumbnail.length > 20000) {
    canvas.width = Math.round(canvas.width * 0.65);
    canvas.height = Math.round(canvas.height * 0.65);
    drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
    thumbnail = canvas.toDataURL('image/jpeg', 0.5);
  }
  if (thumbnail.length > 20000) return url;
  const keyBytes = Uint8Array.from(atob(access.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoder = new TextEncoder();
  const body = encoder.encode(JSON.stringify({thumbnail, rectangle: selfie.rectangle, expires: Date.now() + 30 * 60000}));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: encoder.encode('forever-selfie:' + packet),
  }, key, body));
  const bytes = new Uint8Array(iv.length + encrypted.length);
  bytes.set(iv);
  bytes.set(encrypted, iv.length);
  params.set('selfie', btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''));
  destination.hash = params.toString();
  return destination.href;
}

export function getServerSideProps() {
  return { props: { preview: resultsEnabled } };
}

export default function Quiz({ preview }) {
  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState(null);
  const [loading, setLoading] = useState(false);
  const [faceppConsent, setFaceppConsent] = useState(false);
  const [storageConsent, setStorageConsent] = useState(false);
  const [scanError, setScanError] = useState(false);
  const photoForResult = useRef(null);
  const photoDimensions = useRef(null);
  const questionnaireId = useRef(null);
  const photoSubmitted = useRef(false);
  const submitting = useRef(false);
  const [analysisToken, setAnalysisToken] = useState(null);
  const [resultStatus, setResultStatus] = useState('idle');
  const [pendingResult, setPendingResult] = useState(null);
  const [answers, setAnswers] = useState({});
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const attachVideo = useCallback((video) => {
    videoRef.current = video;
    if (video && streamRef.current) video.srcObject = streamRef.current;
  }, []);

  const startCamera = async () => {
    setScanError(false);
    setStep(1);
    setPhoto(null);
    setCameraReady(false);
    setCameraError('');
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
    } catch {
      setCameraError('Не вдалося відкрити камеру. Перевірте дозвіл і спробуйте ще раз.');
    }
  };

  const takePhoto = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const snapshot = canvas.toDataURL('image/jpeg', 0.85);
    if (!snapshot.startsWith('data:image/jpeg;base64,')) return;

    photoDimensions.current = {width: canvas.width, height: canvas.height};
    setPhoto(snapshot);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const continueWithoutPhoto = () => {
    questionnaireId.current ??= crypto.randomUUID();
    photoForResult.current = null;
    setAnalysisToken(null);
    setPhoto(null);
    setStep(2);
  };

  // Анализ фото
  const runAnalysis = async () => {
    setLoading(true);
    setScanError(false);
    photoSubmitted.current = faceppConsent;

    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          image: photo,
          ...photoDimensions.current,
          faceppConsent,
        }),
      });

      const data = await res.json();

      if (preview && (!res.ok || !data.analysisToken)) throw new Error('Face++ scan failed');
      questionnaireId.current = null;
      photoForResult.current = data.analysisToken ? {image: photo, rectangle: data.rectangle} : null;
      setAnalysisToken(data.analysisToken ?? null);
      setPhoto(null);
      setStep(2);
    } catch {
      if (preview) setScanError(true);
      else setStep(2);
    } finally {
      setLoading(false);
    }
  };

  // Сохранение ответа
  const saveAnswer = (key, value) => {
    setAnswers((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  // Крок 1
  const selectSkinType = (value) => {
    saveAnswer('skinType', value);
    setStep(3);
  };

  // Крок 2
  const selectedConcerns = answers.mainProblem ?? [];

  const toggleConcern = (value) => {
    setAnswers((previous) => {
      const selected = previous.mainProblem ?? [];
      const next = selected.includes(value)
        ? selected.filter((concern) => concern !== value)
        : [...selected, value];
      return { ...previous, mainProblem: next, primaryConcern: next.includes(previous.primaryConcern) ? previous.primaryConcern : undefined };
    });
  };

  // Крок 3
  const selectWaterReaction = (value) => {
    saveAnswer('waterReaction', value);
    setStep(5);
  };

  // Крок 4
  const selectDesiredResult = (value) => {
    saveAnswer('desiredResult', value);
    setStep(6);
  };

  // Крок 5
  const selectAge = (value) => {
    saveAnswer('age', value);
    setStep(7);
  };

  // Крок 6
  const selectAllergies = (value) => {
    saveAnswer('hasAllergies', value);
    setStep(8);
  };

  const phone = normalizeUkrainianMobile(phoneInput);
  const showPhoneError = !phone && (phoneTouched || phoneInput.length > 0);

  // Проверка email для активации кнопки
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    emailInput.trim()
  );

  const canContinue = Boolean(nameInput.trim() && isEmailValid && phone);

  const openResult = async () => {
    if (submitting.current || (preview && !storageConsent)) return;
    submitting.current = true;
    setResultStatus('loading');
    try {
      const response = await fetch('/api/quiz/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ analysisToken, questionnaireId: questionnaireId.current, answers, consent: { storage: storageConsent, crm: storageConsent, facepp: photoSubmitted.current } }),
      });
      if (!response.ok) throw new Error('Result unavailable');
      const { url, crm } = await response.json();
      const destination = photoForResult.current
        ? await addSelfieToResult(url, photoForResult.current).catch(() => url)
        : url;
      if (crm === 'pending' || crm === 'needs_review') {
        setPendingResult(destination);
        setResultStatus(crm);
        submitting.current = false;
        return;
      }
      window.location.assign(destination);
    } catch {
      submitting.current = false;
      setResultStatus('error');
    }
  };

  const saveContact = () => {
    if (!canContinue) return;

    setAnswers((previous) => ({
      ...previous,
      name: nameInput.trim(),
      email: emailInput.trim(),
      phone,
    }));
    setStep(9);
  };

  return (
    <div
      className="forever-quiz"
      style={{
        padding: '20px',
        textAlign: 'center',
        fontFamily: 'sans-serif',
      }}
    >
      {/* Стартовый экран */}
      {step === 0 && (
        <div>
          <h1>Еко краса AI: Аналіз шкіри</h1>

          {preview && <p><label><input type="checkbox" checked={faceppConsent}
            onChange={(event) => setFaceppConsent(event.target.checked)} />
            Я погоджуюся на передачу селфі сервісу Face++ для аналізу видимих ознак шкіри.
          </label></p>}
          <button
            disabled={preview && !faceppConsent}
            onClick={startCamera}
            style={{
              padding: '15px 30px',
              fontSize: '18px',
            }}
          >
            Почати тест
          </button>
          {preview && <p><button type="button" onClick={continueWithoutPhoto}>Пройти анкету без фото</button></p>}
        </div>
      )}

      {/* Камера */}
      {step === 1 && (
        <div>
          {!photo ? (
            <>
              <section aria-labelledby="camera-instructions" style={{ maxWidth: '440px', margin: '0 auto 16px', textAlign: 'left' }}>
                <h2 id="camera-instructions" style={{ margin: '0 0 8px', fontSize: '1.15rem' }}>Перед тим як зробити селфі</h2>
                <ul style={{ margin: 0, paddingInlineStart: '1.25em' }}>
                  <li>Зніміть макіяж та окуляри, а волосся зберіть у пучок.</li>
                  <li>Подбайте про рівномірне освітлення обличчя та, за можливості, уникайте тіней.</li>
                  <li>Тримайте обличчя по центру кадру та зберігайте нейтральний вираз.</li>
                </ul>
              </section>
              <video
                ref={attachVideo}
                autoPlay
                muted
                playsInline
                onPlaying={() => setCameraReady(true)}
                style={{
                  width: '100%',
                  maxWidth: '400px',
                  borderRadius: '10px',
                }}
              />

              <br />

              {cameraReady && (
                <button type="button" onClick={takePhoto} style={{ marginTop: '10px' }}>
                  Зробити фото
                </button>
              )}
              {!cameraReady && !cameraError && <p role="status">Камера запускається…</p>}
              {cameraError && <p role="alert">{cameraError}</p>}
              {cameraError && <button type="button" onClick={startCamera}>Спробувати ще раз</button>}
            </>
          ) : (
            <>
              <img
                src={photo}
                alt="Фото"
                style={{
                  width: '100%',
                  maxWidth: '400px',
                  borderRadius: '10px',
                }}
              />

              <br />

              <button
                onClick={runAnalysis}
                disabled={loading}
                style={{ marginTop: '10px' }}
              >
                {loading
                  ? 'Аналізуємо...'
                  : 'Підтвердити та аналізувати'}
              </button>

              <button
                onClick={startCamera}
                disabled={loading}
                style={{ marginLeft: '10px' }}
              >
                Перезняти
              </button>
            </>
          )}
          {preview && (scanError || cameraError) && (
            <p><button type="button" onClick={continueWithoutPhoto}>Продовжити за анкетою без фото</button></p>
          )}
        </div>
      )}

      {/* Крок 1 */}
      {step === 2 && (
        <div>
          <h2>Крок 1 із 8</h2>
          <h3>Який у вас тип шкіри?</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '300px', margin: '20px auto' }}>
            <button onClick={() => selectSkinType('Жирна')}>Жирна</button>
            <button onClick={() => selectSkinType('Суха')}>Суха</button>
            <button onClick={() => selectSkinType('Комбінована')}>Комбінована</button>
            <button onClick={() => selectSkinType('Нормальна')}>Нормальна</button>
          </div>
        </div>
      )}

      {/* Крок 2 */}
      {step === 3 && (
        <div>
          <h2>Крок 2 із 8</h2>
          <h3>Що вас турбує у стані шкіри?</h3>
          <p>Позначте всі варіанти, які вас турбують. Можна вибрати кілька або всі.</p>

          <div role="group" aria-label="Що вас турбує у стані шкіри?" style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '320px', margin: '20px auto', textAlign: 'left' }}>
            {skinConcerns.map((concern) => (
              <label key={concern} style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '40px' }}>
                <input type="checkbox" checked={selectedConcerns.includes(concern)} onChange={() => toggleConcern(concern)} />
                {concern}
              </label>
            ))}
          </div>
          {selectedConcerns.length > 1 && (
            <fieldset style={{ maxWidth: '320px', margin: '20px auto', textAlign: 'left' }}>
              <legend>Що для вас найважливіше зараз?</legend>
              {selectedConcerns.map((concern) => (
                <label key={concern} style={{ display: 'block', padding: '8px 0' }}>
                  <input type="radio" name="primary-concern" checked={answers.primaryConcern === concern}
                    onChange={() => saveAnswer('primaryConcern', concern)} /> {concern}
                </label>
              ))}
            </fieldset>
          )}
          <button type="button" disabled={!selectedConcerns.length || (selectedConcerns.length > 1 && !answers.primaryConcern)}
            onClick={() => setStep(4)}>Далі</button>
        </div>
      )}

      {/* Крок 3 */}
      {step === 4 && (
        <div>
          <h2>Крок 3 із 8</h2>
          <h3>Як шкіра реагує на воду?</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '320px', margin: '20px auto' }}>
            <button onClick={() => selectWaterReaction('Стягнутість')}>Стягнутість</button>
            <button onClick={() => selectWaterReaction('Почервоніння')}>Почервоніння</button>
            <button onClick={() => selectWaterReaction('Жирний блиск')}>Жирний блиск</button>
            <button onClick={() => selectWaterReaction('Норма')}>Норма</button>
          </div>
        </div>
      )}

      {/* Крок 4 */}
      {step === 5 && (
        <div>
          <h2>Крок 4 із 8</h2>
          <h3>Який результат ви хочете отримати?</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '320px', margin: '20px auto' }}>
            <button onClick={() => selectDesiredResult('Сяйво')}>Сяйво</button>
            <button onClick={() => selectDesiredResult('Чиста шкіра')}>Чиста шкіра</button>
            <button onClick={() => selectDesiredResult('Омолодження')}>Омолодження</button>
          </div>
        </div>
      )}

      {/* Крок 5 */}
      {step === 6 && (
        <div>
          <h2>Крок 5 із 8</h2>
          <h3>Оберіть вашу вікову категорію</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '320px', margin: '20px auto' }}>
            <button onClick={() => selectAge('до 25')}>до 25</button>
            <button onClick={() => selectAge('25-35')}>25-35</button>
            <button onClick={() => selectAge('35-45')}>35-45</button>
            <button onClick={() => selectAge('45+')}>45+</button>
          </div>
        </div>
      )}

      {/* Крок 6 */}
      {step === 7 && (
        <div>
          <h2>Крок 6 із 8</h2>
          <h3>Чи є у вас алергії?</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '320px', margin: '20px auto' }}>
            <button onClick={() => selectAllergies('Так')}>Так</button>
            <button onClick={() => selectAllergies('Ні')}>Ні</button>
          </div>
        </div>
      )}

      {/* Крок 7 */}
      {step === 8 && (
        <div>
          <h2>Крок 7 із 8</h2>
          <h3>Введіть ваші контактні дані</h3>

          <div style={{ maxWidth: '320px', margin: '0 auto 14px', textAlign: 'left' }}>
            <label htmlFor="quiz-name" style={{ display: 'block', marginBottom: '6px', fontWeight: 600 }}>
              Ваше ім'я
            </label>
            <input
              id="quiz-name"
              type="text"
              autoComplete="given-name"
              value={nameInput}
              onChange={(event) => setNameInput(event.target.value)}
              required
              style={{ boxSizing: 'border-box', width: '100%', padding: '12px', borderRadius: '6px', border: '1px solid #ccc', fontSize: '16px' }}
            />
          </div>

          <div style={{ maxWidth: '320px', margin: '0 auto 14px', textAlign: 'left' }}>
            <label htmlFor="quiz-email" style={{ display: 'block', marginBottom: '6px', fontWeight: 600 }}>
              E-mail
            </label>
            <input
              id="quiz-email"
              type="email"
              autoComplete="email"
              value={emailInput}
              onChange={(event) => setEmailInput(event.target.value)}
              placeholder="example@email.com"
              required
              style={{ boxSizing: 'border-box', width: '100%', padding: '12px', borderRadius: '6px', border: '1px solid #ccc', fontSize: '16px' }}
            />
          </div>

          <div style={{ maxWidth: '320px', margin: '4px auto 14px', textAlign: 'left' }}>
            <label htmlFor="quiz-phone" style={{ display: 'block', marginBottom: '6px', fontWeight: 600 }}>
              Номер мобільного телефону
            </label>
            <input
              id="quiz-phone"
              type="tel"
              autoComplete="tel"
              value={phoneInput}
              onChange={(event) => setPhoneInput(event.target.value)}
              onBlur={() => setPhoneTouched(true)}
              placeholder="+380 67 123 45 67"
              required
              aria-invalid={showPhoneError}
              aria-describedby={showPhoneError ? 'quiz-phone-error' : undefined}
              style={{
                boxSizing: 'border-box',
                padding: '12px',
                width: '100%',
                borderRadius: '6px',
                border: showPhoneError ? '1px solid #a1213a' : '1px solid #ccc',
                fontSize: '16px',
              }}
            />
            {showPhoneError && (
              <p id="quiz-phone-error" style={{ color: '#a1213a', margin: '6px 0 0' }}>
                Введіть український мобільний номер, наприклад +380 67 123 45 67.
              </p>
            )}
          </div>

          <button
            onClick={saveContact}
            disabled={!canContinue}
          >
            Далі
          </button>
        </div>
      )}

      {step === 1 && scanError && <p role="alert">Face++ не зміг обробити фото. Спробуйте ще раз або зробіть нове селфі.</p>}

      {/* Экран проверки */}
      {step === 9 && (
        <div>
          <p>Крок 8 із 8</p>
          <h2 style={{ maxWidth: '540px', margin: '0 auto 24px', fontSize: 'clamp(24px, 5vw, 32px)', lineHeight: 1.25, color: '#2f2c3e' }}>
            Перевірте свої відповіді та підтвердіть, що вони справжні
          </h2>

          <p><strong>Тип шкіри:</strong> {answers.skinType}</p>
          <p><strong>Що вас турбує:</strong> {selectedConcerns.join(', ')}</p>
          <p><strong>Головний пріоритет:</strong> {answers.primaryConcern ?? selectedConcerns[0]}</p>
          <p><strong>Реакція на воду:</strong> {answers.waterReaction}</p>
          <p><strong>Бажаний результат:</strong> {answers.desiredResult}</p>
          <p><strong>Вік:</strong> {answers.age}</p>
          <p><strong>Алергії:</strong> {answers.hasAllergies}</p>
          <p><strong>Ім'я:</strong> {answers.name}</p>
          <p><strong>E-mail:</strong> {answers.email}</p>
          <p><strong>Номер телефону:</strong> {answers.phone}</p>

          {preview && <>
            {analysisToken && <p>Ваше селфі буде показано на сторінці результатів у цій вкладці.</p>}
            <p><label><input type="checkbox" checked={storageConsent}
              onChange={(event) => setStorageConsent(event.target.checked)} />
              Я погоджуюся на зберігання й обробку моїх даних для отримання рекомендацій віртуального косметолога.
            </label></p>
          </>}
          <button
            type="button"
            onClick={openResult}
            disabled={resultStatus === 'loading' || (preview && !storageConsent)}
            style={{
              width: '100%',
              maxWidth: '360px',
              minHeight: '48px',
              marginTop: '12px',
              padding: '12px 20px',
              border: 0,
              borderRadius: '10px',
              backgroundColor: '#63213f',
              color: '#fff',
              fontSize: '16px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {resultStatus === 'loading' ? 'Готуємо результат…' : 'Підтвердити й побачити результат'}
          </button>
          {pendingResult && (
            <div role="status">
              <p>{resultStatus === 'needs_review'
                ? 'Ваш результат збережено. Контакти для консультації потребують перевірки.'
                : 'Ваш результат збережено. Передачу контактів для консультації поки не підтверджено.'}</p>
              <button type="button" onClick={() => window.location.assign(pendingResult)}>Переглянути результат</button>
              {resultStatus === 'pending' && <button type="button" onClick={openResult}>Повторити передачу</button>}
            </div>
          )}
          {resultStatus === 'error' && <p role="alert">Не вдалося відкрити результат. Спробуйте ще раз.</p>}
        </div>
      )}
      <style jsx global>{`
        @font-face {
          font-family: Assistant;
          src: local('Assistant'), url('https://fonts.gstatic.com/s/assistant/v24/2sDcZGJYnIjSi6H75xkzaGW5.woff2') format('woff2');
          font-weight: 400 700;
          font-display: swap;
          unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+2000-206F;
        }

        body:has(.forever-quiz) { margin: 0; }

        .forever-quiz {
          --quiz-ink: #2f2c3e;
          --quiz-accent: #63213f;
          --quiz-rose: #f9edf2;
          --quiz-border: #ad8a9b;
          box-sizing: border-box;
          min-height: 100vh;
          padding: clamp(16px, 4vw, 36px) !important;
          background: var(--quiz-rose);
          color: var(--quiz-ink);
          font: 400 17px/1.55 Assistant, Arial, sans-serif !important;
        }

        .forever-quiz > div {
          box-sizing: border-box;
          max-width: 660px;
          margin: 0 auto;
          padding: clamp(20px, 5vw, 44px);
          background: #fff;
          border: 1px solid #ead6df;
          border-radius: 18px;
        }

        .forever-quiz h1, .forever-quiz h2, .forever-quiz h3 {
          color: var(--quiz-ink);
          line-height: 1.2;
          margin: 0 0 16px;
        }
        .forever-quiz h1 { font-size: clamp(26px, 5vw, 40px); }
        .forever-quiz h2 { font-size: clamp(21px, 4vw, 30px); }
        .forever-quiz h3 { font-size: clamp(20px, 4vw, 26px); }
        .forever-quiz p { overflow-wrap: anywhere; }

        .forever-quiz button {
          box-sizing: border-box;
          min-height: 46px;
          max-width: 100%;
          padding: 10px 18px;
          border: 1px solid var(--quiz-accent) !important;
          border-radius: 10px !important;
          background: var(--quiz-accent) !important;
          color: #fff !important;
          font: 700 16px/1.3 Assistant, Arial, sans-serif !important;
          cursor: pointer;
        }
        .forever-quiz div > div > button:not([type]) {
          background: #fff !important;
          color: var(--quiz-accent) !important;
        }
        .forever-quiz button:enabled:hover { box-shadow: inset 0 0 0 2px currentColor; }
        .forever-quiz button:disabled { opacity: .55; cursor: default !important; }

        .forever-quiz input:not([type='checkbox']) {
          min-height: 46px;
          border-color: var(--quiz-border) !important;
          border-radius: 10px !important;
          color: var(--quiz-ink);
          font: inherit;
        }
        .forever-quiz input[aria-invalid='true'] { border-color: #a1213a !important; }
        .forever-quiz input[type='checkbox'] {
          width: 18px;
          height: 18px;
          margin: 0 8px 0 0;
          accent-color: var(--quiz-accent);
          vertical-align: middle;
        }
        .forever-quiz [role='group'] > label {
          box-sizing: border-box;
          padding: 8px 12px;
          border: 1px solid var(--quiz-border);
          border-radius: 10px;
          cursor: pointer;
        }
        .forever-quiz [role='group'] > label:has(input:checked) {
          border-color: var(--quiz-accent);
          background: var(--quiz-rose);
        }
        .forever-quiz :is(button, input):focus-visible {
          outline: 2px solid var(--quiz-accent);
          outline-offset: 3px;
        }
        .forever-quiz :is(video, img) { max-width: 100%; border-radius: 12px; }
      `}</style>
    </div>
  );
}
