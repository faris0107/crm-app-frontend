import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Feather';
import apiClient from '../api/client';
import { SkeletonList } from '../components/Skeleton';
import { Colors } from '../theme/Colors';
import { normalize } from '../theme/Scaling';
import { todayLocal } from '../utils/dates';
import { saveOffline, loadOffline, isOfflineError, savedAgo } from '../utils/offlineCache';

const HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 };
const NO_STATUS_COLOR = '#CBD5E1';

const formatNumber = (n) => Number(n || 0).toLocaleString('en-IN');

/**
 * Per-person numbers: contacts by status, follow-ups due and actions in the last 7 days.
 * Admins see everyone, L1 their own team (server decides). Tap a person to see their contacts.
 */
const TeamPerformanceScreen = ({ navigation }) => {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState(null);
    const [offlineSavedAt, setOfflineSavedAt] = useState(null);
    const [entityId, setEntityId] = useState(null);

    const load = useCallback(async () => {
        try {
            const [userStr, activeComp] = await Promise.all([
                AsyncStorage.getItem('user'),
                AsyncStorage.getItem('activeCompanyId'),
            ]);
            const user = userStr ? JSON.parse(userStr) : null;
            setEntityId(user?.entity_id || activeComp || null);

            const res = await apiClient.get(`/people/team-stats?today=${todayLocal()}`);
            setData(res.data);
            setError(null);
            setOfflineSavedAt(null);
            saveOffline('team-stats', res.data);
        } catch (e) {
            if (isOfflineError(e)) {
                const cached = await loadOffline('team-stats');
                if (cached) {
                    setData(cached.data);
                    setOfflineSavedAt(cached.savedAt);
                    return;
                }
            }
            setError(e.response?.data?.message || 'Could not load team numbers');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const statusById = Object.fromEntries((data?.statuses || []).map(s => [s.id, s]));

    const renderBar = (member) => {
        if (!member.total) return <View style={[styles.bar, { backgroundColor: Colors.border }]} />;
        const entries = Object.entries(member.by_status).sort((a, b) => {
            const order = (id) => (data.statuses.findIndex(s => s.id === id) + 1) || 999;
            return order(a[0]) - order(b[0]);
        });
        return (
            <View style={styles.bar}>
                {entries.map(([statusId, count]) => (
                    <View
                        key={statusId}
                        style={{ flex: count, backgroundColor: statusById[statusId]?.color || NO_STATUS_COLOR }}
                    />
                ))}
            </View>
        );
    };

    const renderMember = ({ item }) => {
        const isUnassigned = !item.id;
        return (
            <TouchableOpacity
                style={styles.card}
                activeOpacity={isUnassigned ? 1 : 0.7}
                onPress={() => !isUnassigned && navigation.navigate('PeopleList', {
                    parentStaff: { id: item.id, name: item.name, entityId },
                })}
            >
                <View style={styles.cardHeader}>
                    <View style={[styles.avatar, isUnassigned && { backgroundColor: Colors.danger + '15' }]}>
                        {isUnassigned
                            ? <Icon name="user-x" size={18} color={Colors.danger} />
                            : <Text style={styles.avatarText}>{item.name.charAt(0).toUpperCase()}</Text>}
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.memberName} numberOfLines={1}>{item.name}</Text>
                        {!!item.role && <Text style={styles.memberRole}>{item.role}</Text>}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.memberTotal}>{formatNumber(item.total)}</Text>
                        <Text style={styles.memberRole}>contacts</Text>
                    </View>
                </View>

                {renderBar(item)}

                <View style={styles.statusCounts}>
                    {data.statuses.filter(s => item.by_status[s.id]).map(s => (
                        <View key={s.id} style={styles.statusCount}>
                            <View style={[styles.dot, { backgroundColor: s.color }]} />
                            <Text style={styles.statusCountText}>{s.name} {formatNumber(item.by_status[s.id])}</Text>
                        </View>
                    ))}
                    {!!item.by_status.none && (
                        <View style={styles.statusCount}>
                            <View style={[styles.dot, { backgroundColor: NO_STATUS_COLOR }]} />
                            <Text style={styles.statusCountText}>No status {formatNumber(item.by_status.none)}</Text>
                        </View>
                    )}
                </View>

                <View style={styles.metricsRow}>
                    <View style={styles.metric}>
                        <Icon name="calendar" size={13} color={item.follow_ups_due ? Colors.danger : Colors.textLight} />
                        <Text style={[styles.metricText, item.follow_ups_due > 0 && { color: Colors.danger, fontWeight: '700' }]}>
                            {formatNumber(item.follow_ups_due)} follow-up{item.follow_ups_due === 1 ? '' : 's'} due
                        </Text>
                    </View>
                    {!isUnassigned && (
                        <View style={styles.metric}>
                            <Icon name="activity" size={13} color={Colors.textLight} />
                            <Text style={styles.metricText}>{formatNumber(item.activity_7d)} action{item.activity_7d === 1 ? '' : 's'} in 7 days</Text>
                        </View>
                    )}
                </View>
            </TouchableOpacity>
        );
    };

    const members = data ? [...data.members, ...(data.unassigned && data.unassigned.total ? [data.unassigned] : [])] : [];

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} hitSlop={HIT_SLOP}>
                    <Icon name="chevron-left" size={24} color={Colors.text} />
                </TouchableOpacity>
                <Text style={styles.title} numberOfLines={1}>Team Performance</Text>
            </View>

            {loading ? (
                <SkeletonList variant="team" count={5} />
            ) : error && !data ? (
                <View style={styles.center}>
                    <Text style={styles.errorText}>{error}</Text>
                    <TouchableOpacity style={styles.retryBtn} onPress={() => { setLoading(true); load(); }}>
                        <Text style={styles.retryText}>Try again</Text>
                    </TouchableOpacity>
                </View>
            ) : (
                <FlatList
                    data={members}
                    keyExtractor={(m) => String(m.id)}
                    renderItem={renderMember}
                    contentContainerStyle={styles.list}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
                    ListHeaderComponent={
                        <>
                            {offlineSavedAt && (
                                <View style={styles.offlineNote}>
                                    <Icon name="wifi-off" size={14} color={Colors.warning} />
                                    <Text style={styles.offlineNoteText}>Offline: numbers saved {savedAgo(offlineSavedAt)}</Text>
                                </View>
                            )}
                            <View style={styles.totalsRow}>
                                <View style={styles.totalCard}>
                                    <Text style={[styles.totalValue, { color: Colors.primary }]}>{formatNumber(data?.totals.contacts)}</Text>
                                    <Text style={styles.totalLabel}>Contacts</Text>
                                </View>
                                <View style={styles.totalCard}>
                                    <Text style={[styles.totalValue, { color: data?.totals.follow_ups_due ? Colors.danger : Colors.textLight }]}>
                                        {formatNumber(data?.totals.follow_ups_due)}
                                    </Text>
                                    <Text style={styles.totalLabel}>Follow-ups due</Text>
                                </View>
                                <View style={styles.totalCard}>
                                    <Text style={[styles.totalValue, { color: Colors.success }]}>{formatNumber(data?.totals.activity_7d)}</Text>
                                    <Text style={styles.totalLabel}>Actions (7 days)</Text>
                                </View>
                            </View>
                            <Text style={styles.sectionHint}>Tap a person to see their contacts</Text>
                        </>
                    }
                    ListEmptyComponent={<Text style={styles.emptyText}>No team members yet</Text>}
                />
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: {
        paddingTop: 10,
        paddingLeft: 16,
        paddingRight: 24,
        paddingBottom: 10,
        backgroundColor: Colors.white,
        flexDirection: 'row',
        alignItems: 'center',
    },
    backBtn: { padding: 4, marginRight: 6 },
    title: { flex: 1, fontSize: normalize(22), fontWeight: '800', color: Colors.text },
    list: { padding: 16, paddingBottom: 60 },
    totalsRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
    totalCard: {
        width: '31.5%',
        backgroundColor: Colors.white,
        borderRadius: 14,
        paddingVertical: 14,
        paddingHorizontal: 8,
        alignItems: 'center',
        elevation: 2,
    },
    totalValue: { fontSize: normalize(20), fontWeight: '800' },
    totalLabel: { fontSize: 11, color: Colors.textLight, marginTop: 4, textAlign: 'center' },
    sectionHint: { fontSize: 12, color: Colors.textLight, marginBottom: 10, marginLeft: 4 },
    card: {
        backgroundColor: Colors.white,
        borderRadius: 16,
        padding: 16,
        marginBottom: 12,
        elevation: 2,
    },
    cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
    avatar: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: Colors.primary + '15',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    avatarText: { color: Colors.primary, fontWeight: '800', fontSize: 16 },
    memberName: { fontSize: 16, fontWeight: '700', color: Colors.text },
    memberRole: { fontSize: 11, color: Colors.textLight, marginTop: 2 },
    memberTotal: { fontSize: 20, fontWeight: '800', color: Colors.text },
    bar: {
        flexDirection: 'row',
        height: 10,
        borderRadius: 5,
        overflow: 'hidden',
        backgroundColor: Colors.border,
    },
    statusCounts: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
    statusCount: { flexDirection: 'row', alignItems: 'center', marginRight: 12, marginBottom: 4 },
    dot: { width: 8, height: 8, borderRadius: 4, marginRight: 5 },
    statusCountText: { fontSize: 12, color: Colors.text },
    metricsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        borderTopWidth: 1,
        borderTopColor: Colors.background,
        marginTop: 8,
        paddingTop: 10,
    },
    metric: { flexDirection: 'row', alignItems: 'center', marginRight: 16 },
    metricText: { fontSize: 12, color: Colors.textLight, marginLeft: 5 },
    offlineNote: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.warning + '18',
        padding: 10,
        borderRadius: 10,
        marginBottom: 12,
    },
    offlineNoteText: { color: Colors.text, fontSize: 12, marginLeft: 8, flex: 1 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    errorText: { color: Colors.textLight, textAlign: 'center', marginBottom: 16 },
    retryBtn: { backgroundColor: Colors.primary, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10 },
    retryText: { color: Colors.white, fontWeight: '700' },
    emptyText: { textAlign: 'center', marginTop: 40, color: Colors.textLight },
});

export default TeamPerformanceScreen;
