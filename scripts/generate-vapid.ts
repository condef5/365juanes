// Generates a VAPID P-256 keypair for Web Push (RFC 8292).
// Run with: bun scripts/generate-vapid.ts
import { generateVapidKeys } from '../worker/web-push';

const { publicKey, privateKey } = await generateVapidKeys();

console.log('# Para Cloudflare en producción (wrangler secret put):');
console.log(`printf '%s' '${publicKey}' | npx wrangler secret put VAPID_PUBLIC_KEY`);
console.log(`printf '%s' '${privateKey}' | npx wrangler secret put VAPID_PRIVATE_KEY`);
console.log(`printf '%s' 'mailto:hola@tingo.pe' | npx wrangler secret put VAPID_SUBJECT`);
console.log('');
console.log('# Para pruebas locales (NO subir la clave privada a git):');
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log(`VAPID_SUBJECT=mailto:hola@tingo.pe`);
