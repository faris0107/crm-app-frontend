import { useEffect } from 'react';
import { AppState } from 'react-native';
import { refreshReminders, listenForNotificationPress } from '../utils/reminders';
import { subscribePersonChanges } from '../utils/personEvents';
import { subscribeOutbox } from '../utils/outbox';

/**
 * Keeps the phone's follow-up reminders up to date: when the app opens or comes back,
 * when a contact changes, and when offline changes sync. Opens the right screen when a
 * reminder is pressed while the app is open.
 */
const ReminderManager = () => {
    useEffect(() => {
        refreshReminders();
        const stopPress = listenForNotificationPress();
        const appSub = AppState.addEventListener('change', s => { if (s === 'active') refreshReminders(); });
        const stopPeople = subscribePersonChanges(() => refreshReminders());
        const stopOutbox = subscribeOutbox(() => refreshReminders());
        return () => {
            stopPress();
            appSub.remove();
            stopPeople();
            stopOutbox();
        };
    }, []);
    return null;
};

export default ReminderManager;
