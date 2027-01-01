#!/usr/bin/env node
/**
 * Chrome Web Store API v2 — 배포 작업(GitHub Actions)에서 쓴다. 의존성 없음(Node 20+ fetch).
 *
 *   node scripts/cws.mjs token            OAuth refresh token → access token (stdout)
 *   node scripts/cws.mjs status           게시본·제출본 상태 (JSON)
 *   node scripts/cws.mjs publish-staged   승인돼 대기(STAGED) 중이면 게시. 아니면 아무것도 안 함.
 *   node scripts/cws.mjs published        게시본 버전 (GITHUB_OUTPUT에 version)
 *
 * 릴리스 때는 심사 제출만 STAGED_PUBLISH로 하고(publish.yml, publish-browser-extension),
 * 새벽 예약 작업(scheduled-publish.yml)이 publish-staged로 게시한다 — 방송을 많이 보는 시간대에 업데이트가
 * 퍼지지 않게. 대기 중인 항목을 다시 publish하면 심사 없이 바로 게시된다(API 문서).
 *
 * 게시하면 바로 전체 사용자에게 나간다. 문제가 보이면 대시보드의 "Roll back to previous version"으로 되돌린다.
 *
 * env: CHROME_CLIENT_ID, CHROME_CLIENT_SECRET, CHROME_REFRESH_TOKEN, CHROME_PUBLISHER_ID, CHROME_EXTENSION_ID
 *      GITHUB_OUTPUT(있으면 결과를 적는다)
 */
import { appendFileSync } from 'node:fs';

const API = 'https://chromewebstore.googleapis.com/v2';
const env = name => {
    const v = process.env[name];
    if (!v) throw new Error(`${name} is not set`);
    return v;
};

async function accessToken() {
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: env('CHROME_CLIENT_ID'),
            client_secret: env('CHROME_CLIENT_SECRET'),
            refresh_token: env('CHROME_REFRESH_TOKEN'),
        }),
    });
    if (!res.ok) throw new Error(`token: HTTP ${res.status} ${await res.text()}`);
    return (await res.json()).access_token;
}

async function call(token, method, path, body) {
    const res = await fetch(`${API}/publishers/${env('CHROME_PUBLISHER_ID')}/items/${env('CHROME_EXTENSION_ID')}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`${method} ${path}: HTTP ${res.status} ${text}`), { status: res.status });
    return text ? JSON.parse(text) : {};
}

const output = (key, value) => {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
};

const cmd = process.argv[2];
if (cmd === 'token') {
    process.stdout.write(await accessToken());
} else if (cmd === 'status') {
    console.log(JSON.stringify(await call(await accessToken(), 'GET', ':fetchStatus'), null, 2));
} else if (cmd === 'publish-staged') {
    const token = await accessToken();
    const status = await call(token, 'GET', ':fetchStatus');
    const submitted = status.submittedItemRevisionStatus;
    const version = submitted?.distributionChannels?.[0]?.crxVersion ?? '?';
    console.log(`published: ${status.publishedItemRevisionStatus?.state ?? '-'} ${status.publishedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion ?? ''}`);
    console.log(`submitted: ${submitted?.state ?? '-'} ${version}`);
    if (submitted?.state === 'STAGED') {
        // 비율을 생략하면 대시보드에 저장된 값을 따른다(API 문서). 예전 값이 남아 있을 수 있어 100을 적는다.
        // 이 값을 받지 않는 항목일 수 있다(단계적 배포 자격). 요청이 거절되면(4xx) 비율 없이 다시 게시한다.
        // 서버나 네트워크 오류는 실패로 둔다. 대기 상태가 남아 다음 새벽에 다시 한다.
        try {
            await call(token, 'POST', ':publish', { deployInfos: [{ deployPercentage: 100 }] });
        } catch (e) {
            if (!(e.status >= 400 && e.status < 500)) throw e;
            console.log(`deployPercentage rejected, publishing without it: ${e.message}`);
            await call(token, 'POST', ':publish', {});
        }
        console.log(`published staged ${version}`);
        output('published', 'true');
        output('version', version);
    } else {
        output('published', 'false');
    }
} else if (cmd === 'published') {
    const status = await call(await accessToken(), 'GET', ':fetchStatus');
    const version = status.publishedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion ?? '';
    console.log(`published ${version || '-'}`);
    output('version', version);
} else {
    console.error('usage: node scripts/cws.mjs token|status|publish-staged|published');
    process.exit(2);
}
