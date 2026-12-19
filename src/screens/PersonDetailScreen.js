import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import { SkeletonDetail } from '../components/Skeleton';
import AppConfirmModal from '../components/AppConfirmModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Feather';
import { callContact, smsContact, whatsappContact } from '../utils/contactActions';
import { followUpInfo, formatDateOnly, addDaysLocal, FOLLOW_UP_COLORS, FOLLOW_UP_PRESETS } from '../utils/dates';
import OutcomePicker from '../components/OutcomePicker';
import { CALL_STATUSES, MESSAGE_STATUSES, outcomeColor } from '../utils/contactStatus';
import { saveOffline, loadOffline, isOfflineError, savedAgo } from '../utils/offlineCache';
import { getOutbox, queueUpdate, personWithOutbox, isLocalId, discardOutboxItem } from '../utils/outbox';
import { appAlert } from '../components/AppAlert';

const TIMELINE_PREVIEW = 2;
const timelineTime = (item) => item.timestamp || item.createdAt || item.created_at;

const PersonDetailScreen = ({ route, navigation }) => {
    const { personId, entityId } = route.params;
    const [person, setPerson] = useState(null);
    const [loading, setLoading] = useState(true);
    const [currentUser, setCurrentUser] = useState(null);
    const [modalConfig, setModalConfig] = useState({ visible: false, title: '', message: '', onConfirm: () => { } });
    const [offlineSavedAt, setOfflineSavedAt] = useState(null);
    const [savingFollowUp, setSavingFollowUp] = useState(false);
    const [savingOutcome, setSavingOutcome] = useState(null); // 'call_status' | 'message_status'
    const [timelineOpen, setTimelineOpen] = useState(false);
    // Newest event at the top
    const timeline = React.useMemo(
        () => [...(person?.Timelines || [])].sort(
            (a, b) => new Date(timelineTime(b)).getTime() - new Date(timelineTime(a)).getTime()
        ),
        [person?.Timelines]
    );

    const fetchDetail = async () => {
        try {
            const userDataString = await AsyncStorage.getItem('user');
            if (userDataString) {
                setCurrentUser(JSON.parse(userDataString));
            }

            // Not on the server yet: show the copy saved on this phone
            if (isLocalId(personId)) {
                const local = personWithOutbox(null, personId, await getOutbox());
                if (local) {
                    setPerson(local);
                    return;
                }
                // Synced meanwhile: its new id is unknown here, go back to the list
                navigation.goBack();
                return;
            }
            let url = `/people/${personId}?_t=${Date.now()}`;
            // If superadmin, they might want to see deleted contact (e.g. for restore)
            if (!userDataString || !JSON.parse(userDataString).entity_id) {
                url += `&show_deleted=true`;
            }

            const response = await apiClient.get(url, {
                headers: entityId ? { 'X-Company-Context': entityId } : {}
            });
            setPerson(personWithOutbox(response.data, personId, await getOutbox()));
            setOfflineSavedAt(null);
            saveOffline(`person:${personId}`, response.data);
        } catch (error) {
            if (isOfflineError(error)) {
                const cached = await loadOffline(`person:${personId}`);
                if (cached) {
                    setPerson(personWithOutbox(cached.data, personId, await getOutbox()));
                    setOfflineSavedAt(cached.savedAt);
                    return;
                }
            }
            console.error('Fetch detail error:', error);
            setModalConfig({
                visible: true,
                title: 'Error',
                message: 'Could not fetch contact details',
                confirmText: 'OK',
                onConfirm: () => setModalConfig(prev => ({ ...prev, visible: false }))
            });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const unsubscribe = navigation.addListener('focus', () => {
            fetchDetail();
        });
        return unsubscribe;
    }, [navigation, personId]);

    // Saves fields now, or on this phone when offline (sent when back online)
    const saveField = async (changes) => {
        if (!isLocalId(personId)) {
            try {
                await apiClient.put(`/people/${personId}`, changes, {
                    headers: entityId ? { 'X-Company-Context': entityId } : {}
                });
                await fetchDetail();
                return;
            } catch (error) {
                if (!isOfflineError(error)) throw error;
            }
        }
        await queueUpdate(personId, changes);
        await fetchDetail();
    };

    // Sets (or clears, with null) the follow-up date straight from this screen
    const setFollowUp = async (date) => {
        setSavingFollowUp(true);
        try {
            await saveField({ follow_up_date: date });
        } catch (error) {
            appAlert('Error', error.response?.data?.message || 'Could not update the follow-up');
        } finally {
            setSavingFollowUp(false);
        }
    };

    // Saves the call or message status straight away (also logged in the timeline by the server)
    const setOutcome = async (field, value) => {
        setSavingOutcome(field);
        try {
            await saveField({ [field]: value || null });
        } catch (error) {
            appAlert('Error', error.response?.data?.message || 'Could not update the status');
        } finally {
            setSavingOutcome(null);
        }
    };

    const renderOutcome = (field, label, icon, options) => {
        const value = person?.[field];
        return (
            <View style={styles.outcomeBlock}>
                <View style={styles.outcomeHeader}>
                    <Icon name={icon} size={16} color={Colors.textLight} />
                    <Text style={styles.outcomeLabel}>{label}</Text>
                    <View style={[styles.outcomeBadge, { backgroundColor: outcomeColor(value) + '22' }]}>
                        <Text style={[styles.outcomeBadgeText, { color: outcomeColor(value) }]} numberOfLines={1}>
                            {value || 'Not set'}
                        </Text>
                    </View>
                </View>
                {canEdit && (
                    <OutcomePicker
                        options={options}
                        value={value || ''}
                        onChange={(v) => setOutcome(field, v)}
                        instant
                        saving={savingOutcome === field}
                        disabled={!!offlineSavedAt || (savingOutcome && savingOutcome !== field)}
                        placeholder={`Type the ${label.toLowerCase()}`}
                    />
                )}
            </View>
        );
    };

    const handleDelete = async () => {
        // Only on this phone so far: just drop it
        if (isLocalId(personId)) {
            setModalConfig({
                visible: true,
                title: 'Discard Contact',
                message: 'This contact was saved offline and is not synced yet. Discard it?',
                confirmText: 'Discard',
                type: 'danger',
                onCancel: () => setModalConfig(prev => ({ ...prev, visible: false })),
                onConfirm: async () => {
                    setModalConfig(prev => ({ ...prev, visible: false }));
                    await discardOutboxItem(personId);
                    navigation.goBack();
                }
            });
            return;
        }
        setModalConfig({
            visible: true,
            title: 'Delete Contact',
            message: 'Are you sure you want to delete this contact? It will be moved to archives.',
            confirmText: 'Delete',
            type: 'danger',
            onCancel: () => setModalConfig(prev => ({ ...prev, visible: false })),
            onConfirm: async () => {
                setModalConfig(prev => ({ ...prev, visible: false }));
                setLoading(true);
                try {
                    await apiClient.delete(`/people/${personId}`, {
                        headers: entityId ? { 'X-Company-Context': entityId } : {}
                    });
                    navigation.goBack();
                } catch (error) {
                    appAlert('Error', error.response?.data?.message || 'Failed to delete');
                    setLoading(false);
                }
            }
        });
    };

    const handleRestore = async () => {
        setModalConfig({
            visible: true,
            title: 'Restore Contact',
            message: 'Bring this contact back to active list?',
            confirmText: 'Restore',
            type: 'success',
            onCancel: () => setModalConfig(prev => ({ ...prev, visible: false })),
            onConfirm: async () => {
                setModalConfig(prev => ({ ...prev, visible: false }));
                setLoading(true);
                try {
                    await apiClient.post(`/people/${personId}/restore`, {}, {
                        headers: entityId ? { 'X-Company-Context': entityId } : {}
                    });
                    fetchDetail(); // Refresh
                } catch (error) {
                    appAlert('Error', error.response?.data?.message || 'Failed to restore');
                    setLoading(false);
                }
            }
        });
    };

    const renderTags = () => {
        let tags = person?.tags;
        if (typeof tags === 'string') {
            try {
                // Attempt to parse if it's a stringified array like "['tag1', 'tag2']" or "[]"
                const parsed = JSON.parse(tags.replace(/'/g, '"'));
                if (Array.isArray(parsed)) tags = parsed;
            } catch (e) {
                // Not a JSON string, keep as is
            }
        }

        if (Array.isArray(tags)) {
            const cleanTags = tags.filter(t => t && t !== '[]' && t !== '""');
            return cleanTags.length > 0 ? cleanTags.join(', ') : 'None';
        }
        return (tags && tags !== '[]') ? tags : 'None';
    };

    const formatDate = (dateString) => {
        if (!dateString) return 'N/A';
        const d = new Date(dateString);
        return isNaN(d.getTime()) ? 'N/A' : d.toLocaleString();
    };

    if (loading) {
        return (
            <View style={{ flex: 1, backgroundColor: Colors.background }}>
                <SkeletonDetail actions sections={4} />
            </View>
        );
    }

    const isSuperAdmin = !currentUser?.entity_id;
    const isAdmin = currentUser?.role === 'ADMIN';
    const isL1 = currentUser?.role === 'L1';
    const isL2 = currentUser?.role === 'L2';
    const isOwner = person?.assigned_to === currentUser?.id;

    let canEdit = false;
    if (isSuperAdmin || isAdmin || isL1) {
        canEdit = true;
    } else if (isL2) {
        canEdit = isOwner;
    }

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
                    <Icon name="chevron-left" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Contact Detail</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView contentContainerStyle={styles.content}>
                <View style={styles.profileHeader}>
                    <View style={styles.avatarLarge} />
                    <Text style={styles.name}>{person?.name}</Text>
                    <View style={[styles.statusBadge, { backgroundColor: person?.Status?.color + '20' }]}>
                        <Text style={[styles.statusText, { color: person?.Status?.color }]}>
                            {person?.Status?.name}
                        </Text>
                    </View>
                </View>

                {person?._pending && (
                    <View style={[styles.offlineNote, person._failed && { backgroundColor: Colors.danger + '15' }]}>
                        <Icon name={person._failed ? 'alert-triangle' : 'clock'} size={14} color={person._failed ? Colors.danger : Colors.warning} />
                        <Text style={[styles.offlineNoteText, person._failed && { color: Colors.danger }]}>
                            {person._failed
                                ? `Not synced: ${person._error || 'the server did not accept this change'}. See Profile > Sync.`
                                : 'Changes saved on this phone, waiting to sync'}
                        </Text>
                    </View>
                )}

                {offlineSavedAt && (
                    <View style={styles.offlineNote}>
                        <Icon name="wifi-off" size={14} color={Colors.warning} />
                        <Text style={styles.offlineNoteText}>Offline: showing the copy saved {savedAgo(offlineSavedAt)}</Text>
                    </View>
                )}

                <View style={styles.actionRow}>
                    <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#E0F2FE' }]} onPress={() => callContact(person)}>
                        <Icon name="phone" size={18} color="#0369A1" style={{ marginBottom: 4 }} />
                        <Text style={styles.actionBtnText}>Call</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#DCFCE7' }]} onPress={() => whatsappContact(person)}>
                        <Icon name="message-circle" size={18} color="#15803D" style={{ marginBottom: 4 }} />
                        <Text style={styles.actionBtnText}>WhatsApp</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#FEF3C7' }]} onPress={() => smsContact(person)}>
                        <Icon name="message-square" size={18} color="#B45309" style={{ marginBottom: 4 }} />
                        <Text style={styles.actionBtnText}>SMS</Text>
                    </TouchableOpacity>
                </View>

                {/* Timeline: newest first; the latest few, tap to see all */}
                <View style={styles.section}>
                    <TouchableOpacity
                        style={styles.timelineHeader}
                        onPress={() => setTimelineOpen(o => !o)}
                        disabled={timeline.length <= TIMELINE_PREVIEW}
                        activeOpacity={0.7}
                    >
                        <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Timeline</Text>
                        {timeline.length > 0 && (
                            <Text style={styles.timelineCount}>{timeline.length} {timeline.length === 1 ? 'event' : 'events'}</Text>
                        )}
                    </TouchableOpacity>
                    {timeline.length > 0 ? (
                        <View style={{ marginTop: 12 }}>
                            {(timelineOpen ? timeline : timeline.slice(0, TIMELINE_PREVIEW)).map((item, index, shown) => (
                                <View key={item.id} style={styles.timelineItem}>
                                    <View style={styles.timelineLine}>
                                        <View style={[styles.timelineDot, index === 0 && styles.timelineDotLatest]} />
                                        {index !== shown.length - 1 && <View style={styles.line} />}
                                    </View>
                                    <View style={styles.timelineContent}>
                                        <Text style={styles.timelineAction}>{item.action}</Text>
                                        <Text style={styles.timelineMeta}>
                                            {formatDate(timelineTime(item))} • By {item.User?.name || 'System'}
                                        </Text>
                                    </View>
                                </View>
                            ))}
                            {timeline.length > TIMELINE_PREVIEW && (
                                <TouchableOpacity style={styles.timelineToggle} onPress={() => setTimelineOpen(o => !o)}>
                                    <Text style={styles.timelineToggleText}>
                                        {timelineOpen ? 'Show less' : `View all ${timeline.length} events`}
                                    </Text>
                                    <Icon name={timelineOpen ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.primary} />
                                </TouchableOpacity>
                            )}
                        </View>
                    ) : (
                        <Text style={[styles.emptyText, { marginTop: 8 }]}>No timeline events recorded</Text>
                    )}
                </View>

                {!person?.is_deleted && (
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Follow-up</Text>
                        <View style={styles.infoCard}>
                            {(() => {
                                const info = followUpInfo(person?.follow_up_date);
                                return info ? (
                                    <View style={styles.followUpRow}>
                                        <Icon name="calendar" size={18} color={FOLLOW_UP_COLORS[info.tone]} />
                                        <View style={{ marginLeft: 10, flex: 1 }}>
                                            <Text style={[styles.followUpLabel, { color: FOLLOW_UP_COLORS[info.tone] }]}>{info.label}</Text>
                                            <Text style={styles.followUpDate}>{formatDateOnly(person.follow_up_date)}</Text>
                                        </View>
                                    </View>
                                ) : (
                                    <Text style={styles.emptyText}>No follow-up planned</Text>
                                );
                            })()}
                            {canEdit && (
                                <View style={styles.followUpChips}>
                                    {FOLLOW_UP_PRESETS.slice(0, 4).map(p => (
                                        <TouchableOpacity
                                            key={p.label}
                                            style={styles.followUpChip}
                                            disabled={savingFollowUp || !!offlineSavedAt}
                                            onPress={() => setFollowUp(addDaysLocal(p.days))}
                                        >
                                            <Text style={styles.followUpChipText}>{p.label}</Text>
                                        </TouchableOpacity>
                                    ))}
                                    {!!person?.follow_up_date && (
                                        <TouchableOpacity
                                            style={[styles.followUpChip, styles.followUpDone]}
                                            disabled={savingFollowUp || !!offlineSavedAt}
                                            onPress={() => setFollowUp(null)}
                                        >
                                            <Icon name="check" size={12} color={Colors.success} />
                                            <Text style={[styles.followUpChipText, { color: Colors.success, marginLeft: 4 }]}>Done</Text>
                                        </TouchableOpacity>
                                    )}
                                    {savingFollowUp && <ActivityIndicator size="small" color={Colors.primary} style={{ marginLeft: 6 }} />}
                                </View>
                            )}
                        </View>
                    </View>
                )}

                {!person?.is_deleted && (
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Call & Message Status</Text>
                        <View style={styles.infoCard}>
                            {renderOutcome('call_status', 'Call status', 'phone', CALL_STATUSES)}
                            <View style={styles.outcomeDivider} />
                            {renderOutcome('message_status', 'Message status', 'message-circle', MESSAGE_STATUSES)}
                        </View>
                    </View>
                )}

                {person?.is_deleted && (
                    <View style={styles.deleteWarning}>
                        <Icon name="alert-triangle" size={18} color={Colors.danger} />
                        <Text style={styles.deleteWarningText}>This contact is deleted</Text>
                    </View>
                )}

                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Information</Text>
                    <View style={styles.infoCard}>
                        <InfoItem label="ID" value={person?.text_id || person?.textId || 'N/A'} />
                        <InfoItem label="Mobile" value={person?.mobile || 'N/A'} />
                        <InfoItem label="Tags" value={renderTags()} />
                        <InfoItem label="Referred By" value={person?.referred_by || 'N/A'} />
                        <InfoItem label="Assigned To" value={person?.Assignee?.name || 'Unassigned'} />
                        <InfoItem label="Area" value={person?.area || 'N/A'} />
                        <InfoItem label="City" value={person?.city || 'N/A'} />
                        <InfoItem label="State" value={person?.state || 'N/A'} />
                        <InfoItem label="Country" value={person?.country || 'N/A'} />
                        <InfoItem label="Created At" value={formatDate(person?.created_at || person?.createdAt)} />
                        {person?.Creator?.name && <InfoItem label="Created By" value={person.Creator.name} />}
                        {person?.updated_at && <InfoItem label="Updated At" value={formatDate(person.updated_at || person.updatedAt)} />}
                        {person?.Updater?.name && <InfoItem label="Updated By" value={person.Updater.name} />}
                    </View>
                </View>

                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Notes</Text>
                    <View style={styles.infoCard}>
                        <Text style={person?.notes ? styles.notesText : styles.emptyText}>
                            {person?.notes || 'No notes added'}
                        </Text>
                    </View>
                </View>

            </ScrollView>

            {(!person?.is_deleted && canEdit) && (
                <View style={styles.bottomContainer}>
                    <View style={{ flexDirection: 'row' }}>
                        <TouchableOpacity
                            style={[styles.fixedEditBtn, { flex: 2, marginRight: 10 }]}
                            onPress={() => navigation.navigate('AddUpdatePerson', { person })}
                        >
                            <Icon name="edit-3" size={20} color={Colors.white} style={{ marginRight: 8 }} />
                            <Text style={styles.fixedEditBtnText}>Edit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.fixedEditBtn, { flex: 1, backgroundColor: Colors.border }]}
                            onPress={handleDelete}
                        >
                            <Icon name="trash-2" size={20} color={Colors.textLight} />
                        </TouchableOpacity>
                    </View>
                </View>
            )}

            {(person?.is_deleted && isSuperAdmin) && (
                <View style={styles.bottomContainer}>
                    <TouchableOpacity
                        style={[styles.fixedEditBtn, { backgroundColor: Colors.primary }]}
                        onPress={handleRestore}
                    >
                        <Icon name="refresh-cw" size={20} color={Colors.white} style={{ marginRight: 8 }} />
                        <Text style={styles.fixedEditBtnText}>Restore Contact</Text>
                    </TouchableOpacity>
                </View>
            )}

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

const InfoItem = ({ label, value }) => (
    <View style={styles.infoItem}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>{value}</Text>
    </View>
);

const styles = StyleSheet.create({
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
    headerTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: Colors.text,
    },
    editBtn: {
        color: Colors.primary,
        fontWeight: '700',
        fontSize: 16,
    },
    content: {
        padding: 24,
    },
    profileHeader: {
        alignItems: 'center',
        marginBottom: 32,
    },
    avatarLarge: {
        width: 100,
        height: 100,
        borderRadius: 50,
        backgroundColor: Colors.border,
        marginBottom: 16,
    },
    name: {
        fontSize: 24,
        fontWeight: '800',
        color: Colors.text,
        marginBottom: 8,
    },
    statusBadge: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 12,
    },
    statusText: {
        fontWeight: '700',
        fontSize: 14,
    },
    actionRow: {
        flexDirection: 'row',
        justifyContent: 'space-around',
        marginBottom: 32,
    },
    actionBtn: {
        width: '30%',
        padding: 14,
        borderRadius: 12,
        alignItems: 'center',
    },
    actionBtnText: {
        fontWeight: '700',
        color: Colors.text,
    },
    section: {
        marginBottom: 32,
    },
    sectionTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: Colors.text,
        marginBottom: 16,
    },
    infoCard: {
        backgroundColor: Colors.white,
        borderRadius: 16,
        padding: 16,
        elevation: 2,
    },
    infoItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: Colors.background,
    },
    infoLabel: {
        color: Colors.textLight,
        fontWeight: '500',
    },
    infoValue: {
        color: Colors.text,
        fontWeight: '600',
        flexShrink: 1,
        textAlign: 'right',
        marginLeft: 12,
    },
    notesText: {
        color: Colors.text,
        fontSize: 14,
        lineHeight: 20,
    },
    timelineItem: {
        flexDirection: 'row',
        minHeight: 60,
    },
    timelineLine: {
        alignItems: 'center',
        width: 30,
    },
    timelineDot: {
        width: 12,
        height: 12,
        borderRadius: 6,
        backgroundColor: Colors.primary,
        zIndex: 1,
    },
    timelineDotLatest: {
        backgroundColor: Colors.success,
    },
    timelineHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    timelineCount: { fontSize: 13, color: Colors.textLight, fontWeight: '600' },
    timelineToggle: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        paddingVertical: 10,
        marginTop: 4,
        borderRadius: 10,
        backgroundColor: Colors.primary + '10',
    },
    timelineToggleText: { fontSize: 14, fontWeight: '600', color: Colors.primary },
    line: {
        width: 2,
        flex: 1,
        backgroundColor: Colors.border,
        marginTop: -2,
    },
    timelineContent: {
        flex: 1,
        paddingBottom: 20,
        paddingLeft: 8,
    },
    timelineAction: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.text,
    },
    timelineMeta: {
        fontSize: 12,
        color: Colors.textLight,
        marginTop: 4,
    },
    loader: {
        flex: 1,
        justifyContent: 'center',
    },
    emptyText: {
        color: Colors.textLight,
        textAlign: 'center',
    },
    bottomContainer: {
        padding: 20,
        backgroundColor: Colors.white,
        borderTopWidth: 1,
        borderTopColor: Colors.border,
        elevation: 10,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -3 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
    },
    fixedEditBtn: {
        backgroundColor: Colors.primary,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 14,
        borderRadius: 12,
        elevation: 4,
    },
    fixedEditBtnText: {
        color: Colors.white,
        fontSize: 16,
        fontWeight: '700',
    },
    offlineNote: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.warning + '15',
        padding: 10,
        borderRadius: 10,
        marginBottom: 16,
    },
    offlineNoteText: {
        color: Colors.text,
        fontSize: 12,
        marginLeft: 8,
        flex: 1,
    },
    outcomeBlock: { paddingVertical: 4 },
    outcomeHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
    outcomeLabel: { fontSize: 14, fontWeight: '600', color: Colors.text, marginLeft: 8, flex: 1 },
    outcomeBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, maxWidth: '55%' },
    outcomeBadgeText: { fontSize: 12, fontWeight: '700' },
    outcomeDivider: { height: 1, backgroundColor: Colors.border, marginVertical: 14 },
    followUpRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    followUpLabel: {
        fontSize: 16,
        fontWeight: '700',
    },
    followUpDate: {
        fontSize: 12,
        color: Colors.textLight,
        marginTop: 2,
    },
    followUpChips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        marginTop: 12,
    },
    followUpChip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 16,
        backgroundColor: Colors.primary + '12',
        marginRight: 8,
        marginBottom: 8,
    },
    followUpDone: {
        backgroundColor: Colors.success + '15',
    },
    followUpChipText: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.primary,
    },
    deleteWarning: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.danger + '10',
        padding: 12,
        borderRadius: 12,
        marginBottom: 20,
    },
    deleteWarningText: {
        color: Colors.danger,
        fontWeight: '700',
        marginLeft: 8,
    },
});

export default PersonDetailScreen;
