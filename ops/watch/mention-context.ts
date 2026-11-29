/**
 * 약한 언급("확프", "확장 프로그램")이 채팅 수집 확장 얘기인지 앞뒤 채팅으로 Jev에 묻는다.
 * 2026-11-26부터 4일 동안 잡힌 언급 47건이 전부 약한 언급이었고, 이샤 방송(롤 티어 표시 확장),
 * 아리사 방송(댓글 확장)처럼 무관한 것이 몰림 원인 후보에 섞였다.
 *
 * 채팅 본문과 역할(스트리머, 매니저, 시청자)만 보낸다. 시청자 닉네임은 보내지 않는다.
 * 스트리머가 말로 한 내용은 채팅에 없어서 애매하게 나올 수 있다. 그런 건 확률이 중간으로 나온다.
 */
import { noul, TypeSafeClient } from '@typesafe-ai/sdk';

export const MODEL = 'jev-1.13.0';
/** 앞 채팅은 이만큼, 뒤 채팅은 AFTER만큼. 판정 기준(RELEVANT_AT)은 mention-match.ts */
export const BEFORE = 2 * 60_000;
export const AFTER = 60_000;

export interface ContextChat {
    at: number;
    /** 스트리머, 매니저, 시청자 */
    role: string;
    text: string;
}

// Jev는 영어가 주 학습 언어라 질문은 영어로, 채팅은 원문 그대로 넣는다
const QUESTIONS = {
    chatTool: noul(
        'In this Korean live stream chat, is `mention` about a browser extension that collects or filters the live chat, for example showing only the chats of the streamer, managers, or viewers with certain badges in a separate pane? Use `before` and `after` to see what the viewers were talking about.',
        {
            true: 'About a chat collecting or filtering extension',
            false: 'About some other extension or program (game stats, tiers, comments, ad blocking, translation and so on)',
        },
    ),
};

const line = (c: ContextChat) => `${c.role}: ${c.text}`;
// 시청자 수천 명 방송은 2분에 채팅이 천 건을 넘는다. 언급에 가까운 것만
const MAX_BEFORE = 200;
const MAX_AFTER = 100;

/** 0에서 1. 클수록 채팅 수집 확장 얘기 */
export async function judgeMention(client: TypeSafeClient, mention: string, category: string, before: ContextChat[], after: ContextChat[]): Promise<number> {
    const { answers } = await client.systemOne({
        state: { category, before: before.slice(-MAX_BEFORE).map(line).join('\n'), mention, after: after.slice(0, MAX_AFTER).map(line).join('\n') },
        questions: QUESTIONS,
    });
    return answers.chatTool.noul;
}

export function jevClient(): TypeSafeClient {
    return new TypeSafeClient({ defaultModel: MODEL });
}
