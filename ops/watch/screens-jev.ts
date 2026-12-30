/**
 * 방송 화면에 치지직이나 트위치의 채팅창이 있는지 Jev에 묻는다. 확장을 쓰는지는 사람이 현황판에서 본다.
 * 구분선(수집 창)으로 물으면 팝오버를 놓쳐서 채팅창으로 묻는다. "채팅창이 있는가"만 물으면 게임 위에 얹은
 * 채팅 자막까지 잡혀 1,022장 중 812장이 걸렸다(2026-12-30). 기준은 screens-judge.ts의 CHAT_AT.
 * 공개 방송 화면만 보낸다. 채널 이름과 제목은 보내지 않는다. 그림 입력은 Jev의 실험 기능이라 바뀔 수 있다.
 */
import { execFileSync } from 'child_process';
import { image, noul, TypeSafeClient } from '@typesafe-ai/sdk';

const MODEL = 'jev-1.16.0';
const QUESTIONS = {
    web: noul('`screen` is one frame of a live stream on Chzzk or Twitch. Is the chat window of the streaming website itself visible on the screen, docked or floating?', {
        true: 'The website chat window as viewers see it in a browser: messages listed on a solid panel background, docked beside a video or floating in its own window',
        false: 'No chat, chat text overlaid on the game or video by broadcasting software, or a chat box that belongs to a game',
    }),
};

export const screensClient = () => new TypeSafeClient({ defaultModel: MODEL, defaultHeaders: { 'TypeSafe-Danger-Zone-Images': 'true' } });

/** 0에서 1. file은 저장한 WebP. Jev는 JPEG, PNG만, 한 변 1568px까지 받는다 */
export async function chatWindow(client: TypeSafeClient, file: string): Promise<number> {
    const jpg = execFileSync('ffmpeg', ['-v', 'error', '-threads', '1', '-i', file, '-vf', 'scale=1568:1568:force_original_aspect_ratio=decrease', '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe', 'pipe:1'], { timeout: 20_000, maxBuffer: 16 * 1024 * 1024 });
    const { answers } = await client.systemOne({ state: { screen: image(jpg) }, questions: QUESTIONS });
    return Math.round(answers.web.noul * 100) / 100;
}
