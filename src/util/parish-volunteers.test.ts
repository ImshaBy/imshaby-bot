import { format } from 'node:util';
import { AxiosError, AxiosHeaders } from 'axios';
import logger from './logger';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createParishVolunteers, pickBotAccounts } from './parish-volunteers';
import { IBotAccount, IFusionUser } from './volunteer-directory';

const APP = 'app';

function volunteer(email: string, parishes: unknown, name = 'Name'): IFusionUser {
    return {
        email,
        firstName: name,
        mobilePhone: '+375291112233',
        data: { parishes },
        registrations: [{ applicationId: APP, roles: ['Volunteer'] }],
    };
}

const USERS = [volunteer('a@ex.by', ['lida']), volunteer('b@ex.by', ['lida'], 'Bob'), volunteer('c@ex.by', ['other'])];

function setup(overrides: Partial<Parameters<typeof createParishVolunteers>[0]> = {}) {
    const calls = { fetch: 0, bot: [] as string[][] };
    const directory = createParishVolunteers({
        applicationId: APP,
        fetchUsers: async () => { calls.fetch++; return USERS; },
        findBotAccounts: async (emails) => { calls.bot.push(emails); return new Map(); },
        ...overrides,
    });
    return { calls, directory };
}

test('returns volunteers of the parish', async () => {
    const { directory } = setup();
    const result = await directory.list('lida', 'a@ex.by');
    assert.equal(result?.length, 1);
    assert.equal(result?.[0].name, 'Bob');
});

test('asks the bot database only for volunteers of this parish', async () => {
    const { calls, directory } = setup();
    await directory.list('lida', 'A@ex.by');
    assert.deepEqual(calls.bot, [['b@ex.by']]);
});

test('asks FusionAuth on every call', async () => {
    const { calls, directory } = setup();
    await directory.list('lida', 'a@ex.by');
    await directory.list('lida', 'a@ex.by');
    assert.equal(calls.fetch, 2);
});

test('returnsNullWhenSearchFails', async () => {
    const { directory } = setup({ fetchUsers: async () => { throw new Error('401'); } });
    assert.equal(await directory.list('lida', 'a@ex.by'), null);
});

test('retriesAfterFailure', async () => {
    let n = 0;
    const { directory } = setup({
        fetchUsers: async () => { if (n++ === 0) { throw new Error('down'); } return USERS; },
    });
    assert.equal(await directory.list('lida', 'a@ex.by'), null);
    assert.equal((await directory.list('lida', 'a@ex.by'))?.length, 1);
});

test('returns null when the bot database fails', async () => {
    const { directory } = setup({ findBotAccounts: async () => { throw new Error('mongo'); } });
    assert.equal(await directory.list('lida', 'a@ex.by'), null);
});

test('empty list when the requester is alone', async () => {
    const { calls, directory } = setup();
    assert.deepEqual(await directory.list('other', 'c@ex.by'), []);
    assert.deepEqual(calls.bot, []);
});

test('joinsTelegramByNormalizedEmail', async () => {
    const account: IBotAccount = { telegramId: '7', username: 'bob', name: null };
    const { directory } = setup({ findBotAccounts: async () => new Map([['b@ex.by', account]]) });
    const result = await directory.list('lida', ' A@EX.BY ');
    assert.deepEqual(result?.[0].telegram, { id: '7', username: 'bob' });
});

function bot(id: string, email: string, lastActivity: number, emailVerified = true) {
    return { _id: id, email, username: `u${id}`, name: `n${id}`, lastActivity, emailVerified };
}

test('prefersMostRecentlyActiveBotUser', () => {
    const map = pickBotAccounts([bot('1', 'b@ex.by', 1), bot('2', 'b@ex.by', 2)], ['b@ex.by']);
    assert.equal(map.get('b@ex.by')?.telegramId, '2');
    const reversed = pickBotAccounts([bot('2', 'b@ex.by', 2), bot('1', 'b@ex.by', 1)], ['b@ex.by']);
    assert.equal(reversed.get('b@ex.by')?.telegramId, '2');
});

test('ignores unverified bot users', () => {
    const map = pickBotAccounts([bot('1', 'b@ex.by', 1, false)], ['b@ex.by']);
    assert.equal(map.size, 0);
});

test('normalizes bot emails', () => {
    const map = pickBotAccounts([bot('1', ' B@Ex.BY ', 1)], ['b@ex.by']);
    assert.equal(map.get('b@ex.by')?.telegramId, '1');
});

test('ignores bot users with other emails', () => {
    assert.equal(pickBotAccounts([bot('1', 'x@ex.by', 1)], ['b@ex.by']).size, 0);
});

test('returnsEmptyWhenRequesterNotInParish', async () => {
    const { calls, directory } = setup();
    // c@ex.by is a volunteer, but not of 'lida'
    assert.deepEqual(await directory.list('lida', 'c@ex.by'), []);
    // unknown requester
    assert.deepEqual(await directory.list('lida', 'ghost@ex.by'), []);
    // a requester who is no longer a volunteer
    const demoted = { ...volunteer('d@ex.by', ['lida']), registrations: [] as IFusionUser['registrations'] };
    const { directory: d2 } = setup({ fetchUsers: async () => [...USERS, demoted] });
    assert.deepEqual(await d2.list('lida', 'd@ex.by'), []);
    assert.deepEqual(calls.bot, []);
});

function admin(email: string, parishes: unknown): IFusionUser {
    return { ...volunteer(email, parishes, 'Admin'), registrations: [{ applicationId: APP, roles: ['Admin'] }] };
}

test('admin of the parish is its volunteer: sees and is seen by the others', async () => {
    const { calls, directory } = setup({ fetchUsers: async () => [...USERS, admin('adm@ex.by', ['lida']), admin('x@ex.by', ['other'])] });
    assert.deepEqual((await directory.list('lida', 'adm@ex.by'))?.map(item => item.name), ['Bob', 'Name']);
    assert.deepEqual((await directory.list('lida', 'a@ex.by'))?.map(item => item.name), ['Admin', 'Bob']);
    assert.deepEqual(calls.bot, [['a@ex.by', 'b@ex.by'], ['b@ex.by', 'adm@ex.by']]);
});

test('admin without the parish sees nothing', async () => {
    const { calls, directory } = setup({ fetchUsers: async () => [...USERS, admin('adm@ex.by', ['other'])] });
    assert.deepEqual(await directory.list('lida', 'adm@ex.by'), []);
    assert.deepEqual(calls.bot, []);
});

test('does not log the FusionAuth key on search failure', async () => {
    const error = new AxiosError('search failed', 'ETIMEDOUT', {
        headers: new AxiosHeaders({ Authorization: 'test-secret' }),
    });
    const { directory } = setup({ fetchUsers: async () => { throw error; } });
    const original = logger.error;
    const messages: string[] = [];
    try {
        logger.error = (_, msg, ...args) => { messages.push(format(msg, ...args)); return original(undefined, 'test'); };
        assert.equal(await directory.list('lida', 'a@ex.by'), null);
        assert.match(messages.join(' '), /ETIMEDOUT/);
        assert.doesNotMatch(messages.join(' '), /test-secret/);
    } finally {
        logger.error = original;
    }
});
