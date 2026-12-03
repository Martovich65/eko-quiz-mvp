import { publicQuiz } from './lib/quiz-environment';
import { NextResponse } from 'next/server';

const resultsHost = 'eko-forever-skin-results-read-preview.vercel.app';

export function middleware(request) {
  if (publicQuiz && request.nextUrl.pathname.startsWith('/api/') &&
      !['/api/analyze', '/api/quiz/result'].includes(request.nextUrl.pathname)) {
    return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  if (request.headers.get('host') !== resultsHost) return NextResponse.next();
  const isLookup = request.nextUrl.pathname === '/api/quiz/result'
    && request.method === 'POST'
    && request.headers.get('origin') === 'https://eko-krasa-test.myshopify.com';
  if (process.env.VERCEL_ENV === 'preview' && isLookup) return NextResponse.next();
  return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

export const config = { matcher: '/:path*' };
