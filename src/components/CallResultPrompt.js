import React, { useEffect, useState } from 'react';
import { AppState, Modal, View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import { takePendingCall } from '../utils/callTracker';
import { saveContactChanges } from '../utils/contactSave';
import { CALL_STATUSES, outcomeColor } from '../utils/contactStatus';
import { appAlert } from './AppAlert';

// Back this soon means the dialer was closed without a real call attempt
const MIN_AWAY_MS = 3000;

/**
 * After a call started from the app, asks "How did the call go?" when the person
 * comes back, and saves the answer as the contact's call status (works offline too).
 */
const CallResultPrompt = () => {
    const [call, setCall] = useState(null);
    const [saving, setSaving] = useState(null);

    useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => {
            if (state !== 'active') return;
            const pending = takePendingCall();
            if (pending && Date.now() - pending.startedAt >= MIN_AWAY_MS) setCall(pending);
        });
        return () => sub.remove();
    }, []);

    const save = async (value) => {
        setSaving(value);
        try {
            await saveContactChanges(call.person, { call_status: value });
            setCall(null);
        } catch (error) {
            appAlert('Could not save', error.response?.data?.message || 'Please try again.');
        } finally {
            setSaving(null);
        }
    };

    const current = call?.person?.call_status;
    return (
        <Modal visible={!!call} transparent animationType="slide" onRequestClose={() => setCall(null)}>
            <View style={styles.overlay}>
                <View style={styles.sheet}>
                    <View style={styles.header}>
                        <View style={styles.iconWrap}>
                            <Icon name="phone-call" size={20} color={Colors.success} />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.title}>How did the call go?</Text>
                            <Text style={styles.name} numberOfLines={1}>{call?.person?.name}</Text>
                        </View>
                    </View>
                    <View style={styles.chips}>
                        {CALL_STATUSES.map(value => {
                            const color = outcomeColor(value);
                            const active = current === value;
                            return (
                                <TouchableOpacity
                                    key={value}
                                    style={[styles.chip, { borderColor: color }, active && { backgroundColor: color + '18' }]}
                                    onPress={() => save(value)}
                                    disabled={!!saving}
                                >
                                    {saving === value
                                        ? <ActivityIndicator size="small" color={color} />
                                        : <Text style={[styles.chipText, { color }]}>{value}</Text>}
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                    <TouchableOpacity style={styles.skip} onPress={() => setCall(null)} disabled={!!saving}>
                        <Text style={styles.skipText}>Skip</Text>
                    </TouchableOpacity>
                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: Colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 28 },
    header: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
    iconWrap: {
        width: 42, height: 42, borderRadius: 21, backgroundColor: Colors.success + '18',
        alignItems: 'center', justifyContent: 'center', marginRight: 12,
    },
    title: { fontSize: 18, fontWeight: '700', color: Colors.text },
    name: { fontSize: 14, color: Colors.textLight, marginTop: 2 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { borderWidth: 1.5, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, minWidth: 70, alignItems: 'center' },
    chipText: { fontSize: 14, fontWeight: '700' },
    skip: { marginTop: 18, alignItems: 'center', paddingVertical: 10 },
    skipText: { fontSize: 15, fontWeight: '700', color: Colors.textLight },
});

export default CallResultPrompt;
