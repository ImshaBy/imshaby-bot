import { getParishControlMenu, getParishesMenu } from './helpers';
import logger from '../../util/logger';
import { getBackKeyboard } from '../../util/keyboards';
import { getPasswordlessCode } from '../../providers/search-providers';
import { IParishResult } from '../../providers/search-providers/parish-lookup';
import { SessionContext } from 'telegram-context';
import { refreshCurrentParish } from '../../util/parish-service';
import { IParish } from '../../models/Parish';
import { parishVolunteers } from '../../util/parish-volunteers';
import { formatVolunteerList, refreshUsernames } from '../../util/volunteer-contacts';


export const parishAction = async (ctx: SessionContext, noEdit: boolean) => {

    // Refresh parish data from API
    const parish = await refreshCurrentParish(ctx);
    if (!parish) {
        logger.error(ctx, 'Failed to refresh parish for user: %s', ctx.session.user._id);
        await ctx.reply('Error: Failed to load parish data');
        return ctx;
    }

    let text = ctx.i18n.t('scenes.parishes.chosen_parish', {
        title: ctx.session.parish.title
    });

    const address = ctx.i18n.t('scenes.parish.address', {
        address: ctx.session.parish.address
    });

    text += '\n' + address;


    if (ctx.session.parish.broadcastUrl) {
        const broadcastUrl = ctx.i18n.t('scenes.parish.broadcastUrl', {
            broadcastUrl: ctx.session.parish.broadcastUrl
        });
        text += '\n' + broadcastUrl;
    }

    // if (ctx.session.parish.phone) {
    //   const phone = ctx.i18n.t('scenes.parish.phone', {
    //     phone: ctx.session.parish.phone
    //   });
    //   text += '\n' + phone;

    // }

    // if (ctx.session.parish.email) {
    //   const email = ctx.i18n.t('scenes.parish.email', {
    //     email: ctx.session.parish.email
    //   });
    //   // ctx.reply(`${email}`);
    //   text += '\n' + email;

    // }

    if (ctx.session.parish.website) {
        const website = ctx.i18n.t('scenes.parish.website', {
            website: ctx.session.parish.website
        });
        // ctx.reply(`${website}`);
        text += '\n' + website;

    }

    const updatePeriodInDays = ctx.i18n.t('scenes.parish.updatePeriodInDays', {
        updatePeriodInDays: ctx.session.parish.updatePeriodInDays
    });
    // ctx.reply(`${updatePeriodInDays}`);
    text += '\n' + updatePeriodInDays;

    // Fetch passwordless code for admin panel access
    // Volunteers are loaded in parallel; list() never throws (null on failure)
    const [authCode, volunteers] = await Promise.all([
        getPasswordlessCode(ctx.session.user.email),
        parishVolunteers.list(ctx.session.parish.key, ctx.session.user.email)
    ]);
    const hasVolunteers = (volunteers?.length ?? 0) > 0;
    if (!authCode) {
        logger.error(ctx, 'Failed to get passwordless code for user: %s', ctx.session.user._id);
        await ctx.reply('Error: Failed to generate admin panel link');
        return ctx;
    }

    if (noEdit) {

        // no buttons, single parish use cases, no need to replace buttons
        const { backKeyboard } = getBackKeyboard(ctx);
        ctx.replyWithHTML(
            `${text} <a href="${ctx.session.parish.imgPath}">.</a>`,
            getParishControlMenu(ctx, authCode, hasVolunteers)
        );
    } else {
        ctx.replyWithHTML(
            `${text} <a href="${ctx.session.parish.imgPath}">.</a>`,
            getParishControlMenu(ctx, authCode, hasVolunteers)
        );
    // ctx.answerCbQuery();
    }
    return ctx;
};

export const backAction = async (ctx: any) => {
    await ctx.editMessageText(
        ctx.i18n.t('scenes.parishes.list_of_parishes'),
        getParishesMenu(ctx.session.parishes as IParishResult[])
    );

    await ctx.answerCbQuery();
};


export const volunteersAction = async (ctx: SessionContext): Promise<void> => {
    try {
        await ctx.answerCbQuery();

        // Resolve the parish from the button's own callback data, not from the last opened card.
        // ctx.session.parish is deliberately left untouched: listing contacts must not change the current parish.
        const { p } = JSON.parse((ctx.callbackQuery as any).data);
        const parish = p ? (ctx.session.parishes as IParish[] | undefined)?.find(item => item.id === p) : undefined;
        const parishKey = parish?.key;
        if (!parish || !parishKey || !ctx.session.user.observableParishKeys?.includes(parishKey)) {
            await ctx.reply(ctx.i18n.t('scenes.parishes.volunteers_unavailable'));
            return;
        }

        const list = await parishVolunteers.list(parishKey, ctx.session.user.email);
        if (list === null) {
            await ctx.reply(ctx.i18n.t('scenes.parishes.volunteers_unavailable'));
            return;
        }
        if (list.length === 0) {
            await ctx.reply(ctx.i18n.t('scenes.parishes.volunteers_none'));
            return;
        }

        const refreshed = await refreshUsernames(list, id => ctx.telegram.getChat(id) as any);
        // The title is passed raw: i18n does not escape, formatVolunteerList escapes it once
        const title = ctx.i18n.t('scenes.parishes.volunteers_title', { title: parish.title });
        const unnamed = ctx.i18n.t('scenes.parishes.volunteer_unnamed');
        await ctx.replyWithHTML(formatVolunteerList(title, refreshed, unnamed), { disable_web_page_preview: true });
    } catch (error) {
        logger.error(ctx, 'Failed to show parish volunteers: %s', error);
        try {
            await ctx.reply(ctx.i18n.t('scenes.parishes.volunteers_unavailable'));
        } catch (replyError) {
            logger.error(ctx, 'Failed to report volunteers error: %s', replyError);
        }
    }
};
