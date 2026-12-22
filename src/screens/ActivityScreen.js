import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl } from 'react-native';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import { todayLocal } from '../utils/dates';
import { saveOffline, loadOffline, isOfflineError, savedAgo } from '../utils/offlineCache';
import { SkeletonList } from '../components/Skeleton';

// What is counted, in the order shown
export const ACTIVITY_METRICS = [
    { key: 'call', label: 'Calls', icon: 'phone-outgoing' },
    { key: 'call_result', label: 'Call results', icon: 'phone-call' },
    { key: 'status', label: 'Status changes', icon: 'flag' },
    { key: 'followup_done', label: 'Follow-ups done', icon: 'check-circle' },
    { key: 'followup_set', label: 'Follow-ups planned', icon: 'calendar' },
    { key: 'message', label: 'Messages', icon: 'message-circle' },
    { key: 'note', label: 'Notes', icon: 'file-text' },
    { key: 'created', label: 'Contacts added', icon: 'user-plus' },
];
const PERIODS = [{ key: 'today', label: 'Today' }, { key: 'week', label: 'This week' }];

const totalOf = (counts) => ACTIVITY_METRICS.reduce((n, m) => n + (counts?.[m.key] || 0), 0);

const lastActiveText = (value) => {
    if (!value) return 'No activity this week';
    const d = new Date(value);
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const sameDay = d.toDateString() === new Date().toDateString();
    return sameDay ? `Last active ${time}` : `Last active ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
};

/**
 * Who is working: per person, calls, call results, status changes, follow-ups and more,
 * today and this week. Admin sees everyone, L1 their team, L2 themselves.
 */
const ActivityScreen = ({ navigation }) => {
    const [data, setData] = useState(null);
    const [period, setPeriod] = useState('today');
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [offlineSavedAt, setOfflineSavedAt] = useState(null);
    const [error, setError] = useState(null);

    const load = useCallback(async () => {
        try {
            const res = await apiClient.get(`/people/activity?today=${todayLocal()}&tz=${new Date().getTimezoneOffset()}`);
            setData(res.data);
            setOfflineSavedAt(null);
            setError(null);
            saveOffline('activity', res.data);
        } catch (e) {
            if (isOfflineError(e)) {
                const cached = await loadOffline('activity');
                if (cached) {
                    setData(cached.data);
                    setOfflineSavedAt(cached.savedAt);
                    return;
                }
            }
            setError(e.response?.data?.message || 'Could not load activity');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const members = data?.members || [];
    const totals = Object.fromEntries(ACTIVITY_METRICS.map(m => [m.key, members.reduce((n, x) => n + (x[period]?.[m.key] || 0), 0)]));
    const idle = members.filter(m => totalOf(m[period]) === 0).length;

    const header = (
        <>
            <View style={styles.periods}>
                {PERIODS.map(p => (
                    <TouchableOpacity key={p.key} style={[styles.period, period === p.key && styles.periodOn]} onPress={() => setPeriod(p.key)}>
                        <Text style={[styles.periodText, period === p.key && styles.periodTextOn]}>{p.label}</Text>
                    </TouchableOpacity>
                ))}
            </View>
            {offlineSavedAt && (
                <View style={styles.offlineNote}>
                    <Icon name="wifi-off" size={14} color={Colors.warning} />
                    <Text style={styles.offlineText}>Offline: showing the numbers saved {savedAgo(offlineSavedAt)}</Text>
                </View>
            )}
            {members.length > 1 && (
                <View style={styles.totalCard}>
                    <Text style={styles.totalTitle}>{period === 'today' ? 'Team today' : 'Team this week'}</Text>
                    <View style={styles.grid}>
                        {ACTIVITY_METRICS.map(m => (
                            <View key={m.key} style={styles.gridCell}>
                                <Text style={styles.totalValue}>{totals[m.key]}</Text>
                                <Text style={styles.gridLabel} numberOfLines={2}>{m.label}</Text>
                            </View>
                        ))}
                    </View>
                    {idle > 0 && (
                        <Text style={styles.idleNote}>
                            {idle === 1 ? '1 person has no work recorded' : `${idle} people have no work recorded`}
                        </Text>
                    )}
                </View>
            )}
        </>
    );

    const renderItem = ({ item }) => {
        const counts = item[period] || {};
        const total = totalOf(counts);
        return (
            <View style={[styles.card, total === 0 && styles.cardIdle]}>
                <View style={styles.cardTop}>
                    <View style={[styles.avatar, total === 0 && { backgroundColor: Colors.warning + '22' }]}>
                        <Text style={[styles.avatarText, total === 0 && { color: Colors.warning }]}>{item.name.charAt(0).toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                        <Text style={styles.meta} numberOfLines={1}>
                            {item.role ? `${item.role} · ` : ''}{lastActiveText(item.last_active)}
                        </Text>
                    </View>
                    <View style={styles.totalBadge}>
                        <Text style={styles.totalBadgeText}>{total}</Text>
                    </View>
                </View>
                {total === 0 ? (
                    <Text style={styles.noWork}>{period === 'today' ? 'No work recorded today' : 'No work recorded this week'}</Text>
                ) : (
                    <View style={styles.grid}>
                        {ACTIVITY_METRICS.map(m => (
                            <View key={m.key} style={styles.gridCell} accessible accessibilityLabel={`${m.label}: ${counts[m.key] || 0}`}>
                                <View style={styles.metricRow}>
                                    <Icon name={m.icon} size={13} color={counts[m.key] ? Colors.primary : Colors.border} />
                                    <Text style={[styles.metricValue, !counts[m.key] && { color: Colors.textLight }]}>{counts[m.key] || 0}</Text>
                                </View>
                                <Text style={styles.gridLabel} numberOfLines={2}>{m.label}</Text>
                            </View>
                        ))}
                    </View>
                )}
            </View>
        );
    };

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
                    <Icon name="chevron-left" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Daily Activity</Text>
                <View style={{ width: 32 }} />
            </View>
            {loading ? <SkeletonList variant="team" count={4} /> : error && !data ? (
                <View style={styles.center}>
                    <Text style={styles.empty}>{error}</Text>
                    <TouchableOpacity onPress={() => { setLoading(true); load(); }}>
                        <Text style={styles.retry}>Try again</Text>
                    </TouchableOpacity>
                </View>
            ) : (
                <FlatList
                    data={members}
                    keyExtractor={m => m.id}
                    renderItem={renderItem}
                    extraData={period}
                    ListHeaderComponent={header}
                    contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
                    ListEmptyComponent={<Text style={styles.empty}>No team members</Text>}
                />
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, backgroundColor: Colors.white,
    },
    headerTitle: { fontSize: 18, fontWeight: '700', color: Colors.text },
    periods: { flexDirection: 'row', backgroundColor: Colors.white, borderRadius: 12, padding: 4, marginBottom: 12 },
    period: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
    periodOn: { backgroundColor: Colors.primary },
    periodText: { fontSize: 14, fontWeight: '700', color: Colors.textLight },
    periodTextOn: { color: Colors.white },
    totalCard: { backgroundColor: Colors.white, borderRadius: 16, padding: 16, marginBottom: 12 },
    totalTitle: { fontSize: 15, fontWeight: '700', color: Colors.text, marginBottom: 10 },
    totalValue: { fontSize: 20, fontWeight: '800', color: Colors.text },
    idleNote: { fontSize: 13, color: Colors.warning, fontWeight: '600', marginTop: 8 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
    gridCell: { width: '25%', paddingVertical: 6, paddingRight: 4 },
    gridLabel: { fontSize: 11, color: Colors.textLight, marginTop: 2 },
    card: { backgroundColor: Colors.white, borderRadius: 16, padding: 14, marginBottom: 10 },
    cardIdle: { borderWidth: 1, borderColor: Colors.warning + '55' },
    cardTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
    avatar: {
        width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.primary + '15',
        alignItems: 'center', justifyContent: 'center', marginRight: 12,
    },
    avatarText: { fontSize: 16, fontWeight: '700', color: Colors.primary },
    name: { fontSize: 16, fontWeight: '700', color: Colors.text },
    meta: { fontSize: 12, color: Colors.textLight, marginTop: 2 },
    totalBadge: { minWidth: 36, paddingHorizontal: 8, height: 28, borderRadius: 14, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center' },
    totalBadgeText: { fontSize: 14, fontWeight: '800', color: Colors.text },
    noWork: { fontSize: 13, color: Colors.warning, fontWeight: '600', marginTop: 4 },
    metricRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    metricValue: { fontSize: 16, fontWeight: '700', color: Colors.text },
    offlineNote: {
        flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.warning + '18',
        borderRadius: 10, padding: 10, marginBottom: 12, gap: 8,
    },
    offlineText: { fontSize: 13, color: Colors.warning, flex: 1 },
    center: { padding: 24, alignItems: 'center' },
    empty: { fontSize: 14, color: Colors.textLight, textAlign: 'center', padding: 16 },
    retry: { fontSize: 15, fontWeight: '700', color: Colors.primary, marginTop: 8 },
});

export default ActivityScreen;
