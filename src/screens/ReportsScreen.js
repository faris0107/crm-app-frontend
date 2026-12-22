import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import { todayLocal } from '../utils/dates';
import { saveOffline, loadOffline, isOfflineError, savedAgo } from '../utils/offlineCache';
import { Bone, SkeletonGroup } from '../components/Skeleton';

const formatNumber = (n) => Number(n || 0).toLocaleString('en-IN');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekLabel = (iso) => {
    const [, m, d] = String(iso).split('-').map(Number);
    return `${d} ${MONTHS[m - 1] || ''}`;
};

/** Horizontal bars: label, bar, number. One colour unless a row brings its own (status colours). */
const BarList = ({ rows, color = Colors.primary, empty }) => {
    const max = Math.max(1, ...rows.map(r => r.count));
    if (!rows.length) return <Text style={styles.empty}>{empty}</Text>;
    return rows.map((r, i) => (
        <View key={`${r.name}-${i}`} style={styles.barRow} accessible accessibilityLabel={`${r.name}: ${r.count}`}>
            <Text style={styles.barLabel} numberOfLines={1}>{r.name}</Text>
            <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${Math.max(2, (r.count / max) * 100)}%`, backgroundColor: r.color || color }]} />
            </View>
            <Text style={styles.barValue}>{formatNumber(r.count)}</Text>
        </View>
    ));
};

/** Columns for the last 8 weeks, oldest on the left */
const WeekColumns = ({ weeks }) => {
    const max = Math.max(1, ...weeks.map(w => w.count));
    return (
        <View style={styles.columns}>
            {weeks.map((w, i) => (
                <View key={w.week_start} style={styles.column} accessible accessibilityLabel={`Week of ${weekLabel(w.week_start)}: ${w.count}`}>
                    <Text style={styles.columnValue}>{w.count ? formatNumber(w.count) : ''}</Text>
                    <View style={styles.columnTrack}>
                        <View
                            style={[
                                styles.columnFill,
                                { height: `${w.count ? Math.max(3, (w.count / max) * 100) : 0}%` },
                                i === weeks.length - 1 && { backgroundColor: Colors.primary },
                            ]}
                        />
                    </View>
                    <Text style={styles.columnLabel} numberOfLines={1}>{i === weeks.length - 1 ? 'This wk' : weekLabel(w.week_start)}</Text>
                </View>
            ))}
        </View>
    );
};

const Card = ({ title, sub, children }) => (
    <View style={styles.card}>
        <Text style={styles.cardTitle}>{title}</Text>
        {!!sub && <Text style={styles.cardSub}>{sub}</Text>}
        <View style={{ marginTop: 14 }}>{children}</View>
    </View>
);

const ReportsSkeleton = () => (
    <SkeletonGroup style={{ padding: 16 }}>
        {[0, 1, 2].map(i => (
            <View key={i} style={styles.card}>
                <Bone width="45%" height={16} />
                <Bone width="65%" height={11} style={{ marginTop: 8 }} />
                {[0, 1, 2, 3].map(j => (
                    <View key={j} style={[styles.barRow, { marginTop: 14 }]}>
                        <Bone width="25%" height={12} />
                        <Bone width={`${55 - j * 10}%`} height={10} radius={5} style={{ marginLeft: 10 }} />
                    </View>
                ))}
            </View>
        ))}
    </SkeletonGroup>
);

const ReportsScreen = ({ navigation }) => {
    const [report, setReport] = useState(null);
    const [team, setTeam] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [offlineSavedAt, setOfflineSavedAt] = useState(null);
    const [error, setError] = useState(null);

    const load = useCallback(async () => {
        const [userStr, activeComp] = await Promise.all([AsyncStorage.getItem('user'), AsyncStorage.getItem('activeCompanyId')]);
        const user = userStr ? JSON.parse(userStr) : null;
        const inCompany = !!(user?.entity_id || (activeComp && activeComp !== 'null'));
        // Team numbers are for whoever leads people in a company (not L2)
        const wantTeam = inCompany && user?.role !== 'L2';
        try {
            const today = todayLocal();
            const [r, t] = await Promise.all([
                apiClient.get(`/people/report?today=${today}`),
                wantTeam ? apiClient.get(`/people/team-stats?today=${today}`).catch(() => null) : null,
            ]);
            const data = { report: r.data, team: t?.data || null };
            setReport(data.report);
            setTeam(data.team);
            setOfflineSavedAt(null);
            setError(null);
            saveOffline('reports', data);
        } catch (e) {
            if (isOfflineError(e)) {
                const cached = await loadOffline('reports');
                if (cached) {
                    setReport(cached.data.report);
                    setTeam(cached.data.team);
                    setOfflineSavedAt(cached.savedAt);
                    return;
                }
            }
            setError(e.response?.data?.message || 'Could not load reports');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const members = team
        ? [...(team.members || []), ...(team.unassigned?.total ? [{ ...team.unassigned, name: 'Unassigned' }] : [])]
            .filter(m => m.total > 0)
            .sort((a, b) => b.total - a.total)
            .map(m => ({ name: m.name, count: m.total }))
        : [];
    const weekTotal = (report?.perWeek || []).reduce((s, w) => s + w.count, 0);

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
                    <Icon name="chevron-left" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Reports</Text>
                <View style={{ width: 32 }} />
            </View>

            {loading ? <ReportsSkeleton /> : (
                <ScrollView
                    contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
                >
                    {offlineSavedAt && (
                        <View style={styles.offlineNote}>
                            <Icon name="wifi-off" size={14} color={Colors.warning} />
                            <Text style={styles.offlineText}>Offline: showing the numbers saved {savedAgo(offlineSavedAt)}</Text>
                        </View>
                    )}
                    {error && !report ? (
                        <View style={styles.card}>
                            <Text style={styles.empty}>{error}</Text>
                            <TouchableOpacity onPress={() => { setLoading(true); load(); }}>
                                <Text style={styles.retry}>Try again</Text>
                            </TouchableOpacity>
                        </View>
                    ) : report && (
                        <>
                            <View style={styles.hero}>
                                <Text style={styles.heroValue}>{formatNumber(report.total)}</Text>
                                <Text style={styles.heroLabel}>contacts in total</Text>
                            </View>

                            <Card title="Contacts by status">
                                <BarList rows={report.byStatus || []} empty="No contacts yet" />
                            </Card>

                            <Card title="New contacts per week" sub={`${formatNumber(weekTotal)} in the last 8 weeks`}>
                                <WeekColumns weeks={report.perWeek || []} />
                            </Card>

                            <Card title="By lead source">
                                <BarList rows={report.bySource || []} color={Colors.indigo || Colors.primary} empty="No contacts yet" />
                            </Card>

                            {members.length > 0 && (
                                <Card title="By team member" sub="Contacts assigned to each person">
                                    <BarList rows={members} color="#0D9488" empty="" />
                                </Card>
                            )}
                        </>
                    )}
                </ScrollView>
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
    hero: { backgroundColor: Colors.white, borderRadius: 16, padding: 20, marginBottom: 12, alignItems: 'center' },
    heroValue: { fontSize: 34, fontWeight: '800', color: Colors.text },
    heroLabel: { fontSize: 14, color: Colors.textLight, marginTop: 2 },
    card: { backgroundColor: Colors.white, borderRadius: 16, padding: 16, marginBottom: 12 },
    cardTitle: { fontSize: 16, fontWeight: '700', color: Colors.text },
    cardSub: { fontSize: 12, color: Colors.textLight, marginTop: 3 },
    barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
    barLabel: { width: '32%', fontSize: 13, color: Colors.text, paddingRight: 8 },
    barTrack: { flex: 1, height: 10, justifyContent: 'center' },
    barFill: { height: 10, borderTopRightRadius: 4, borderBottomRightRadius: 4 },
    barValue: { width: 56, textAlign: 'right', fontSize: 13, fontWeight: '700', color: Colors.text },
    columns: { flexDirection: 'row', alignItems: 'flex-end', height: 150 },
    column: { flex: 1, alignItems: 'center', marginHorizontal: 1 },
    columnValue: { fontSize: 11, fontWeight: '700', color: Colors.text, marginBottom: 3 },
    columnTrack: { height: 100, width: '62%', justifyContent: 'flex-end' },
    columnFill: { width: '100%', backgroundColor: Colors.primary + '80', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
    columnLabel: { fontSize: 10, color: Colors.textLight, marginTop: 5 },
    empty: { fontSize: 14, color: Colors.textLight, textAlign: 'center', paddingVertical: 8 },
    retry: { fontSize: 15, fontWeight: '700', color: Colors.primary, textAlign: 'center', marginTop: 8 },
    offlineNote: {
        flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.warning + '18',
        borderRadius: 10, padding: 10, marginBottom: 12, gap: 8,
    },
    offlineText: { fontSize: 13, color: Colors.warning, flex: 1 },
});

export default ReportsScreen;
