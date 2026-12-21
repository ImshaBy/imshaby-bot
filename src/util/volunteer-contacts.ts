import { IParishVolunteer } from './volunteer-directory';

const SEPARATOR = ' — ';

export function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function formatVolunteerLine(v: IParishVolunteer, unnamedLabel: string): string {
    const name = escapeHtml(v.name || unnamedLabel);
    const parts = [v.telegram ? `<a href="tg://user?id=${escapeHtml(v.telegram.id)}">${name}</a>` : name];
    if (v.phone) {
        parts.push(escapeHtml(v.phone));
    }
    if (v.telegram?.username) {
        parts.push(`@${escapeHtml(v.telegram.username)}`);
    }
    return parts.join(SEPARATOR);
}

export function formatVolunteerList(title: string, volunteers: IParishVolunteer[], unnamedLabel: string): string {
    return [`<b>${escapeHtml(title)}</b>`, ...volunteers.map(v => formatVolunteerLine(v, unnamedLabel))].join('\n');
}

export async function refreshUsernames(
    volunteers: IParishVolunteer[],
    getChat: (id: string) => Promise<{ username?: string }>,
): Promise<IParishVolunteer[]> {
    return Promise.all(volunteers.map(async (v): Promise<IParishVolunteer> => {
        if (!v.telegram) {
            return { ...v };
        }
        const { id, username } = v.telegram;
        const [result] = await Promise.allSettled([getChat(id)]);
        return {
            ...v,
            telegram: {
                id,
                username: result.status === 'fulfilled' ? result.value.username || null : username,
            },
        };
    }));
}
