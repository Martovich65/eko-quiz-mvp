import { createCipheriv, randomBytes, sign } from 'node:crypto';

const context = 'forever:eko-krasa-test:193256063268:v1';
const lifetime = 30 * 24 * 60 * 60 * 1000;

export function createShopifyHandoff({ observations, recommendations, trialFocus, overview }, now = Date.now()) {
  const signingKey = Buffer.from(process.env.SKIN_HANDOFF_SIGNING_KEY, 'base64');
  const report = Buffer.from(JSON.stringify({ context, expires: now + lifetime, observations, recommendations, trialFocus, overview }));
  const signature = sign('sha256', report, { key: signingKey, dsaEncoding: 'ieee-p1363' });
  const accessKey = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', accessKey, iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([signature, report])), cipher.final()]);
  const packet = Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString('base64url');
  return new URLSearchParams({ packet, access: accessKey.toString('base64url') }).toString();
}
