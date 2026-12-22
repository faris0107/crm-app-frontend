import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, Alert } from 'react-native';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Feather';
import { normalize } from '../theme/Scaling';
import AppConfirmModal from '../components/AppConfirmModal';
import CompanyPickerModal from '../components/CompanyPickerModal';
import { SkeletonDashboard } from '../components/Skeleton';
import { fetchMyCompanies, switchCompany } from '../api/session';
import { todayLocal } from '../utils/dates';
import { saveOffline, loadOffline, isOfflineError } from '../utils/offlineCache';
import { refreshReminders } from '../utils/reminders';

const DashboardScreen = ({ navigation }) => {
    const [user, setUser] = useState(null);
    const [stats, setStats] = useState({ total: 0, assigned: 0, companies: 0, users: 0, followUps: 0 });
    const [recentPeople, setRecentPeople] = useState([]);
    const [refreshing, setRefreshing] = useState(false);
    const [activeCompany, setActiveCompany] = useState(null);
    const [modalConfig, setModalConfig] = useState({ visible: false, title: '', message: '', onConfirm: () => { } });
    const [companies, setCompanies] = useState([]);
    const [showCompanyPicker, setShowCompanyPicker] = useState(false);
    const [switchingEntityId, setSwitchingEntityId] = useState(undefined);
    // Skeleton until the first load finishes; later refreshes keep the numbers on screen
    const [firstLoad, setFirstLoad] = useState(true);

    const handleSwitchCompany = async (company) => {
        setSwitchingEntityId(company.entity_id);
        try {
            await switchCompany(company.entity_id);
            setShowCompanyPicker(false);
            // Reset the stack so no screen keeps the previous company's data
            navigation.reset({ index: 0, routes: [{ name: 'Dashboard' }] });
        } catch (error) {
            setShowCompanyPicker(false);
            setModalConfig({
                visible: true,
                title: 'Switch Company',
                message: error.response?.data?.message || 'Could not switch company. Please try again.',
                confirmText: 'OK',
                type: 'danger',
                onConfirm: () => setModalConfig(prev => ({ ...prev, visible: false }))
            });
        } finally {
            setSwitchingEntityId(undefined);
        }
    };

    const loadData = async () => {
        try {
            const userDataString = await AsyncStorage.getItem('user');
            if (!userDataString) return;
            const userData = JSON.parse(userDataString);
            setUser(userData);
            setCompanies(await fetchMyCompanies());

            const activeCompId = await AsyncStorage.getItem('activeCompanyId');
            const activeCompName = await AsyncStorage.getItem('activeCompanyName');

            if (activeCompId) {
                setActiveCompany({ id: activeCompId, name: activeCompName });
            } else {
                setActiveCompany(null);
            }

            const effectiveEntityId = activeCompId || userData.entity_id;

            if (!effectiveEntityId) {
                // Global Super Admin Stats
                const response = await apiClient.get('/companies/stats');
                setStats({
                    companies: response.data.companies,
                    users: response.data.users,
                    total: response.data.contacts
                });
            } else {
                // Particular Company Stats
                // Everyone sees all company contacts; "assigned" uses the server-side total
                // rather than counting only the first page of results
                // Follow-ups due (today + overdue): staff see their own, admins the whole company
                const ownFollowUps = userData.role === 'L1' || userData.role === 'L2';
                const followUpQuery = `/people?follow_up=due&today=${todayLocal()}&limit=1${ownFollowUps ? `&assigned_to=${userData.id}` : ''}`;
                const [peopleRes, assignedRes, usersRes, followUpRes] = await Promise.all([
                    apiClient.get('/people?limit=5'),
                    apiClient.get(`/people?assigned_to=${userData.id}&limit=1`),
                    // L2 don't have a team, so skip the users list for them
                    userData.role === 'L2' ? Promise.resolve({ data: [] }) : apiClient.get('/users?inactive=all'),
                    apiClient.get(followUpQuery).catch(() => ({ data: {} }))
                ]);

                const recent = peopleRes.data?.people || [];
                const allUsersList = usersRes.data || [];

                // Team = active members: an L1's own L2s; for admins and a super admin
                // viewing the company, everyone in the company (except themselves)
                const activeUsers = allUsersList.filter(u => u.active !== false && !u.is_deleted);
                let filteredTeam = [];
                if (userData.role === 'L1') {
                    filteredTeam = activeUsers.filter(u => u.parent_id === userData.id);
                } else if (userData.role !== 'L2') {
                    filteredTeam = activeUsers.filter(u => u.id !== userData.id);
                }

                const companyStats = {
                    total: peopleRes.data?.pagination?.total ?? recent.length,
                    assigned: assignedRes.data?.pagination?.total ?? 0,
                    users: filteredTeam.length,
                    followUps: followUpRes.data?.pagination?.total ?? 0
                };
                setStats(companyStats);

                // Top 5 most recent contacts (server returns newest first)
                setRecentPeople(recent.slice(0, 5));
                saveOffline('dashboard', { stats: companyStats, recent: recent.slice(0, 5) });
            }
        } catch (error) {
            if (isOfflineError(error)) {
                const cached = await loadOffline('dashboard');
                if (cached) {
                    setStats(cached.data.stats);
                    setRecentPeople(cached.data.recent || []);
                }
                return;
            }
            console.error('Fetch error:', error);
        } finally {
            setFirstLoad(false);
        }
    };

    useEffect(() => {
        const unsubscribe = navigation.addListener('focus', () => {
            loadData();
            // Also right after signing in or switching company
            refreshReminders();
        });
        return unsubscribe;
    }, [navigation]);

    const onRefresh = async () => {
        setRefreshing(true);
        await loadData();
        setRefreshing(false);
    };

    const StatCard = ({ title, value, color, icon, onPress, fullWidth }) => (
        <TouchableOpacity
            style={[styles.statCard, { borderLeftColor: color }, fullWidth && { width: '100%' }]}
            onPress={onPress}
            activeOpacity={0.7}
        >
            <View style={styles.statHeader}>
                <Text style={styles.statTitle}>{title}</Text>
                {icon && <Icon name={icon} size={14} color={color} />}
            </View>
            <Text style={[styles.statValue, { color }]}>{value}</Text>
        </TouchableOpacity>
    );

    const isSuperAdmin = !user?.entity_id;

    const handleExitCompanyView = async () => {
        await AsyncStorage.removeItem('activeCompanyId');
        await AsyncStorage.removeItem('activeCompanyName');
        loadData();
    };

    const displayWorkspace = activeCompany ? activeCompany.name : (user?.workspace || 'Global System');
    const isCompanyView = !!activeCompany || !!user?.entity_id;

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <View style={{ flex: 1 }}>
                    <Text style={styles.greeting} numberOfLines={1}>{displayWorkspace}</Text>
                    <Text style={styles.userName}>{user?.name || 'User'}</Text>
                    {companies.length > 1 && !activeCompany && (
                        <TouchableOpacity style={styles.exitContextBtn} onPress={() => setShowCompanyPicker(true)}>
                            <Icon name="repeat" size={10} color={Colors.primary} />
                            <Text style={[styles.exitContextText, { color: Colors.primary }]}>
                                Switch company ({companies.length})
                            </Text>
                        </TouchableOpacity>
                    )}
                    {activeCompany && (
                        <TouchableOpacity style={styles.exitContextBtn} onPress={handleExitCompanyView}>
                            <Icon name="log-out" size={10} color={Colors.danger} />
                            <Text style={styles.exitContextText}>Return to Global View</Text>
                        </TouchableOpacity>
                    )}
                </View>
                <TouchableOpacity
                    style={styles.profileButton}
                    onPress={() => navigation.navigate('Profile')}
                >
                    <View style={styles.avatarPlaceholder}>
                        <Icon name="user" size={24} color={Colors.textLight} />
                    </View>
                </TouchableOpacity>
            </View>

            <ScrollView
                contentContainerStyle={styles.content}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
            >
                {firstLoad ? <SkeletonDashboard /> : <>
                <View style={styles.statsRow}>
                    {!isCompanyView ? (
                        <>
                            <StatCard
                                title="Companies"
                                value={stats.companies}
                                color={Colors.primary}
                                icon="briefcase"
                                onPress={() => navigation.navigate('CompanyList')}
                            />
                            <StatCard
                                title="System Users"
                                value={stats.users}
                                color={Colors.indigo}
                                icon="users"
                                onPress={() => navigation.navigate('UserList')}
                            />
                        </>
                    ) : (
                        <>
                            {(user?.role === 'SUPERADMIN' || user?.role === 'ADMIN' || user?.role === 'L1' || isSuperAdmin) ? (
                                <>
                                    <StatCard
                                        title="Total Team"
                                        value={stats.users || 0}
                                        color={Colors.indigo}
                                        icon="users"
                                        onPress={() => navigation.navigate('UserList')}
                                    />
                                    <StatCard
                                        title="Total Contacts"
                                        value={stats.total || 0}
                                        color={Colors.primary}
                                        icon="phone"
                                        onPress={() => navigation.navigate('PeopleList')}
                                    />
                                </>
                            ) : (
                                <>
                                    <StatCard
                                        title="Total Contacts"
                                        value={stats.total}
                                        color={Colors.primary}
                                        icon="phone"
                                        onPress={() => navigation.navigate('PeopleList')}
                                    />
                                    <StatCard
                                        title="Assigned to Me"
                                        value={stats.assigned}
                                        color={Colors.indigo}
                                        icon="user"
                                        onPress={() => navigation.navigate('PeopleList', { filter: 'assigned' })}
                                    />
                                </>
                            )}
                        </>
                    )}
                </View>

                {isCompanyView && user?.role === 'L1' && (
                    <View style={styles.statsRow}>
                        <StatCard
                            title="Assigned to Me"
                            value={stats.assigned || 0}
                            color={Colors.success}
                            icon="user"
                            onPress={() => navigation.navigate('PeopleList', { filter: 'assigned' })}
                        />
                        <StatCard
                            title="My Follow-ups"
                            value={stats.followUps || 0}
                            color={stats.followUps ? Colors.danger : Colors.warning}
                            icon="calendar"
                            onPress={() => navigation.navigate('PeopleList', { filter: 'my_followups' })}
                        />
                    </View>
                )}

                {isCompanyView && user?.role !== 'L1' && (
                    <View style={styles.statsRow}>
                        <StatCard
                            title={user?.role === 'L2' ? 'My Follow-ups Due' : 'Follow-ups Due (today & overdue)'}
                            value={stats.followUps || 0}
                            color={stats.followUps ? Colors.danger : Colors.warning}
                            icon="calendar"
                            fullWidth
                            onPress={() => navigation.navigate('PeopleList', { filter: user?.role === 'L2' ? 'my_followups' : 'followups' })}
                        />
                    </View>
                )}

                {!isCompanyView && (
                    <View style={styles.statsRow}>
                        <StatCard
                            title="Global Contacts"
                            value={stats.total}
                            color={Colors.success}
                            icon="globe"
                            onPress={() => navigation.navigate('PeopleList')}
                        />
                        <View style={{ width: '48%' }} />
                    </View>
                )}

                <Text style={styles.sectionTitle}>Quick Actions</Text>
                <View style={styles.actionsGrid}>
                    {!isCompanyView ? (
                        <>
                            <TouchableOpacity
                                style={styles.actionCard}
                                onPress={() => navigation.navigate('CompanyList')}
                            >
                                <View style={[styles.actionIcon, { backgroundColor: '#DBEAFE' }]}>
                                    <Icon name="list" size={20} color={Colors.primary} />
                                </View>
                                <Text style={styles.actionText}>All Companies</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={styles.actionCard}
                                onPress={() => navigation.navigate('AddCompany')}
                            >
                                <View style={[styles.actionIcon, { backgroundColor: '#DCFCE7' }]}>
                                    <Icon name="plus-circle" size={20} color={Colors.success} />
                                </View>
                                <Text style={styles.actionText}>New Company</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={styles.actionCard}
                                onPress={() => navigation.navigate('PeopleList')}
                            >
                                <View style={[styles.actionIcon, { backgroundColor: '#FEF3C7' }]}>
                                    <Icon name="users" size={20} color="#D97706" />
                                </View>
                                <Text style={styles.actionText}>All Contacts</Text>
                            </TouchableOpacity>
                        </>
                    ) : (
                        <>
                            {(user?.role === 'SUPERADMIN' || user?.role === 'ADMIN' || user?.role === 'L1' || isSuperAdmin) ? (
                                <>
                                    <TouchableOpacity
                                        style={styles.actionCard}
                                        onPress={() => navigation.navigate('PeopleList')}
                                    >
                                        <View style={[styles.actionIcon, { backgroundColor: '#DBEAFE' }]}>
                                            <Icon name="book-open" size={20} color={Colors.primary} />
                                        </View>
                                        <Text style={styles.actionText}>All Contacts</Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={styles.actionCard}
                                        onPress={() => navigation.navigate('AddUpdatePerson')}
                                    >
                                        <View style={[styles.actionIcon, { backgroundColor: '#DCFCE7' }]}>
                                            <Icon name="plus" size={20} color={Colors.success} />
                                        </View>
                                        <Text style={styles.actionText}>New Contact</Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={styles.actionCard}
                                        onPress={() => navigation.navigate('UserList')}
                                    >
                                        <View style={[styles.actionIcon, { backgroundColor: '#E0E7FF' }]}>
                                            <Icon name="users" size={20} color={Colors.indigo} />
                                        </View>
                                        <Text style={styles.actionText}>Users</Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={styles.actionCard}
                                        onPress={() => navigation.navigate('TeamPerformance')}
                                    >
                                        <View style={[styles.actionIcon, { backgroundColor: '#FCE7F3' }]}>
                                            <Icon name="bar-chart-2" size={20} color="#DB2777" />
                                        </View>
                                        <Text style={styles.actionText}>Team Performance</Text>
                                    </TouchableOpacity>
                                </>
                            ) : (
                                <>
                                    <TouchableOpacity
                                        style={styles.actionCard}
                                        onPress={() => navigation.navigate('PeopleList')}
                                    >
                                        <View style={[styles.actionIcon, { backgroundColor: '#DBEAFE' }]}>
                                            <Icon name="book-open" size={20} color={Colors.primary} />
                                        </View>
                                        <Text style={styles.actionText}>All Contacts</Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={styles.actionCard}
                                        onPress={() => navigation.navigate('AddUpdatePerson')}
                                    >
                                        <View style={[styles.actionIcon, { backgroundColor: '#DCFCE7' }]}>
                                            <Icon name="plus" size={20} color={Colors.success} />
                                        </View>
                                        <Text style={styles.actionText}>New Contact</Text>
                                    </TouchableOpacity>
                                </>
                            )}
                        </>
                    )}
                    {isCompanyView && (
                        <TouchableOpacity style={styles.actionCard} onPress={() => navigation.navigate('Activity')}>
                            <View style={[styles.actionIcon, { backgroundColor: '#FEF3C7' }]}>
                                <Icon name="activity" size={20} color="#D97706" />
                            </View>
                            <Text style={styles.actionText}>{user?.role === 'L2' ? 'My Activity' : 'Daily Activity'}</Text>
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity style={styles.actionCard} onPress={() => navigation.navigate('Reports')}>
                        <View style={[styles.actionIcon, { backgroundColor: '#CCFBF1' }]}>
                            <Icon name="pie-chart" size={20} color="#0D9488" />
                        </View>
                        <Text style={styles.actionText}>Reports</Text>
                    </TouchableOpacity>
                </View>

                <Text style={styles.sectionTitle}>{!isCompanyView ? 'System Activity' : 'Recent Contacts'}</Text>
                <View style={styles.recentContainer}>
                    {recentPeople.length > 0 ? (
                        recentPeople.map(person => (
                            <TouchableOpacity
                                key={person.id}
                                style={styles.recentItem}
                                onPress={() => navigation.navigate('PersonDetail', { personId: person.id })}
                            >
                                <View style={styles.recentAvatar}>
                                    <Text style={styles.avatarTextShort}>{person.name.charAt(0).toUpperCase()}</Text>
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.recentName}>{person.name}</Text>
                                    <Text style={styles.recentMeta}>{person.text_id || person.textId}</Text>
                                </View>
                                <View style={[styles.miniBadge, { backgroundColor: person.Status?.color + '20' }]}>
                                    <Text style={[styles.miniBadgeText, { color: person.Status?.color }]}>{person.Status?.name}</Text>
                                </View>
                            </TouchableOpacity>
                        ))
                    ) : (
                        <Text style={styles.emptyText}>Pull to refresh latest updates</Text>
                    )}
                </View>
                </>}
            </ScrollView>

            <CompanyPickerModal
                visible={showCompanyPicker}
                companies={companies}
                currentEntityId={user?.entity_id}
                onSelect={handleSwitchCompany}
                onCancel={() => setShowCompanyPicker(false)}
                loadingEntityId={switchingEntityId}
                title="Switch company"
            />

            <AppConfirmModal
                visible={modalConfig.visible}
                title={modalConfig.title}
                message={modalConfig.message}
                confirmText={modalConfig.confirmText}
                type={modalConfig.type}
                onConfirm={modalConfig.onConfirm}
                onCancel={modalConfig.onCancel}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 24,
        paddingTop: 10,
        paddingBottom: 10,
        backgroundColor: Colors.white,
    },
    greeting: {
        fontSize: normalize(14),
        color: Colors.textLight,
        fontWeight: '600',
    },
    userName: {
        fontSize: normalize(22),
        fontWeight: '800',
        color: Colors.text,
    },
    avatarPlaceholder: {
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: Colors.border + '50',
        justifyContent: 'center',
        alignItems: 'center',
    },
    content: {
        padding: 24,
    },
    statsRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 16,
    },
    statCard: {
        backgroundColor: Colors.white,
        padding: 20,
        borderRadius: 16,
        width: '48%',
        borderLeftWidth: 4,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
    },
    statHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    statTitle: {
        fontSize: 11,
        fontWeight: '700',
        color: Colors.textLight,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    statValue: {
        fontSize: normalize(24),
        fontWeight: '800',
        marginTop: 4,
    },
    sectionTitle: {
        fontSize: normalize(16),
        fontWeight: '700',
        color: Colors.text,
        marginTop: 16,
        marginBottom: 16,
    },
    actionsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 12,
        marginBottom: 32,
    },
    actionCard: {
        backgroundColor: Colors.white,
        borderRadius: 16,
        padding: 16,
        width: '30%',
        alignItems: 'center',
        elevation: 2,
    },
    actionIcon: {
        width: 44,
        height: 44,
        borderRadius: 12,
        marginBottom: 8,
        justifyContent: 'center',
        alignItems: 'center',
    },
    actionText: {
        fontSize: 10,
        fontWeight: '700',
        color: Colors.text,
        textAlign: 'center',
    },
    recentContainer: {
        marginBottom: 20,
    },
    recentItem: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 16,
        backgroundColor: Colors.white,
        borderRadius: 16,
        marginBottom: 12,
        elevation: 2,
    },
    recentAvatar: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: Colors.primary + '15',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    avatarTextShort: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.primary,
    },
    recentName: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.text,
    },
    recentMeta: {
        fontSize: 12,
        color: Colors.textLight,
        marginTop: 2,
    },
    miniBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
    },
    miniBadgeText: {
        fontSize: 10,
        fontWeight: '700',
    },
    emptyText: {
        fontSize: 14,
        color: Colors.textLight,
        textAlign: 'center',
        marginTop: 20,
        fontStyle: 'italic',
    },
    exitContextBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 4,
    },
    exitContextText: {
        fontSize: 10,
        fontWeight: '700',
        color: Colors.danger,
        marginLeft: 4,
        textDecorationLine: 'underline',
    },
});

export default DashboardScreen;
