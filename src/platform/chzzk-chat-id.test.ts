import { describe, expect, it } from 'vitest';
import { socketIdFromHostKey, uidOfChatId } from './chzzk-chat-id';

describe('socketIdFromHostKey', () => {
    it('uid_time_랜덤 → uid_time', () => {
        expect(socketIdFromHostKey('abc_1700000000000_x9')).toBe('abc_1700000000000');
    });
    it('다시보기 key(uid_time)는 그대로', () => {
        expect(socketIdFromHostKey('abc_1700000000000')).toBe('abc_1700000000000');
    });
    it('클라이언트 메시지(CUSTOM_)와 형식 밖 key는 null', () => {
        expect(socketIdFromHostKey('CUSTOM_10001_1700000000000_x')).toBeNull();
        expect(socketIdFromHostKey('nokey')).toBeNull();
    });
});

it('ID에서 작성자를 읽는다', () => expect(uidOfChatId('abc_1700000000000')).toBe('abc'));
