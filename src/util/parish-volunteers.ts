import { isAxiosError } from 'axios';
import User, { IUser } from '../models/User';
import logger from './logger';
import {
    buildParishVolunteers,
    extractParishKeys,
    IBotAccount,
    IFusionUser,
    IParishVolunteer,
    isVolunteer,
    normalizeEmail,
} from './volunteer-directory';

export interface IVolunteerSources {
    fetchUsers: () => Promise<IFusionUser[]>;
    findBotAccounts: (emails: string[]) => Promise<Map<string, IBotAccount>>;
    applicationId: string;
}

export function createParishVolunteers(sources: IVolunteerSources) {
    return {
        /** Returns null when the data could not be loaded. Never throws. */
        async list(parishKey: string, requesterEmail: string): Promise<IParishVolunteer[] | null> {
            try {
                const users = await sources.fetchUsers();
                const requester = normalizeEmail(requesterEmail);
                // Access is re-checked against fresh data: the session's parish keys may be stale
                const requesterIsVolunteer = users.some(user => normalizeEmail(user.email) === requester
                    && isVolunteer(user, sources.applicationId)
                    && extractParishKeys(user.data?.parishes).includes(parishKey));
                if (!requester || !requesterIsVolunteer) {
                    return [];
                }
                const emails = users
                    .filter(user => normalizeEmail(user.email) !== requester)
                    .filter(user => isVolunteer(user, sources.applicationId))
                    .filter(user => extractParishKeys(user.data?.parishes).includes(parishKey))
                    .map(user => normalizeEmail(user.email))
                    .filter(Boolean);
                const botAccounts = emails.length
                    ? await sources.findBotAccounts([...new Set(emails)])
                    : new Map<string, IBotAccount>();
                return buildParishVolunteers(
                    users,
                    sources.applicationId,
                    parishKey,
                    requesterEmail,
                    botAccounts,
                );
            } catch (e) {
                // Axios errors include the FusionAuth Authorization header.
                const reason = isAxiosError(e) ? e.response?.status ?? e.code ?? 'HTTP error' : 'source error';
                logger.error(undefined, 'Failed to load parish volunteers: %s', reason);
                return null;
            }
        },
    };
}

type BotUserRow = Pick<IUser, '_id' | 'email' | 'username' | 'name' | 'lastActivity' | 'emailVerified'>;

export function pickBotAccounts(users: BotUserRow[], emails: string[]): Map<string, IBotAccount> {
    const wanted = new Set(emails.map(normalizeEmail));
    const best = new Map<string, BotUserRow>();
    for (const user of users) {
        if (!user.emailVerified) {
            continue;
        }
        const email = normalizeEmail(user.email);
        if (!wanted.has(email)) {
            continue;
        }
        const current = best.get(email);
        if (!current || (user.lastActivity ?? 0) > (current.lastActivity ?? 0)) {
            best.set(email, user);
        }
    }
    const result = new Map<string, IBotAccount>();
    for (const [email, user] of best) {
        result.set(email, {
            telegramId: String(user._id),
            username: user.username || null,
            name: user.name || null,
        });
    }
    return result;
}

export async function findBotAccounts(emails: string[]): Promise<Map<string, IBotAccount>> {
    const users = await User.find({ emailVerified: true, email: { $exists: true } })
        .select('_id email username name lastActivity emailVerified')
        .lean<BotUserRow[]>();
    return pickBotAccounts(users, emails);
}

export const parishVolunteers = createParishVolunteers({
    // Loaded lazily: the identity provider imports config, which exits the process on missing env.
    fetchUsers: async () => (await import('../providers/identity-provider')).searchAllUsers(),
    findBotAccounts,
    applicationId: process.env.APPLICATIONID as string,
});
