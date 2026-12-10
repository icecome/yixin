/** 种子账号统一密码（仅开发/测试环境使用）。 */
export const DEV_SEED_PASSWORD = 'chisu1234';
export const DEV_USERS = [
    {
        id: 'u_alice',
        handle: 'alice',
        displayName: '阿黎',
        city: '上海',
        country: 'CN',
        timezone: 'Asia/Shanghai',
        isSystem: false,
        email: 'alice@chisu.test',
        avatarKey: 'fern',
        interests: ['阅读', '写信', '雨天'],
        writingStyle: '喜欢在晚上写长信，句子慢一点。',
    },
    {
        id: 'u_bob',
        handle: 'bob',
        displayName: '小博',
        city: '成都',
        country: 'CN',
        timezone: 'Asia/Shanghai',
        isSystem: false,
        email: 'bob@chisu.test',
        avatarKey: 'whale',
        interests: ['电影', '咖啡', '徒步'],
        writingStyle: '短句居多，喜欢讲路上遇到的事。',
    },
    {
        id: 'u_carol',
        handle: 'carol',
        displayName: '卡萝',
        city: 'Tokyo',
        country: 'JP',
        timezone: 'Asia/Tokyo',
        isSystem: true,
        email: null,
        avatarKey: 'crane',
        interests: ['诗歌', '植物'],
        writingStyle: null,
    },
];
export const DEV_USER_IDS = {
    ALICE: 'u_alice',
    BOB: 'u_bob',
    CAROL: 'u_carol',
};
export const DEV_RELATIONSHIPS = [
    { id: 'rel_alice_bob', userAId: 'u_alice', userBId: 'u_bob', stage: 'ACQUAINTED', letterCount: 1 },
    { id: 'rel_bob_carol', userAId: 'u_bob', userBId: 'u_carol', stage: 'ACQUAINTED', letterCount: 0 },
];
export const DEV_SEED_LETTERS = [
    {
        id: '01JSEEDHISTORYLETTER0001',
        senderId: 'u_alice',
        recipientId: 'u_bob',
        subject: '关于十一月的风',
        contentMd: '小博，\n\n最近读到一句话：“风把落叶吹到你身边的时候，它已经走了很远。”\n上海的风这几天凉下来了，我想成都应该还是暖的。\n\n阿黎',
        status: 'DELIVERED',
        envelopeType: 'LINEN',
        sentDaysAgo: 3,
        etaHours: 30,
        deliveredDaysAgo: 1,
        letterNo: 'YX-20261207-SEED',
    },
];
