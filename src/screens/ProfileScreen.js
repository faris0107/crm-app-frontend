import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Colors } from '../theme/Colors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import AppConfirmModal from '../components/AppConfirmModal';
import CompanyPickerModal from '../components/CompanyPickerModal';
import { fetchMyCompanies, switchCompany } from '../api/session';
import { revokeSession } from '../api/client';
import { clearReminders, REMINDER_TIME_KEY, getReminderTime, setReminderTime } from '../utils/reminders';
import { formatTime } from '../utils/dates';

// Morning follow-up summary: off, or one of these times
const REMINDER_TIMES = ['off', '08:00', '09:00', '10:00'];
import { getOutbox, subscribeOutbox } from '../utils/outbox';
import { LANGUAGES, getLanguage, setLanguage } from '../i18n';

const ProfileScreen = ({ navigation }) => {
    const [user, setUser] = useState(null);
    const [modalConfig, setModalConfig] = useState({ visible: false, title: '', message: '', onConfirm: () => { } });

    const [companies, setCompanies] = useState([]);
    const [showCompanyPicker, setShowCompanyPicker] = useState(false);
    const [switchingEntityId, setSwitchingEntityId] = useState(undefined);

    // English / Tamil: redraw every screen in the new language, staying on Profile
    const [language, setLanguageState] = useState(getLanguage());
    const [reminderTime, setReminderTimeState] = useState(null);
    useEffect(() => { getReminderTime().then(setReminderTimeState); }, []);
    const changeReminderTime = (value) => {
        setReminderTimeState(value);
        setReminderTime(value);
    };
    const changeLanguage = async (code) => {
        if (code === language) return;
        await setLanguage(code);
        setLanguageState(code);
        navigation.reset({ index: 1, routes: [{ name: 'Dashboard' }, { name: 'Profile' }] });
    };

    // Offline contact changes not synced yet
    const [outboxCount, setOutboxCount] = useState(0);
    useEffect(() => {
        const refresh = async () => setOutboxCount((await getOutbox()).length);
        refresh();
        const unsubscribe = subscribeOutbox(refresh);
        const unfocus = navigation.addListener('focus', refresh);
        return () => { unsubscribe(); unfocus(); };
    }, [navigation]);

    useEffect(() => {
        (async () => {
            const data = await AsyncStorage.getItem('user');
            if (data) setUser(JSON.parse(data));
            setCompanies(await fetchMyCompanies());
        })();
    }, []);

    const handleSwitchCompany = async (company) => {
        setSwitchingEntityId(company.entity_id);
        try {
            await switchCompany(company.entity_id);
            setShowCompanyPicker(false);
            // Start fresh in the new company so no screen keeps the old company's data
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

    const handleLogout = async () => {
        // Changes saved offline and not yet sent would be lost on sign-out
        const waiting = (await getOutbox()).length;
        setModalConfig({
            visible: true,
            title: 'Logout',
            message: waiting
                ? `${waiting} contact change${waiting === 1 ? ' is' : 's are'} saved on this phone and not synced yet. Signing out deletes ${waiting === 1 ? 'it' : 'them'}. Connect to the internet and sync first.\n\nSign out anyway?`
                : 'Are you sure you want to sign out?',
            confirmText: 'Logout',
            type: 'danger',
            onCancel: () => setModalConfig(prev => ({ ...prev, visible: false })),
            onConfirm: async () => {
                setModalConfig(prev => ({ ...prev, visible: false }));
                await revokeSession();
                // Clear Secure KeyStore/Keychain
                await Keychain.resetGenericPassword({ service: 'accessToken' });
                await Keychain.resetGenericPassword({ service: 'refreshToken' });
                // Clear non-sensitive storage
                // The app language is a phone setting: keep it
                const [[, language], [, reminderTime]] = await AsyncStorage.multiGet(['appLanguage', REMINDER_TIME_KEY]);
                await clearReminders();
                await AsyncStorage.clear();
                if (language) await AsyncStorage.setItem('appLanguage', language);
                if (reminderTime) await AsyncStorage.setItem(REMINDER_TIME_KEY, reminderTime);
                navigation.replace('Login');
            }
        });
    };

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()}>
                    <Text style={styles.backBtn}>Back</Text>
                </TouchableOpacity>
                <Text style={styles.title}>Profile</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView contentContainerStyle={styles.content}>
                <View style={styles.profileCard}>
                    <View style={styles.avatar} />
                    <Text style={styles.name}>{user?.name}</Text>
                    {!!user?.login_id && <Text style={styles.email}>User ID: {user.login_id}</Text>}
                    <Text style={styles.email}>{user?.email}</Text>
                    <Text style={styles.workspaceName}>{user?.workspace}</Text>
                    <View style={styles.roleBadge}>
                        <Text style={styles.roleText}>{user?.role}</Text>
                    </View>
                </View>

                {companies.length > 1 && (
                    <TouchableOpacity
                        style={styles.actionBtn}
                        onPress={() => setShowCompanyPicker(true)}
                    >
                        <Text style={styles.actionBtnText}>Switch Company ({companies.length})</Text>
                    </TouchableOpacity>
                )}

                <View style={styles.languageRow}>
                    <Text style={styles.languageLabel}>Language</Text>
                    <View style={styles.languageOptions}>
                        {LANGUAGES.map(l => (
                            <TouchableOpacity
                                key={l.code}
                                style={[styles.languageChip, language === l.code && styles.languageChipActive]}
                                onPress={() => changeLanguage(l.code)}
                            >
                                <Text style={[styles.languageChipText, language === l.code && styles.languageChipTextActive]}>{l.label}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>

                <View style={styles.reminderBox}>
                    <Text style={styles.languageLabel}>Morning reminder</Text>
                    <Text style={styles.reminderHint}>A notification with your follow-ups for the day</Text>
                    <View style={[styles.languageOptions, { marginTop: 10, flexWrap: 'wrap' }]}>
                        {REMINDER_TIMES.map(v => (
                            <TouchableOpacity
                                key={v}
                                style={[styles.languageChip, reminderTime === v && styles.languageChipActive]}
                                onPress={() => changeReminderTime(v)}
                            >
                                <Text style={[styles.languageChipText, reminderTime === v && styles.languageChipTextActive]}>
                                    {v === 'off' ? 'Off' : formatTime(v)}
                                </Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>

                {outboxCount > 0 && (
                    <TouchableOpacity
                        style={[styles.actionBtn, { borderColor: Colors.warning }]}
                        onPress={() => navigation.navigate('SyncQueue')}
                    >
                        <Text style={[styles.actionBtnText, { color: Colors.warning }]}>Offline changes ({outboxCount})</Text>
                    </TouchableOpacity>
                )}

                <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => navigation.navigate('ChangePassword')}
                >
                    <Text style={styles.actionBtnText}>Change Password</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={styles.logoutBtn}
                    onPress={handleLogout}
                >
                    <Text style={styles.logoutText}>Logout</Text>
                </TouchableOpacity>

                {!user?.entity_id && (
                    <View style={styles.adminSection}>
                        <Text style={styles.adminTitle}>System Controls</Text>
                        <TouchableOpacity
                            style={styles.adminOption}
                            onPress={() => navigation.navigate('CompanyList')}
                        >
                            <Text style={styles.adminOptionText}>Manage Companies</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.adminOption}
                            onPress={() => navigation.navigate('ManageStatus')}
                        >
                            <Text style={styles.adminOptionText}>Manage Statuses</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.adminOption} onPress={() => navigation.navigate('ManageLeadSources')}>
                            <Text style={styles.adminOptionText}>Manage Lead Sources</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.adminOption} onPress={() => navigation.navigate('ManageCustomFields')}>
                            <Text style={styles.adminOptionText}>Manage Custom Fields</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.adminOption} onPress={() => navigation.navigate('ManageTemplates')}>
                            <Text style={styles.adminOptionText}>WhatsApp Templates</Text>
                        </TouchableOpacity>
                    </View>
                )}

                {user?.entity_id && user?.role === 'ADMIN' && (
                    <View style={styles.adminSection}>
                        <Text style={styles.adminTitle}>Admin Controls</Text>
                        <TouchableOpacity style={styles.adminOption} onPress={() => navigation.navigate('UserList')}>
                            <Text style={styles.adminOptionText}>Manage Users</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.adminOption} onPress={() => navigation.navigate('TeamPerformance')}>
                            <Text style={styles.adminOptionText}>Team Performance</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.adminOption}
                            onPress={() => navigation.navigate('ManageStatus')}
                        >
                            <Text style={styles.adminOptionText}>Manage Statuses</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.adminOption} onPress={() => navigation.navigate('ManageLeadSources')}>
                            <Text style={styles.adminOptionText}>Manage Lead Sources</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.adminOption} onPress={() => navigation.navigate('ManageCustomFields')}>
                            <Text style={styles.adminOptionText}>Manage Custom Fields</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.adminOption} onPress={() => navigation.navigate('ManageTemplates')}>
                            <Text style={styles.adminOptionText}>WhatsApp Templates</Text>
                        </TouchableOpacity>
                    </View>
                )}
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
    languageRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.white,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        paddingHorizontal: 16,
        paddingVertical: 10,
        marginBottom: 12,
    },
    languageLabel: { fontSize: 16, fontWeight: '600', color: Colors.text },
    reminderBox: {
        backgroundColor: Colors.white, borderRadius: 12, borderWidth: 1, borderColor: Colors.border,
        paddingHorizontal: 16, paddingVertical: 12, marginBottom: 12,
    },
    reminderHint: { fontSize: 12, color: Colors.textLight, marginTop: 2 },
    languageOptions: { flexDirection: 'row', gap: 8 },
    languageChip: {
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    languageChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    languageChipText: { fontSize: 14, fontWeight: '600', color: Colors.text },
    languageChipTextActive: { color: Colors.white },
    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    header: {
        paddingTop: 10,
        paddingHorizontal: 24,
        paddingBottom: 10,
        backgroundColor: Colors.white,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    backBtn: {
        color: Colors.primary,
        fontWeight: '600',
    },
    title: {
        fontSize: 18,
        fontWeight: '700',
        color: Colors.text,
    },
    content: {
        padding: 24,
    },
    profileCard: {
        backgroundColor: Colors.white,
        borderRadius: 24,
        padding: 32,
        alignItems: 'center',
        elevation: 4,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
        marginBottom: 32,
    },
    avatar: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: Colors.border,
        marginBottom: 16,
    },
    name: {
        fontSize: 22,
        fontWeight: '800',
        color: Colors.text,
    },
    email: {
        fontSize: 14,
        color: Colors.textLight,
        marginBottom: 4,
    },
    workspaceName: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.primary,
        marginBottom: 12,
    },
    roleBadge: {
        backgroundColor: Colors.indigo + '15',
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 8,
    },
    roleText: {
        color: Colors.indigo,
        fontWeight: '700',
        fontSize: 12,
    },
    logoutBtn: {
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.danger,
        padding: 16,
        borderRadius: 12,
        alignItems: 'center',
    },
    logoutText: {
        color: Colors.danger,
        fontWeight: '700',
        fontSize: 16,
    },
    actionBtn: {
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.primary,
        padding: 16,
        borderRadius: 12,
        alignItems: 'center',
        marginBottom: 16,
    },
    actionBtnText: {
        color: Colors.primary,
        fontWeight: '700',
        fontSize: 16,
    },
    adminSection: {
        marginTop: 40,
    },
    adminTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.text,
        marginBottom: 12,
    },
    adminOption: {
        backgroundColor: Colors.white,
        padding: 16,
        borderRadius: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    adminOptionText: {
        color: Colors.text,
        fontWeight: '600',
    },
});

export default ProfileScreen;
