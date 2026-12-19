import React, { useEffect, useRef, useState } from 'react';
import { AppState, Animated, Text, TouchableOpacity, StyleSheet } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import { flushOutbox, getOutbox } from '../utils/outbox';
import * as RootNavigation from '../navigation/RootNavigation';

const RETRY_MS = 60 * 1000;

/**
 * Sends contact changes saved offline: when the internet comes back, when the app
 * is opened again, and every minute while changes are waiting (e.g. the server
 * was asleep). Shows a short message with the result.
 */
const SyncManager = () => {
    const [message, setMessage] = useState(null); // { text, tone }
    const opacity = useRef(new Animated.Value(0)).current;
    const hideTimer = useRef(null);

    const show = (text, tone) => {
        setMessage({ text, tone });
        clearTimeout(hideTimer.current);
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
        hideTimer.current = setTimeout(() => {
            Animated.timing(opacity, { toValue: 0, duration: 300, useNativeDriver: true })
                .start(() => setMessage(null));
        }, 4000);
    };

    const sync = async () => {
        try {
            const waiting = (await getOutbox()).filter(i => i.status === 'pending').length;
            if (!waiting) return;
            const { sent, failed } = await flushOutbox();
            if (failed) show(`${failed} offline change${failed === 1 ? '' : 's'} need attention. Tap to review.`, 'danger');
            else if (sent) show(`${sent} offline change${sent === 1 ? '' : 's'} synced`, 'success');
        } catch (e) {
            // Next trigger will try again
        }
    };

    useEffect(() => {
        let wasConnected = true;
        const unsubscribeNet = NetInfo.addEventListener(state => {
            if (state.isConnected && !wasConnected) sync();
            wasConnected = !!state.isConnected;
        });
        const appSub = AppState.addEventListener('change', s => { if (s === 'active') sync(); });
        const timer = setInterval(sync, RETRY_MS);
        const first = setTimeout(sync, 3000);
        return () => {
            unsubscribeNet();
            appSub.remove();
            clearInterval(timer);
            clearTimeout(first);
            clearTimeout(hideTimer.current);
        };
    }, []);

    if (!message) return null;
    const color = message.tone === 'danger' ? Colors.danger : Colors.success;
    return (
        <Animated.View style={[styles.wrap, { opacity }]} pointerEvents="box-none">
            <TouchableOpacity
                style={[styles.toast, { borderColor: color }]}
                activeOpacity={0.8}
                onPress={() => message.tone === 'danger' && RootNavigation.navigate('SyncQueue')}
            >
                <Icon name={message.tone === 'danger' ? 'alert-triangle' : 'check-circle'} size={16} color={color} />
                <Text style={styles.text}>{message.text}</Text>
            </TouchableOpacity>
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    wrap: { position: 'absolute', left: 16, right: 16, bottom: 90, zIndex: 9998, alignItems: 'center' },
    toast: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderRadius: 24,
        paddingHorizontal: 16,
        paddingVertical: 10,
        elevation: 6,
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
    },
    text: { fontSize: 14, fontWeight: '600', color: Colors.text, flexShrink: 1 },
});

export default SyncManager;
