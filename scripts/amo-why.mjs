/**
 * AMO 제출이 거절될 때 이유 보기. wxt submit은 403 본문을 버려서, 같은 키로 직접 물어 응답을 그대로 찍는다.
 * 파일은 올리지 않는다(빈 업로드는 형식 오류로 끝난다). 응답 본문에 키 값은 없다.
 *
 *   FIREFOX_JWT_ISSUER=... FIREFOX_JWT_SECRET=... FIREFOX_EXTENSION_ID=... node scripts/amo-why.mjs
 */
import { createHmac, randomUUID } from 'node:crypto';

const { FIREFOX_JWT_ISSUER: iss, FIREFOX_JWT_SECRET: secret, FIREFOX_EXTENSION_ID: id } = process.env;
if (!iss || !secret) throw new Error('FIREFOX_JWT_ISSUER, FIREFOX_JWT_SECRET가 없다');

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function jwt() {
    const now = Math.floor(Date.now() / 1000);
    const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss, jti: randomUUID(), iat: now, exp: now + 60 })}`;
    return `${head}.${createHmac('sha256', secret).update(head).digest('base64url')}`;
}

async function ask(method, path, body) {
    const res = await fetch(`https://addons.mozilla.org/api/v5${path}`, {
        method,
        headers: { Authorization: `JWT ${jwt()}` },
        body,
    });
    console.log(`${method} ${path} → ${res.status}`);
    console.log((await res.text()).slice(0, 1000));
}

await ask('GET', '/accounts/profile/');
if (id) await ask('GET', `/addons/addon/${encodeURIComponent(id)}/versions/?filter=all_with_unlisted&page_size=3`);
const form = new FormData();
form.append('channel', 'listed');
await ask('POST', '/addons/upload/', form);
