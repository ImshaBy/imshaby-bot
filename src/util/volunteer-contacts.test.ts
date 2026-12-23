import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IParishVolunteer } from './volunteer-directory';
import { formatVolunteerLine, formatVolunteerList, refreshUsernames } from './volunteer-contacts';

test('formats name link, phone and username', () =>
    assert.equal(formatVolunteerLine({ name: 'Ганна', phone: '+375 29 123-45-67', telegram: { id: '111', username: 'anna' } }, 'Валанцёр'),
        '<a href="tg://user?id=111">Ганна</a> — +375 29 123-45-67 — @anna'));

test('omits missing phone and username', () =>
    assert.equal(formatVolunteerLine({ name: 'Пётр', phone: null, telegram: { id: '222', username: null } }, 'Валанцёр'),
        '<a href="tg://user?id=222">Пётр</a>'));

test('plain name without telegram', () =>
    assert.equal(formatVolunteerLine({ name: 'Алеся', phone: '+375 33 000-00-00', telegram: null }, 'Валанцёр'),
        'Алеся — +375 33 000-00-00'));

test('uses label when name is missing', () =>
    assert.equal(formatVolunteerLine({ name: null, phone: '1', telegram: null }, 'Валанцёр'), 'Валанцёр — 1'));

test('escapesHtmlInNameAndUsername', () =>
    assert.equal(formatVolunteerLine({ name: 'A <b> & "c"', phone: null, telegram: { id: '1', username: 'x<y' } }, 'V'),
        '<a href="tg://user?id=1">A &lt;b&gt; &amp; &quot;c&quot;</a> — @x&lt;y'));

test('list has a bold title and one line per volunteer', () =>
    assert.equal(formatVolunteerList('T', [{ name: 'A', phone: null, telegram: null }, { name: 'B', phone: null, telegram: null }], 'V'),
        '<b>T</b>\nA\nB'));

test('list escapes the title', () =>
    assert.equal(formatVolunteerList('A & <B>', [], 'V'), '<b>A &amp; &lt;B&gt;</b>'));

const withTelegram = (username: string | null): IParishVolunteer =>
    ({ name: 'A', phone: null, telegram: { id: '1', username } });

test('replaces username with the current one from getChat', async () => {
    const input = [withTelegram('old')];
    const result = await refreshUsernames(input, async () => ({ username: 'new' }));
    assert.equal(result[0].telegram?.username, 'new');
    assert.equal(input[0].telegram?.username, 'old');
});

test('keeps stored username when getChat fails', async () => {
    const result = await refreshUsernames([withTelegram('old')], async () => { throw new Error('boom'); });
    assert.equal(result[0].telegram?.username, 'old');
});

test('clears username when getChat returns none', async () => {
    const result = await refreshUsernames([withTelegram('old')], async () => ({}));
    assert.equal(result[0].telegram?.username, null);
});

test('does not call getChat for volunteers without telegram', async () => {
    let calls = 0;
    const result = await refreshUsernames([{ name: 'A', phone: null, telegram: null }], async () => { calls++; return {}; });
    assert.equal(calls, 0);
    assert.equal(result[0].telegram, null);
});
