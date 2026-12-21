import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import { appAlert } from '../components/AppAlert';
import { SkeletonList } from '../components/Skeleton';
import {
    getOutbox, subscribeOutbox, flushOutbox, retryOutboxItem, discardOutboxItem,
} from '../utils/outbox';

const FIELD_LABELS = {
    name: 'Name', mobile: 'Mobile', text_id: 'Contact ID', status_id: 'Status', assigned_to: 'Assigned to',
    tags: 'Tags', referred_by: 'Referred by', notes: 'Notes', country: 'Country', state: 'State',
    city: 'City', area: 'Area', follow_up_date: 'Follow-up', call_status: 'Call status', message_status: 'Message status',
};

const timeAgo = (ts) => {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

/** Contact changes saved on this phone without internet: waiting, or refused by the server */
const SyncQueueScreen = ({ navigation }) => {
    const [items, setItems] = useState([]);
    const [syncing, setSyncing] = useState(false);
    const [loaded, setLoaded] = useState(false);

    const load = useCallback(async () => {
        setItems(await getOutbox());
        setLoaded(true);
    }, []);
    useEffect(() => {
        load();
        return subscribeOutbox(load);
    }, [load]);

    const syncNow = async () => {
        setSyncing(true);
        try {
            const { sent, failed } = await flushOutbox();
            const left = (await getOutbox()).filter(i => i.status === 'pending').length;
            appAlert('Sync', left && !sent && !failed
                ? 'Could not reach the server. Check the internet and try again.'
                : `${sent} synced${failed ? `, ${failed} need attention` : ''}${left ? `, ${left} still waiting` : ''}.`);
        } finally {
            setSyncing(false);
        }
    };

    const discard = (item) => appAlert(
        'Discard change',
        `Delete this ${item.kind === 'create' ? 'new contact' : 'change'} from the phone? It will not be sent.`,
        [{ text: 'Cancel' }, { text: 'Discard', onPress: () => discardOutboxItem(item.id) }]
    );

    const renderItem = ({ item }) => {
        const failed = item.status === 'failed';
        const name = item.payload?.name || item.display?.name || (item.kind === 'create' ? 'New contact' : 'Contact');
        const fields = Object.keys(item.payload || {})
            .filter(k => FIELD_LABELS[k])
            .map(k => FIELD_LABELS[k]);
        return (
            <View style={[styles.card, failed && styles.cardFailed]}>
                <View style={styles.row}>
                    <Icon name={failed ? 'alert-triangle' : 'clock'} size={16} color={failed ? Colors.danger : Colors.warning} />
                    <Text style={styles.title} numberOfLines={1}>
                        {item.kind === 'create' ? `New: ${name}` : `Edit: ${name}`}
                    </Text>
                    <Text style={styles.when}>{timeAgo(item.createdAt)}</Text>
                </View>
                {item.kind === 'update' && fields.length > 0 && (
                    <Text style={styles.fields}>Changed: {fields.join(', ')}</Text>
                )}
                {failed && <Text style={styles.error}>{item.error}</Text>}
                {failed && (
                    <View style={styles.actions}>
                        {item.errorCode === 'DUPLICATE_NAME' ? (
                            <Action label="Save anyway" icon="check" onPress={() => retryOutboxItem(item.id, { allow_duplicate_name: true })} />
                        ) : (
                            <Action label="Retry" icon="refresh-cw" onPress={() => retryOutboxItem(item.id)} />
                        )}
                        {!!item.existingId && (
                            <Action label="Open existing" icon="external-link"
                                onPress={() => navigation.navigate('PersonDetail', { personId: item.existingId })} />
                        )}
                        {item.kind === 'create' && (
                            <Action label="Edit" icon="edit-3"
                                onPress={() => navigation.navigate('PersonDetail', { personId: item.personId })} />
                        )}
                        <Action label="Discard" icon="trash-2" danger onPress={() => discard(item)} />
                    </View>
                )}
            </View>
        );
    };

    const waiting = items.filter(i => i.status === 'pending').length;
    const failedCount = items.filter(i => i.status === 'failed').length;

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
                    <Icon name="chevron-left" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Offline changes</Text>
                <View style={{ width: 32 }} />
            </View>
            {!loaded ? <SkeletonList variant="sync" count={4} /> : <>
            <Text style={styles.summary}>
                {items.length === 0
                    ? 'Everything is synced.'
                    : `${waiting} waiting to sync${failedCount ? ` · ${failedCount} need attention` : ''}`}
            </Text>
            <FlatList
                data={items}
                keyExtractor={i => i.id}
                renderItem={renderItem}
                contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
                ListEmptyComponent={
                    <View style={styles.empty}>
                        <Icon name="check-circle" size={40} color={Colors.success} />
                        <Text style={styles.emptyText}>No offline changes. Contacts you add or edit without internet appear here until they sync.</Text>
                    </View>
                }
            />
            {waiting > 0 && (
                <TouchableOpacity style={styles.syncBtn} onPress={syncNow} disabled={syncing}>
                    {syncing ? <ActivityIndicator color={Colors.white} /> : <Icon name="upload-cloud" size={18} color={Colors.white} />}
                    <Text style={styles.syncBtnText}>{syncing ? 'Syncing…' : `Sync now (${waiting})`}</Text>
                </TouchableOpacity>
            )}
            </>}
        </View>
    );
};

const Action = ({ label, icon, onPress, danger }) => (
    <TouchableOpacity style={[styles.action, danger && { backgroundColor: Colors.danger + '12' }]} onPress={onPress}>
        <Icon name={icon} size={13} color={danger ? Colors.danger : Colors.primary} />
        <Text style={[styles.actionText, danger && { color: Colors.danger }]}>{label}</Text>
    </TouchableOpacity>
);

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, backgroundColor: Colors.white,
    },
    headerTitle: { fontSize: 18, fontWeight: '700', color: Colors.text },
    summary: { paddingHorizontal: 16, paddingTop: 12, fontSize: 13, color: Colors.textLight, fontWeight: '600' },
    card: {
        backgroundColor: Colors.white, borderRadius: 14, padding: 14, marginBottom: 10,
        borderWidth: 1, borderColor: Colors.border,
    },
    cardFailed: { borderColor: Colors.danger + '50' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    title: { flex: 1, fontSize: 15, fontWeight: '700', color: Colors.text },
    when: { fontSize: 12, color: Colors.textLight },
    fields: { fontSize: 13, color: Colors.textLight, marginTop: 6 },
    error: { fontSize: 13, color: Colors.danger, marginTop: 6 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    action: {
        flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7,
        borderRadius: 16, backgroundColor: Colors.primary + '12',
    },
    actionText: { fontSize: 13, fontWeight: '600', color: Colors.primary },
    empty: { alignItems: 'center', padding: 32, gap: 12 },
    emptyText: { fontSize: 14, color: Colors.textLight, textAlign: 'center', lineHeight: 20 },
    syncBtn: {
        position: 'absolute', left: 16, right: 16, bottom: 24, flexDirection: 'row', gap: 8,
        alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary,
        borderRadius: 14, paddingVertical: 14,
    },
    syncBtnText: { color: Colors.white, fontSize: 16, fontWeight: '700' },
});

export default SyncQueueScreen;
