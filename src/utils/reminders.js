import notifee, { TriggerType, AndroidImportance, AlarmType, EventType } from '@notifee/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient from '../api/client';
import { navigationRef } from '../navigation/RootNavigation';
import { saveOffline, loadOffline, isOfflineError } from './offlineCache';
import { toDateOnly, localDateTime, formatTime, TIME_24H } from './dates';
import { t } from '../i18n';

/**
 * Follow-up reminders, scheduled on the phone (they work without internet):
 *  - each morning (9:00 by default, Profile can change or switch it off):
 *    "You have 6 follow-ups today"
 *  - at the follow-up's time, when it has one: "Follow up: Name"
 * The plan is rebuilt from the server's list whenever the app opens or a follow-up changes.
 */
const CHANNEL = 'followups';
export const REMINDER_TIME_KEY = 'reminderTime';
export const DEFAULT_REMINDER_TIME = '09:00';
const MORNING_DAYS = 7;
const MAX_TIMED = 60;

export const getReminderTime = async () => (await AsyncStorage.getItem(REMINDER_TIME_KEY)) || DEFAULT_REMINDER_TIME;

export const setReminderTime = async (value) => {
    await AsyncStorage.setItem(REMINDER_TIME_KEY, value);
    refreshReminders();
};

const plural = (n, one, many) => (n === 1 ? one : many.replace('{n}', n));

/**
 * What to show and when. items: [{ id, name, follow_up_date, follow_up_time, entity_id }].
 * Returns [{ id, at (ms), title, body, data }], soonest first, only times after `now`.
 */
export const buildReminderPlan = (items, morningTime, now = new Date()) => {
    const plan = [];
    const list = (items || []).filter(i => i.follow_up_date);

    if (TIME_24H.test(morningTime || '')) {
        for (let i = 0; i < MORNING_DAYS; i++) {
            const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
            const date = toDateOnly(day);
            const at = localDateTime(date, morningTime).getTime();
            if (at <= now.getTime()) continue;
            const due = list.filter(x => String(x.follow_up_date).slice(0, 10) === date).length;
            const overdue = list.filter(x => String(x.follow_up_date).slice(0, 10) < date).length;
            if (!due && !overdue) continue;
            let body;
            if (due && overdue) body = `${plural(due, 'You have 1 follow-up today', 'You have {n} follow-ups today')} (${overdue} overdue)`;
            else if (due) body = plural(due, 'You have 1 follow-up today', 'You have {n} follow-ups today');
            else body = plural(overdue, 'You have 1 overdue follow-up', 'You have {n} overdue follow-ups');
            plan.push({ id: `morning-${date}`, at, title: 'Follow-ups for today', body, data: { screen: 'followups' } });
        }
    }

    const timed = list
        .filter(x => TIME_24H.test(x.follow_up_time || ''))
        .map(x => ({ x, at: localDateTime(x.follow_up_date, x.follow_up_time).getTime() }))
        .filter(({ at }) => at > now.getTime())
        .sort((a, b) => a.at - b.at)
        .slice(0, MAX_TIMED);
    for (const { x, at } of timed) {
        plan.push({
            id: `fu-${x.id}`,
            at,
            title: `Follow up: ${x.name}`,
            body: `Planned for ${formatTime(x.follow_up_time)}`,
            data: { personId: String(x.id), entityId: x.entity_id ? String(x.entity_id) : '' },
        });
    }
    return plan.sort((a, b) => a.at - b.at);
};

const translatePlanText = (text) => {
    // "Follow up: Name" -> translate the fixed part only
    const m = /^Follow up: ([\s\S]+)$/.exec(text);
    return m ? `${t('Follow up')}: ${m[1]}` : t(text);
};

let timer = null;
let running = null;

/** Rebuilds the scheduled reminders soon (calls close together run once) */
export const refreshReminders = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { running = (running || Promise.resolve()).then(run, run); }, 1500);
};

const signedIn = async () => !!(await AsyncStorage.getItem('user'));

const run = async () => {
    try {
        if (!(await signedIn())) return;
        let items;
        try {
            const today = toDateOnly(new Date());
            const res = await apiClient.get(`/people/reminders?today=${today}`, { skipErrorScreen: true });
            items = res.data?.items || [];
            saveOffline('reminders', items);
        } catch (error) {
            if (!isOfflineError(error)) return;
            const cached = await loadOffline('reminders');
            if (!cached) return;
            items = cached.data || [];
        }
        const plan = buildReminderPlan(items, await getReminderTime());

        await notifee.cancelTriggerNotifications();
        if (!plan.length) return;
        // Android 13+ asks once whether the app may show notifications
        if (!(await AsyncStorage.getItem('notificationsAsked'))) {
            await AsyncStorage.setItem('notificationsAsked', '1');
            await notifee.requestPermission();
        }
        await notifee.createChannel({ id: CHANNEL, name: t('Follow-up reminders'), importance: AndroidImportance.HIGH });
        for (const n of plan) {
            await notifee.createTriggerNotification(
                {
                    id: n.id,
                    title: translatePlanText(n.title),
                    body: t(n.body),
                    data: n.data,
                    android: { channelId: CHANNEL, smallIcon: 'ic_notification', color: '#2563EB', pressAction: { id: 'default' } },
                },
                // Shown around the time even when the phone is idle; needs no exact-alarm permission
                { type: TriggerType.TIMESTAMP, timestamp: n.at, alarmManager: { type: AlarmType.SET_AND_ALLOW_WHILE_IDLE } }
            );
        }
    } catch (e) {
        // Reminders are best effort; the next refresh tries again
    }
};

/** Signing out: no reminders for this account on the phone any more */
export const clearReminders = async () => {
    clearTimeout(timer);
    try { await notifee.cancelAllNotifications(); } catch (e) { /* nothing scheduled */ }
};

// ---- Opening the app from a reminder ----
let pending = null;
let lastOpened = null;

const go = async (data) => {
    if (!(await signedIn())) return;
    if (data?.personId) {
        navigationRef.current?.navigate('PersonDetail', { personId: data.personId, entityId: data.entityId || undefined });
    } else {
        navigationRef.current?.navigate('PeopleList', { filter: 'my_followups' });
    }
};

/** Opens the screen a pressed reminder is about (later, when the app's screens are ready) */
export const openFromNotification = (notification) => {
    if (!notification || notification.id === lastOpened) return;
    lastOpened = notification.id;
    if (navigationRef.current?.isReady?.()) go(notification.data);
    else pending = notification.data;
};

/** Called when the app's navigation is ready: a reminder that opened the app, if any */
export const consumeOpeningNotification = async () => {
    try {
        const initial = await notifee.getInitialNotification();
        if (initial?.notification) openFromNotification(initial.notification);
    } catch (e) { /* none */ }
    if (pending) {
        const data = pending;
        pending = null;
        go(data);
    }
};

/** Press on a reminder while the app is open */
export const listenForNotificationPress = () =>
    notifee.onForegroundEvent(({ type, detail }) => {
        if (type === EventType.PRESS) openFromNotification(detail.notification);
    });

/** Press while the app is in the background or closed (registered in index.js) */
export const handleBackgroundEvent = async ({ type, detail }) => {
    if (type === EventType.PRESS) openFromNotification(detail.notification);
};
