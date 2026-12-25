/**
 * 가짜 인터넷. 브라우저의 모든 연결이 이 프록시를 거치고, 프록시는 모든 주소(LIVE일 때는 우리 쪽 서버 주소만)를
 * 아래 로컬 HTTPS 서버로 잇는다. --host-resolver-rules는 듣지 않는 때가 있어(2026-12-25 실제 트위치로 나감) 쓰지 않는다. 확장 서비스 워커의 요청까지 잡히므로 통계 핑, Jev 중계 서버, OTA가
 * 실제 서버로 나가지 않는다. 받은 요청은 requests에 남아 시험에서 확인한다.
 */
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync } from 'fs';
import { createServer, type Server } from 'https';
import { createServer as createProxy, type Server as HttpServer } from 'http';
import { connect, type AddressInfo } from 'net';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { chzzkPage } from './hosts/chzzk';
import { twitchPage } from './hosts/twitch';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
/** LIVE여도 실제로 나가면 안 되는 주소 */
const OURS = ['badgecollector.dev', 'api.typesafe.ai'];
const CERT_DIR = join(ROOT, '.output/e2e-cert');

/** 한 번 만들어 계속 쓰는 자체 서명 인증서. 브라우저는 --ignore-certificate-errors로 받는다 */
export function ensureCert() {
    if (existsSync(join(CERT_DIR, 'cert.pem'))) return;
    mkdirSync(CERT_DIR, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-subj', '/CN=tbc-e2e',
        '-keyout', join(CERT_DIR, 'key.pem'), '-out', join(CERT_DIR, 'cert.pem')], { stdio: 'ignore' });
}

export interface Hit { host: string; path: string; method: string; body: string }
export interface Reply { status?: number; json?: unknown; body?: string | Buffer; type?: string }
type Handler = (hit: Hit) => Reply | undefined;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4GBgYEBAAoCAf8N2eyrAAAAAElFTkSuQmCC', 'base64');

export const FAKE_CHANNELS: Record<string, string> = {
    ['c'.repeat(32)]: '시험방송',
    ['d'.repeat(32)]: '다른방송',
    ['a'.repeat(32)]: '사과',
};

const channelJson = (id: string) => ({ channelId: id, channelName: FAKE_CHANNELS[id] ?? '이름없음', channelImageUrl: 'https://nng-phinf.pstatic.net/channel.png', verifiedMark: false });

function defaults(hit: Hit): Reply {
    const { host, path } = hit;
    if (host === 'chzzk.naver.com') return { body: chzzkPage(path), type: 'text/html; charset=utf-8' };
    if (host === 'www.twitch.tv') return { body: twitchPage(path), type: 'text/html; charset=utf-8' };
    if (host === 'cdn.jsdelivr.net') {
        // OTA와 배지 목록: 지금 리포의 파일 그대로
        const file = /@[^/]+\/((?:src|data)\/[\w./-]+\.json)$/.exec(path.split('?')[0])?.[1];
        if (file && !file.includes('..')) return { body: readFileSync(join(ROOT, file)), type: 'application/json' };
    }
    if (host === 'api.chzzk.naver.com') {
        const id = /\/service\/v1\/channels\/(\w+)/.exec(path)?.[1];
        if (id) return { json: { code: 200, content: channelJson(id) } };
        if (path.startsWith('/service/v1/search/channels')) {
            const q = new URL('https://x' + path).searchParams.get('keyword') ?? '';
            const data = Object.keys(FAKE_CHANNELS).filter(k => FAKE_CHANNELS[k].includes(q)).map(k => ({ channel: channelJson(k) }));
            return { json: { code: 200, content: { size: data.length, data } } };
        }
    }
    if (host === 'badgecollector.dev' && path === '/api/ping') return { status: 204, body: '' };
    if (/\.(png|jpg|gif|webp|svg)\b|\/badges\/v1\//.test(path)) return { body: PNG, type: 'image/png' };
    return { status: 404, body: '' };
}

export class FakeInternet {
    requests: Hit[] = [];
    private handlers: Handler[] = [];
    private server!: Server;
    private proxy!: HttpServer;
    /** 브라우저에 줄 프록시 주소 */
    proxyUrl = '';

    constructor(private live = false) {}

    async start() {
        ensureCert();
        this.server = createServer({ key: readFileSync(join(CERT_DIR, 'key.pem')), cert: readFileSync(join(CERT_DIR, 'cert.pem')) }, (req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', c => chunks.push(c));
            req.on('end', () => {
                const hit: Hit = { host: (req.headers.host ?? '').split(':')[0], path: req.url ?? '/', method: req.method ?? 'GET', body: Buffer.concat(chunks).toString() };
                this.requests.push(hit);
                const cors = { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type, authorization, if-none-match' };
                if (hit.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
                let r: Reply | undefined;
                for (const h of this.handlers) if ((r = h(hit))) break;
                r ??= defaults(hit);
                res.writeHead(r.status ?? 200, { ...cors, 'content-type': r.json !== undefined ? 'application/json' : r.type ?? 'text/plain', 'cache-control': 'no-store' });
                res.end(r.json !== undefined ? JSON.stringify(r.json) : r.body);
            });
        });
        await new Promise<void>(ok => this.server.listen(0, '127.0.0.1', ok));
        const port = (this.server.address() as AddressInfo).port;
        // https와 wss는 CONNECT로 온다. 그 밖(http://)은 쓰지 않으므로 막는다
        this.proxy = createProxy((_req, res) => { res.writeHead(502).end(); });
        this.proxy.on('connect', (req, client, head) => {
            const [host, p] = (req.url ?? '').split(':');
            const real = this.live && !OURS.some(o => host === o || host.endsWith('.' + o));
            const up = real ? connect(Number(p) || 443, host) : connect(port, '127.0.0.1');
            up.on('connect', () => { client.write('HTTP/1.1 200 OK\r\n\r\n'); if (head.length) up.write(head); up.pipe(client); client.pipe(up); });
            up.on('error', () => client.destroy());
            client.on('error', () => up.destroy());
            client.on('close', () => up.destroy());
        });
        await new Promise<void>(ok => this.proxy.listen(0, '127.0.0.1', ok));
        this.proxyUrl = `http://127.0.0.1:${(this.proxy.address() as AddressInfo).port}`;
    }
    async stop() {
        this.proxy.close();
        this.server.closeAllConnections();
        await new Promise(ok => this.server.close(ok));
    }
    reset() { this.requests = []; this.handlers = []; }
    /** 이 시험 동안만 답을 바꾼다. undefined를 돌려주면 기본 답 */
    on(h: Handler) { this.handlers.unshift(h); }
    to(host: string, path = '') { return this.requests.filter(r => r.host === host && r.path.startsWith(path)); }
}
