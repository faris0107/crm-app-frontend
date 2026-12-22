import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, TextInput } from 'react-native';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import { SkeletonContactDetail } from '../components/Skeleton';
import AppConfirmModal from '../components/AppConfirmModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Feather';
import { callContact, whatsappContact } from '../utils/contactActions';
import { displayMobile } from '../utils/phone';
import { followUpInfo, formatDateOnly, addDaysLocal, FOLLOW_UP_COLORS, FOLLOW_UP_PRESETS, FOLLOW_UP_TIMES, formatTime } from '../utils/dates';
import { refreshReminders } from '../utils/reminders';
import OutcomePicker from '../components/OutcomePicker';
import { CALL_STATUSES, MESSAGE_STATUSES, outcomeColor } from '../utils/contactStatus';
import { saveOffline, loadOffline, isOfflineError, savedAgo } from '../utils/offlineCache';
import { getOutbox, queueUpdate, personWithOutbox, isLocalId, discardOutboxItem } from '../utils/outbox';
import { appAlert } from '../components/AppAlert';
import { subscribePersonChanges } from '../utils/personEvents';

const NOTE_MAX_LENGTH = 1000;
const NOTES_PREVIEW = 3;

const TIMELINE_PREVIEW = 2;
const UPDATE_TABS = [
    { key: 'status', label: 'Status', icon: 'flag' },
    { key: 'call', label: 'Call', icon: 'phone' },
    { key: 'message', label: 'Message', icon: 'message-circle' },
];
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
    const [statuses, setStatuses] = useState([]);
    const [updateTab, setUpdateTab] = useState('status');
    const [noteText, setNoteText] = useState('');
    const [addingNote, setAddingNote] = useState(false);
    const [deletingNoteId, setDeletingNoteId] = useState(null);
    const [notesOpen, setNotesOpen] = useState(false);
    const [customFields, setCustomFields] = useState([]);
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

    // Saved from elsewhere (e.g. the "How did the call go?" question): show it
    const fetchRef = React.useRef(fetchDetail);
    fetchRef.current = fetchDetail;
    useEffect(() => subscribePersonChanges((id) => {
        if (id === personId) fetchRef.current();
    }), [personId]);

    // Adds a note to the history (saved on this phone when offline, sent with the next sync)
    const addNote = async () => {
        const text = noteText.trim();
        if (!text) return;
        setAddingNote(true);
        try {
            let offline = isLocalId(personId);
            if (!offline) {
                try {
                    await apiClient.post(`/people/${personId}/notes`, { text }, {
                        headers: entityId ? { 'X-Company-Context': entityId } : {}
                    });
                } catch (error) {
                    if (!isOfflineError(error)) throw error;
                    offline = true;
                }
            }
            if (offline) await queueUpdate(personId, { notes: text });
            setNoteText('');
            await fetchDetail();
        } catch (error) {
            appAlert('Could not add note', error.response?.data?.message || 'Please try again.');
        } finally {
            setAddingNote(false);
        }
    };

    const deleteNote = (note) => appAlert('Delete note', 'Delete this note? This cannot be undone.', [
        { text: 'Cancel' },
        {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
                setDeletingNoteId(note.id);
                try {
                    await apiClient.delete(`/people/${personId}/notes/${note.id}`, {
                        headers: entityId ? { 'X-Company-Context': entityId } : {}
                    });
                    await fetchDetail();
                } catch (error) {
                    appAlert('Could not delete note', isOfflineError(error)
                        ? 'No internet connection. Try again when you are online.'
                        : error.response?.data?.message || 'Please try again.');
                } finally {
                    setDeletingNoteId(null);
                }
            },
        },
    ]);

    // The company's statuses, to change the status here (kept on the phone for offline use)
    useEffect(() => {
        const key = `statuses:${entityId || 'own'}`;
        apiClient.get('/statuses', { headers: entityId ? { 'X-Company-Context': entityId } : {} })
            .then(res => {
                setStatuses(res.data || []);
                saveOffline(key, res.data || []);
            })
            .catch(async (error) => {
                if (!isOfflineError(error)) return;
                const cached = await loadOffline(key);
                if (cached) setStatuses(cached.data || []);
            });
    }, [entityId]);

    // The company's own fields, to show their values here (kept on the phone for offline use)
    useEffect(() => {
        const key = `custom-fields:${entityId || 'own'}`;
        apiClient.get('/custom-fields', { headers: entityId ? { 'X-Company-Context': entityId } : {}, skipErrorScreen: true })
            .then(res => {
                setCustomFields(res.data || []);
                saveOffline(key, res.data || []);
            })
            .catch(async (error) => {
                if (!isOfflineError(error)) return;
                const cached = await loadOffline(key);
                if (cached) setCustomFields(cached.data || []);
            });
    }, [entityId]);

    // Saves fields now, or on this phone when offline (sent when back online)
    // display: how the change looks until synced (e.g. the new status' name and colour)
    const saveField = async (changes, display = {}) => {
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
        await queueUpdate(personId, changes, display);
        await fetchDetail();
    };

    const setStatus = async (status) => {
        setSavingOutcome('status_id');
        try {
            await saveField({ status_id: status.id }, { Status: { name: status.name, color: status.color } });
        } catch (error) {
            appAlert('Error', error.response?.data?.message || 'Could not update the status');
        } finally {
            setSavingOutcome(null);
        }
    };

    // Sets (or clears, with null) the follow-up date straight from this screen
    const setFollowUp = async (date) => {
        setSavingFollowUp(true);
        try {
            await saveField({ follow_up_date: date });
            refreshReminders();
        } catch (error) {
            appAlert('Error', error.response?.data?.message || 'Could not update the follow-up');
        } finally {
            setSavingFollowUp(false);
        }
    };

    // The time of the follow-up (for the phone reminder), or null to clear it
    const setFollowUpTime = async (time) => {
        setSavingFollowUp(true);
        try {
            await saveField({ follow_up_time: time });
            refreshReminders();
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
                <SkeletonContactDetail
                    header={(
                        <View style={styles.header}>
                            <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
                                <Icon name="chevron-left" size={24} color={Colors.primary} />
                            </TouchableOpacity>
                            <Text style={styles.headerTitle}>Contact Detail</Text>
                            <View style={{ width: 40 }} />
                        </View>
                    )}
                />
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

    // The history; a contact saved before the history existed (or only on this phone) has just one note
    const savedNotes = person?.PersonNotes || [];
    const waitingNote = person?._pending && person?.notes && !String(savedNotes[0]?.text || '').startsWith(person.notes)
        ? [{ text: person.notes, _legacy: true, _waiting: true }] : [];
    const notes = savedNotes.length
        ? [...waitingNote, ...savedNotes]
        : (person?.notes ? [{ text: person.notes, _legacy: true }] : []);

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
                {/* Name, ID and mobile, then Call / WhatsApp */}
                <View style={styles.topCard}>
                    <Text style={styles.name}>{person?.name}</Text>
                    <View style={styles.metaRow}>
                        {!!(person?.text_id || person?.textId) && (
                            <View style={styles.metaItem}>
                                <Icon name="hash" size={13} color={Colors.textLight} />
                                <Text style={styles.metaText}>{person?.text_id || person?.textId}</Text>
                            </View>
                        )}
                        <View style={styles.metaItem}>
                            <Icon name="smartphone" size={13} color={Colors.textLight} />
                            <Text style={styles.metaText}>{person?.mobile ? displayMobile(person.mobile) : 'No mobile'}</Text>
                        </View>
                    </View>
                    <View style={styles.actionRow}>
                        <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#E0F2FE' }]} onPress={() => callContact(person, { askResult: canEdit && !person?.is_deleted && !isLocalId(personId) })}>
                            <Icon name="phone" size={18} color="#0369A1" />
                            <Text style={[styles.actionBtnText, { color: '#0369A1' }]}>Call</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#DCFCE7' }]} onPress={() => whatsappContact(person)}>
                            <Icon name="message-circle" size={18} color="#15803D" />
                            <Text style={[styles.actionBtnText, { color: '#15803D' }]}>WhatsApp</Text>
                        </TouchableOpacity>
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


                {/* Status, call status and message status, one tab each */}
                {!person?.is_deleted && (
                    <View style={styles.section}>
                        <View style={styles.tabBar}>
                            {UPDATE_TABS.map(tab => {
                                const active = updateTab === tab.key;
                                const value = tab.key === 'status' ? person?.Status?.name
                                    : tab.key === 'call' ? person?.call_status : person?.message_status;
                                const color = tab.key === 'status' ? (person?.Status?.color || Colors.textLight) : outcomeColor(value);
                                return (
                                    <TouchableOpacity
                                        key={tab.key}
                                        style={[styles.tab, active && styles.tabActive]}
                                        onPress={() => setUpdateTab(tab.key)}
                                    >
                                        <View style={styles.tabLabelRow}>
                                            <Icon name={tab.icon} size={13} color={active ? Colors.primary : Colors.textLight} />
                                            <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
                                        </View>
                                        <Text style={[styles.tabValue, { color: value ? color : Colors.textLight }]} numberOfLines={1}>
                                            {value || 'Not set'}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                        <View style={[styles.infoCard, styles.tabPanel]}>
                            {updateTab === 'status' && (
                                <>
                                    <View style={styles.outcomeHeader}>
                                        <Icon name="flag" size={16} color={Colors.textLight} />
                                        <Text style={styles.outcomeLabel}>Status</Text>
                                        {savingOutcome === 'status_id' && <ActivityIndicator size="small" color={Colors.primary} />}
                                    </View>
                                    {canEdit ? (
                                        <View style={styles.statusChips}>
                                            {statuses.length === 0 && <Text style={styles.emptyText}>Loading statuses...</Text>}
                                            {statuses.map(s => {
                                                const active = person?.status_id === s.id;
                                                return (
                                                    <TouchableOpacity
                                                        key={s.id}
                                                        style={[styles.statusChip, { borderColor: s.color }, active && { backgroundColor: s.color }]}
                                                        onPress={() => !active && setStatus(s)}
                                                        disabled={!!savingOutcome || !!offlineSavedAt}
                                                    >
                                                        {active && <Icon name="check" size={12} color={Colors.white} style={{ marginRight: 4 }} />}
                                                        <Text style={[styles.statusChipText, { color: active ? Colors.white : s.color }]}>{s.name}</Text>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    ) : (
                                        <View style={[styles.statusBadge, { backgroundColor: (person?.Status?.color || Colors.border) + '20' }]}>
                                            <Text style={[styles.statusText, { color: person?.Status?.color || Colors.textLight }]}>
                                                {person?.Status?.name || 'No Status'}
                                            </Text>
                                        </View>
                                    )}
                                </>
                            )}
                            {updateTab === 'call' && renderOutcome('call_status', 'Call status', 'phone', CALL_STATUSES)}
                            {updateTab === 'message' && renderOutcome('message_status', 'Message status', 'message-circle', MESSAGE_STATUSES)}
                        </View>
                    </View>
                )}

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
                                            <Text style={styles.followUpDate}>
                                                {formatDateOnly(person.follow_up_date)}{person.follow_up_time ? ` · ${formatTime(person.follow_up_time)}` : ''}
                                            </Text>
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
                            {canEdit && !!person?.follow_up_date && (
                                <View style={[styles.followUpChips, { marginTop: 6 }]}>
                                    <Icon name="bell" size={14} color={Colors.textLight} style={{ marginRight: 6, alignSelf: 'center' }} />
                                    {FOLLOW_UP_TIMES.map(p => {
                                        const active = person.follow_up_time === p.value;
                                        return (
                                            <TouchableOpacity
                                                key={p.value}
                                                style={[styles.followUpChip, active && { backgroundColor: Colors.primary }]}
                                                disabled={savingFollowUp || !!offlineSavedAt}
                                                onPress={() => setFollowUpTime(active ? null : p.value)}
                                            >
                                                <Text style={[styles.followUpChipText, active && { color: Colors.white }]}>{formatTime(p.value)}</Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            )}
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
                        <InfoItem label="Assigned To" value={person?.Assignee?.name || 'Unassigned'} />
                        <InfoItem label="Lead Source" value={person?.LeadSource?.name || 'Not set'} />
                        <InfoItem label="Tags" value={renderTags()} />
                        <InfoItem label="Referred By" value={person?.referred_by || 'N/A'} />
                        <InfoItem
                            label="Location"
                            value={[person?.area, person?.city, person?.state, person?.country].filter(Boolean).join(', ') || 'N/A'}
                        />
                        <InfoItem
                            label="Created"
                            value={`${formatDate(person?.created_at || person?.createdAt)}${person?.Creator?.name ? `\nby ${person.Creator.name}` : ''}`}
                        />
                        {!!(person?.updated_at || person?.updatedAt) && (
                            <InfoItem
                                label="Updated"
                                value={`${formatDate(person.updated_at || person.updatedAt)}${person?.Updater?.name ? `\nby ${person.Updater.name}` : ''}`}
                                last
                            />
                        )}
                    </View>
                </View>

                {/* The company's own fields */}
                {customFields.length > 0 && (
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>More Details</Text>
                        <View style={styles.infoCard}>
                            {customFields.map((field, i) => {
                                const raw = person?.custom_fields?.[field.id];
                                const shown = raw === undefined || raw === null || raw === '' ? 'Not filled'
                                    : field.type === 'date' ? formatDateOnly(raw)
                                        : field.type === 'number' ? Number(raw).toLocaleString('en-IN')
                                            : String(raw);
                                return <InfoItem key={field.id} label={field.label} value={shown} last={i === customFields.length - 1} />;
                            })}
                        </View>
                    </View>
                )}

                {/* Notes history, newest first */}
                <View style={styles.section}>
                    <View style={styles.timelineHeader}>
                        <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Notes</Text>
                        {notes.length > 0 && (
                            <Text style={styles.timelineCount}>{notes.length} {notes.length === 1 ? 'note' : 'notes'}</Text>
                        )}
                    </View>
                    <View style={[styles.infoCard, { marginTop: 12 }]}>
                        {canEdit && !person?.is_deleted && (
                            <View style={styles.noteInputRow}>
                                <TextInput
                                    style={styles.noteInput}
                                    placeholder="Write a note..."
                                    placeholderTextColor={Colors.textLight}
                                    value={noteText}
                                    onChangeText={setNoteText}
                                    maxLength={NOTE_MAX_LENGTH}
                                    multiline
                                />
                                <TouchableOpacity
                                    style={[styles.noteAddBtn, (!noteText.trim() || addingNote) && { opacity: 0.5 }]}
                                    onPress={addNote}
                                    disabled={!noteText.trim() || addingNote}
                                    accessibilityLabel="Add note"
                                >
                                    {addingNote
                                        ? <ActivityIndicator size="small" color={Colors.white} />
                                        : <Icon name="send" size={18} color={Colors.white} />}
                                </TouchableOpacity>
                            </View>
                        )}
                        {notes.length === 0 && <Text style={styles.emptyText}>No notes added</Text>}
                        {(notesOpen ? notes : notes.slice(0, NOTES_PREVIEW)).map((note, index) => {
                            const mine = note.user_id && String(note.user_id) === String(currentUser?.id);
                            const canDelete = !!note.id && !note._legacy && (mine || isAdmin || isSuperAdmin);
                            return (
                                <View key={note.id || index} style={[styles.noteItem, index === 0 && { borderTopWidth: 0 }]}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.notesText}>{note.text}</Text>
                                        {note._waiting && <Text style={styles.noteMeta}>Waiting to sync</Text>}
                                        {!note._legacy && (
                                            <Text style={styles.noteMeta}>
                                                {formatDate(note.createdAt || note.created_at)} • {note.User?.name || 'Unknown'}
                                            </Text>
                                        )}
                                    </View>
                                    {canDelete && (
                                        deletingNoteId === note.id
                                            ? <ActivityIndicator size="small" color={Colors.danger} style={{ padding: 6 }} />
                                            : (
                                                <TouchableOpacity onPress={() => deleteNote(note)} style={{ padding: 6 }} accessibilityLabel="Delete note">
                                                    <Icon name="trash-2" size={15} color={Colors.textLight} />
                                                </TouchableOpacity>
                                            )
                                    )}
                                </View>
                            );
                        })}
                        {notes.length > NOTES_PREVIEW && (
                            <TouchableOpacity style={styles.timelineToggle} onPress={() => setNotesOpen(o => !o)}>
                                <Text style={styles.timelineToggleText}>
                                    {notesOpen ? 'Show less' : `View all ${notes.length} notes`}
                                </Text>
                                <Icon name={notesOpen ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.primary} />
                            </TouchableOpacity>
                        )}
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

const InfoItem = ({ label, value, last }) => (
    <View style={[styles.infoItem, last && { borderBottomWidth: 0 }]}>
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
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 120,
    },
    topCard: {
        backgroundColor: Colors.white,
        borderRadius: 16,
        padding: 16,
        marginBottom: 20,
        elevation: 2,
    },
    name: {
        fontSize: 22,
        fontWeight: '800',
        color: Colors.text,
    },
    metaRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        marginTop: 6,
    },
    metaItem: {
        flexDirection: 'row',
        alignItems: 'center',
        marginRight: 16,
        marginTop: 2,
    },
    metaText: {
        fontSize: 14,
        color: Colors.textLight,
        fontWeight: '600',
        marginLeft: 5,
    },
    tabBar: {
        flexDirection: 'row',
        backgroundColor: Colors.white,
        borderRadius: 14,
        padding: 4,
        marginBottom: 10,
        elevation: 1,
    },
    tab: {
        flex: 1,
        paddingVertical: 8,
        paddingHorizontal: 6,
        borderRadius: 10,
        alignItems: 'center',
    },
    tabActive: {
        backgroundColor: Colors.primary + '12',
    },
    tabLabelRow: { flexDirection: 'row', alignItems: 'center' },
    tabLabel: { fontSize: 13, fontWeight: '700', color: Colors.textLight, marginLeft: 5 },
    tabLabelActive: { color: Colors.primary },
    tabValue: { fontSize: 11, fontWeight: '600', marginTop: 3 },
    tabPanel: { minHeight: 90 },
    statusChips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 },
    statusChip: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1.5,
        borderRadius: 18,
        paddingHorizontal: 12,
        paddingVertical: 7,
        marginRight: 8,
        marginBottom: 8,
    },
    statusChipText: { fontSize: 13, fontWeight: '700' },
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
        marginTop: 14,
    },
    actionBtn: {
        flex: 1,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 11,
        borderRadius: 12,
        marginRight: 10,
    },
    actionBtnText: {
        fontWeight: '700',
        marginLeft: 8,
        fontSize: 15,
    },
    section: {
        marginBottom: 24,
    },
    sectionTitle: {
        fontSize: 17,
        fontWeight: '700',
        color: Colors.text,
        marginBottom: 12,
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
    noteInputRow: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 8 },
    noteInput: {
        flex: 1, minHeight: 44, maxHeight: 120, backgroundColor: Colors.background, borderRadius: 12,
        paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: Colors.text, textAlignVertical: 'top',
    },
    noteAddBtn: {
        width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.primary,
        alignItems: 'center', justifyContent: 'center', marginLeft: 8,
    },
    noteItem: {
        flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 10,
        borderTopWidth: 1, borderTopColor: Colors.border,
    },
    noteMeta: { fontSize: 12, color: Colors.textLight, marginTop: 4 },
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
