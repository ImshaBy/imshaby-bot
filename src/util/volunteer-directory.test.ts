import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    buildParishVolunteers,
    displayName,
    extractParishKeys,
    IBotAccount,
    IFusionUser,
    isVolunteer,
} from './volunteer-directory';

const APP = 'app';

function volunteer(email: string, parishes: unknown, extra: Partial<IFusionUser> = {}): IFusionUser {
    return {
        email,
        data: { parishes },
        registrations: [{ applicationId: APP, roles: ['Volunteer'] }],
        ...extra,
    };
}

function bots(...entries: Array<[string, IBotAccount]>): Map<string, IBotAccount> {
    return new Map(entries);
}

test('reads parish keys from an object', () => {
    assert.deepEqual(extractParishKeys({ 1: 'lida', 2: 'grodna' }), ['lida', 'grodna']);
});

test('reads parish keys from an array of strings', () => {
    assert.deepEqual(extractParishKeys(['lida']), ['lida']);
});

test('readsParishKeysFromArrayOfObjects', () => {
    assert.deepEqual(extractParishKeys([{ 0: 'lida' }, { 1: 'grodna' }]), ['lida', 'grodna']);
});

test('skips empty and non-string parish values', () => {
    assert.deepEqual(extractParishKeys({ 1: 'lida', 2: null, 3: '', 4: 5 }), ['lida']);
});

test('no parishes gives empty list', () => {
    assert.deepEqual(extractParishKeys(undefined), []);
    assert.deepEqual(extractParishKeys('x'), []);
});

test('volunteer or admin role in the volunteer application makes a parish volunteer', () => {
    assert.equal(isVolunteer({ registrations: [{ applicationId: 'app', roles: ['Volunteer'] }] }, 'app'), true);
    assert.equal(isVolunteer({ registrations: [{ applicationId: 'app', roles: ['Admin'] }] }, 'app'), true);
    assert.equal(isVolunteer({ registrations: [{ applicationId: 'other', roles: ['Volunteer'] }] }, 'app'), false);
    assert.equal(isVolunteer({}, 'app'), false);
});

test('name from first and last name', () => {
    assert.equal(displayName({ firstName: ' Ганна ', lastName: 'Іваноўская' }, undefined), 'Ганна Іваноўская');
});

test('name falls back to fullName, then bot name, then null', () => {
    assert.equal(displayName({ firstName: ' ', fullName: 'Пётр Сымонаў' }, undefined), 'Пётр Сымонаў');
    assert.equal(displayName({}, { telegramId: '1', username: null, name: 'Petr S' }), 'Petr S');
    assert.equal(displayName({}, undefined), null);
});

test('lists other volunteers of the parish with phone and telegram', () => {
    const users: IFusionUser[] = [
        volunteer('a@ex.by', ['lida'], { firstName: 'A' }),
        volunteer('b@ex.by', { 1: 'lida', 2: 'grodna' }, { firstName: 'B', lastName: 'Бэ', mobilePhone: ' +375 29 1 ' }),
        volunteer('c@ex.by', ['grodna'], { firstName: 'C' }),
        { ...volunteer('d@ex.by', ['lida'], { firstName: 'D' }), registrations: [{ applicationId: APP, roles: ['Admin'] }] },
        { ...volunteer('e@ex.by', ['lida'], { firstName: 'E' }), registrations: [{ applicationId: APP, roles: ['Editor'] }] },
    ];
    const accounts = bots(['b@ex.by', { telegramId: '222', username: 'b_nick', name: 'B' }]);
    assert.deepEqual(buildParishVolunteers(users, APP, 'lida', 'a@ex.by', accounts), [
        { name: 'B Бэ', phone: '+375 29 1', telegram: { id: '222', username: 'b_nick' } },
        { name: 'D', phone: null, telegram: null },
    ]);
});

test('excludesRequesterIgnoringEmailCase', () => {
    const users = [
        volunteer('a@ex.by', ['lida'], { firstName: 'A' }),
        volunteer('b@ex.by', ['lida'], { firstName: 'B' }),
    ];
    const result = buildParishVolunteers(users, APP, 'lida', ' A@Ex.BY ', new Map());
    assert.deepEqual(result.map(v => v.name), ['B']);
});

test('joinsTelegramByNormalizedEmail', () => {
    const users = [volunteer(' B@Ex.by ', ['lida'], { firstName: 'B' })];
    const accounts = bots(['b@ex.by', { telegramId: '222', username: null, name: null }]);
    const [result] = buildParishVolunteers(users, APP, 'lida', 'a@ex.by', accounts);
    assert.deepEqual(result.telegram, { id: '222', username: null });
});

test('telegram is null without a bot account, phone is kept', () => {
    const users = [volunteer('b@ex.by', ['lida'], { firstName: 'B', mobilePhone: '+375 29 1' })];
    const [result] = buildParishVolunteers(users, APP, 'lida', 'a@ex.by', new Map());
    assert.equal(result.telegram, null);
    assert.equal(result.phone, '+375 29 1');
});

test('phone is null when empty', () => {
    const users = [volunteer('b@ex.by', ['lida'], { firstName: 'B', mobilePhone: '  ' })];
    const [result] = buildParishVolunteers(users, APP, 'lida', 'a@ex.by', new Map());
    assert.equal(result.phone, null);
});

test('sorts by name, unnamed last', () => {
    const users = [
        volunteer('1@ex.by', ['lida'], { firstName: 'Яўген' }),
        volunteer('2@ex.by', ['lida']),
        volunteer('3@ex.by', ['lida'], { firstName: 'Алеся' }),
    ];
    const result = buildParishVolunteers(users, APP, 'lida', 'a@ex.by', new Map());
    assert.deepEqual(result.map(v => v.name), ['Алеся', 'Яўген', null]);
});
