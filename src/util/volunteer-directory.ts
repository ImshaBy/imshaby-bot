export interface IFusionUser {
    id?: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    fullName?: string;
    mobilePhone?: string;
    data?: { parishes?: unknown };
    registrations?: Array<{ applicationId?: string; roles?: string[] }>;
}

export interface IBotAccount {
    telegramId: string;
    username: string | null;
    name: string | null;
}

export interface IParishVolunteer {
    name: string | null;
    phone: string | null;
    telegram: { id: string; username: string | null } | null;
}

const VOLUNTEER_ROLE = 'Volunteer';
const ADMIN_ROLE = 'Admin';

export function normalizeEmail(email: string | undefined | null): string {
    return (email ?? '').trim().toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValues(value: unknown): string[] {
    if (typeof value === 'string') {
        return value ? [value] : [];
    }
    if (Array.isArray(value)) {
        return value.flatMap(stringValues);
    }
    if (isRecord(value)) {
        return Object.values(value).flatMap(stringValues);
    }
    return [];
}

/**
 * Parish keys come as an object {"1":"lida"}, an array ["lida"]
 * or an array of objects [{"0":"lida"}]. Empty and non-string values are skipped.
 */
export function extractParishKeys(parishes: unknown): string[] {
    if (typeof parishes === 'string') {
        return [];
    }
    return stringValues(parishes);
}

/** Admin is an internal role: an admin assigned to a parish is its volunteer like any other. */
export function isVolunteer(user: IFusionUser, applicationId: string): boolean {
    return (user.registrations ?? []).some(
        registration => registration.applicationId === applicationId
            && (registration.roles ?? []).some(role => role === VOLUNTEER_ROLE || role === ADMIN_ROLE),
    );
}

export function displayName(user: IFusionUser, bot: IBotAccount | undefined): string | null {
    const fullFromParts = [user.firstName, user.lastName]
        .map(part => (part ?? '').trim())
        .filter(Boolean)
        .join(' ');
    return fullFromParts
        || (user.fullName ?? '').trim()
        || (bot?.name ?? '').trim()
        || null;
}

function compareByName(left: IParishVolunteer, right: IParishVolunteer): number {
    if (left.name === null || right.name === null) {
        return Number(left.name === null) - Number(right.name === null);
    }
    return left.name.localeCompare(right.name, 'be');
}

export function buildParishVolunteers(
    users: IFusionUser[],
    applicationId: string,
    parishKey: string,
    requesterEmail: string,
    botAccounts: Map<string, IBotAccount>,
): IParishVolunteer[] {
    const requester = normalizeEmail(requesterEmail);
    return users
        .filter(user => normalizeEmail(user.email) !== requester)
        .filter(user => isVolunteer(user, applicationId))
        .filter(user => extractParishKeys(user.data?.parishes).includes(parishKey))
        .map((user): IParishVolunteer => {
            const bot = botAccounts.get(normalizeEmail(user.email));
            return {
                name: displayName(user, bot),
                phone: (user.mobilePhone ?? '').trim() || null,
                telegram: bot ? { id: bot.telegramId, username: bot.username } : null,
            };
        })
        .sort(compareByName);
}
