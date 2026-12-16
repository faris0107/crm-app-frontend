import React, { useEffect, useState } from 'react';
import AppConfirmModal from './AppConfirmModal';

/**
 * App-styled replacement for React Native's Alert.alert, using AppConfirmModal.
 * Same call shape, so it can be used anywhere (screens and plain helpers):
 *
 *   appAlert('Title', 'Message');
 *   appAlert('Delete?', 'Sure?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress }]);
 *   appAlert('Saved', 'Done', [{ text: 'OK' }], { type: 'success' });
 *
 * Up to two buttons: the first of two is the secondary (left) one.
 * <AppAlertHost /> must be rendered once near the app root.
 */
let showListener = null;
const queue = [];

const ERROR_WORDS = /error|failed|cannot|not available|unauthor|no mobile|offline/i;
const SUCCESS_WORDS = /success|complete|done|saved|updated/i;

export const appAlert = (title, message = '', buttons, options = {}) => {
    const list = (buttons && buttons.length ? buttons : [{ text: 'OK' }]).slice(-2);
    const confirm = list[list.length - 1];
    const secondary = list.length > 1 ? list[0] : null;
    const type = options.type
        || (list.some(b => b.style === 'destructive') ? 'danger'
            : ERROR_WORDS.test(title) ? 'danger'
                : SUCCESS_WORDS.test(title) ? 'success' : 'default');

    const alert = { title, message, confirm, secondary, type };
    if (showListener) showListener(alert);
    else queue.push(alert);
};

export const AppAlertHost = () => {
    const [current, setCurrent] = useState(null);
    const [pending, setPending] = useState([]);

    useEffect(() => {
        showListener = (alert) => setPending(prev => [...prev, alert]);
        if (queue.length) setPending(queue.splice(0));
        return () => { showListener = null; };
    }, []);

    // Show one at a time, in order
    useEffect(() => {
        if (!current && pending.length) {
            setCurrent(pending[0]);
            setPending(prev => prev.slice(1));
        }
    }, [current, pending]);

    const close = (button) => {
        setCurrent(null);
        // Run the action after the dialog closes, so it can open another dialog or screen
        if (button?.onPress) setTimeout(button.onPress, 0);
    };

    return (
        <AppConfirmModal
            visible={!!current}
            title={current?.title}
            message={current?.message}
            type={current?.type}
            confirmText={current?.confirm?.text || 'OK'}
            cancelText={current?.secondary?.text}
            onConfirm={() => close(current?.confirm)}
            onCancel={current?.secondary ? () => close(current.secondary) : undefined}
        />
    );
};
