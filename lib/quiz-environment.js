export const publicQuiz = process.env.FOREVER_PUBLIC_QUIZ === '1'
  && process.env.VERCEL_ENV === 'production';
export const resultsEnabled = process.env.VERCEL_ENV === 'preview' || publicQuiz;
