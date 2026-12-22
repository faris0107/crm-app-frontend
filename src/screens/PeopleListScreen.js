import React, { useEffect, useRef, useState } from 'react';
import { Modal, ActivityIndicator, View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, RefreshControl, ScrollView } from 'react-native';
import MIcon from 'react-native-vector-icons/MaterialCommunityIcons';
import Icon from 'react-native-vector-icons/Feather';
import DocumentPicker from 'react-native-document-picker';
import apiClient from '../api/client';
import { SkeletonList } from '../components/Skeleton';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Colors } from '../theme/Colors';
import { normalize } from '../theme/Scaling';
import { downloadApiFile, shareFile, XLSX_MIME } from '../api/download';
import { callContact } from '../utils/contactActions';
import { todayLocal, followUpInfo, FOLLOW_UP_COLORS, formatTime } from '../utils/dates';
import { saveOffline, loadOffline, isOfflineError, savedAgo } from '../utils/offlineCache';
import { getOutbox, queueUpdate, applyOutbox, subscribeOutbox, isLocalId } from '../utils/outbox';
import { subscribePersonChanges } from '../utils/personEvents';

// Adds changes saved offline to a page of contacts (new ones only on the first page)
const withOutbox = async (people, firstPage) => {
    const outbox = await getOutbox();
    if (!outbox.length) return people;
    const merged = applyOutbox(people, outbox);
    return firstPage ? merged : merged.filter(p => !isLocalId(p.id));
};
import { appAlert } from '../components/AppAlert';
import OutcomePicker from '../components/OutcomePicker';
import { CALL_STATUSES, MESSAGE_STATUSES, outcomeColor } from '../utils/contactStatus';

const HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 };
const PAGE_SIZE = 48;
const OFFLINE_KEY = 'contacts:default';

const FOLLOW_UP_FILTERS = [
    { key: null, label: 'Any date' },
    { key: 'due', label: 'Due now' },
    { key: 'today', label: 'Today' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'upcoming', label: 'Upcoming' },
];

const PeopleListScreen = ({ route, navigation }) => {
    const filterType = route?.params?.filter;
    const parentStaff = route?.params?.parentStaff;

    const [people, setPeople] = useState([]);
    const [total, setTotal] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [search, setSearch] = useState('');
    const [currentUser, setCurrentUser] = useState(null);
    const [activeCompanyId, setActiveCompanyId] = useState(null);
    const [companies, setCompanies] = useState([]);
    const [admins, setAdmins] = useState([]);
    const [l1Managers, setL1Managers] = useState([]);
    const [l2Supervisors, setL2Supervisors] = useState([]);
    const [selectedFilters, setSelectedFilters] = useState({
        companyId: null,
        adminId: null,
        l1Id: null,
        l2Id: null,
        statusId: null,
        assignment: filterType === 'assigned' || filterType === 'my_followups' ? 'me' : 'all',
        showDeleted: false,
        followUp: filterType === 'followups' || filterType === 'my_followups' ? 'due' : null,
        country: null,
        state: null,
        city: null,
        area: null,
        tag: null,
        leadSourceId: null, // a lead source's id, or 'none' for contacts without one
        custom: {}, // the company's choice fields: { [field id]: value }
    });
    const [leadSources, setLeadSources] = useState([]);
    const [choiceFields, setChoiceFields] = useState([]); // the company's "choice" fields, as filters
    const [showAddMenu, setShowAddMenu] = useState(false);
    const [showFilters, setShowFilters] = useState(filterType === 'followups' || filterType === 'my_followups');
    const [statuses, setStatuses] = useState([]);
    const [filterOptions, setFilterOptions] = useState({ countries: [], states: [], cities: [], areas: [], tags: [] });
    const [optionPicker, setOptionPicker] = useState(null); // 'country' | 'state' | 'city' | 'area' | 'tag'
    const [optionSearch, setOptionSearch] = useState('');
    const [offlineSavedAt, setOfflineSavedAt] = useState(null);

    // Pagination states
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [debouncedSearch, setDebouncedSearch] = useState('');

    // Excel
    const [showExcelModal, setShowExcelModal] = useState(false);
    const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [importJob, setImportJob] = useState(null);
    const [importAssignee, setImportAssignee] = useState(null);
    const pollTimer = useRef(null);

    // Selection + bulk assign
    const [selectedIds, setSelectedIds] = useState([]);
    const [showAssignModal, setShowAssignModal] = useState(null); // 'bulk' | 'import'
    const [assignableUsers, setAssignableUsers] = useState([]);
    const [assigning, setAssigning] = useState(false);
    const selectionMode = selectedIds.length > 0;

    const isGlobalSuper = !currentUser?.entity_id && !activeCompanyId;
    // Company the list belongs to, for actions that need one (assign, import, export)
    const actionCompanyId = currentUser?.entity_id || activeCompanyId || parentStaff?.entityId || selectedFilters.companyId || null;
    const companyHeader = !currentUser?.entity_id && actionCompanyId ? { 'X-Company-Context': actionCompanyId } : {};
    const role = currentUser?.role;
    const canManage = !!actionCompanyId && (role === 'ADMIN' || role === 'L1' || !currentUser?.entity_id);
    const canExport = !!currentUser && (role === 'ADMIN' || !currentUser.entity_id);
    const canBulkAssign = canManage && !selectedFilters.showDeleted;

    // --- Quick update (status / call status / message status) from the list ---
    const [quickEdit, setQuickEdit] = useState(null);   // the contact being updated
    const [quickSaving, setQuickSaving] = useState(null); // field being saved
    // L2 may only change contacts assigned to them (the server checks this too)
    const canQuickEdit = (item) => !selectedFilters.showDeleted &&
        (currentUser?.role !== 'L2' || String(item.assigned_to) === String(currentUser?.id));

    const saveQuick = async (field, value) => {
        const item = quickEdit;
        if (!item) return;
        setQuickSaving(field);
        try {
            let savedOffline = isLocalId(item.id);
            if (!savedOffline) {
                try {
                    await apiClient.put(`/people/${item.id}`, { [field]: value || null }, {
                        headers: item.entity_id ? { 'X-Company-Context': item.entity_id } : {}
                    });
                } catch (error) {
                    if (!isOfflineError(error)) throw error;
                    savedOffline = true;
                }
            }
            const patch = { [field]: value || null };
            if (field === 'status_id') {
                const s = statuses.find(st => st.id === value);
                patch.Status = s ? { name: s.name, color: s.color } : null;
            }
            if (savedOffline) {
                // No internet: kept on this phone and sent later
                await queueUpdate(item.id, { [field]: value || null }, patch.Status !== undefined ? { Status: patch.Status } : {});
                patch._pending = true;
            }
            const updated = { ...item, ...patch };
            setQuickEdit(updated);
            setPeople(prev => prev.map(p => (p.id === item.id ? { ...p, ...patch } : p)));
        } catch (error) {
            appAlert('Could not update', error.response?.data?.message || 'Please try again.');
        } finally {
            setQuickSaving(null);
        }
    };

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(search), 500);
        return () => clearTimeout(timer);
    }, [search]);

    useEffect(() => () => clearInterval(pollTimer.current), []);

    // After offline changes sync (or are saved), show the latest
    const fetchRef = useRef(null);
    useEffect(() => subscribeOutbox(() => fetchRef.current && fetchRef.current(1, true)), []);
    // A contact changed elsewhere (call result, detail page): show it here too
    useEffect(() => subscribePersonChanges((personId, changes, display) => {
        if (!personId) { fetchRef.current && fetchRef.current(1, true); return; }
        setPeople(prev => prev.map(p => (p.id === personId ? { ...p, ...changes, ...display } : p)));
    }), []);

    // Query string for the current filters; shared by the list and the Excel export
    const buildQuery = (userData, cleanActiveComp) => {
        const params = [];
        if (debouncedSearch) params.push(`search=${encodeURIComponent(debouncedSearch)}`);
        if (selectedFilters.statusId) params.push(`status_id=${selectedFilters.statusId}`);
        if (selectedFilters.showDeleted) params.push('show_deleted=true');
        if (selectedFilters.followUp) params.push(`follow_up=${selectedFilters.followUp}`);
        if (selectedFilters.country) params.push(`country=${encodeURIComponent(selectedFilters.country)}`);
        if (selectedFilters.state) params.push(`state=${encodeURIComponent(selectedFilters.state)}`);
        if (selectedFilters.city) params.push(`city=${encodeURIComponent(selectedFilters.city)}`);
        if (selectedFilters.area) params.push(`area=${encodeURIComponent(selectedFilters.area)}`);
        if (selectedFilters.tag) params.push(`tag=${encodeURIComponent(selectedFilters.tag)}`);
        if (selectedFilters.leadSourceId) params.push(`lead_source_id=${selectedFilters.leadSourceId}`);
        Object.entries(selectedFilters.custom || {}).forEach(([id, value]) => {
            if (value) params.push(`cf_${id}=${encodeURIComponent(value)}`);
        });
        params.push(`today=${todayLocal()}`);

        const globalSuper = !userData.entity_id && !cleanActiveComp;
        if (parentStaff) {
            params.push(`assigned_to=${parentStaff.id}`);
        } else if (selectedFilters.assignment === 'me' && userData.id) {
            params.push(`assigned_to=${userData.id}`);
        } else if (selectedFilters.assignment === 'unassigned') {
            params.push('assigned_to=null');
        } else if (globalSuper) {
            if (selectedFilters.l2Id) params.push(`assigned_to=${selectedFilters.l2Id}`);
            else if (selectedFilters.l1Id) params.push(`parent_l1=${selectedFilters.l1Id}`);
            else if (selectedFilters.adminId) params.push(`parent_admin=${selectedFilters.adminId}`);
        }
        return params;
    };

    const isDefaultView = () =>
        !debouncedSearch && !parentStaff && !selectedFilters.statusId && !selectedFilters.showDeleted &&
        !selectedFilters.followUp && !selectedFilters.country && !selectedFilters.state && !selectedFilters.city && !selectedFilters.area && !selectedFilters.tag &&
        !selectedFilters.leadSourceId && !Object.keys(selectedFilters.custom || {}).length && !selectedFilters.companyId && selectedFilters.assignment === 'all';

    const fetchPeople = async (pageNumber = 1, isRefreshing = false) => {
        if (pageNumber > 1) setLoadingMore(true);
        else if (!isRefreshing) setLoading(true);

        try {
            const [userDataString, activeCompString] = await Promise.all([
                AsyncStorage.getItem('user'),
                AsyncStorage.getItem('activeCompanyId')
            ]);
            if (!userDataString) return;

            const userData = JSON.parse(userDataString);
            setCurrentUser(userData);
            const cleanActiveComp = (activeCompString === 'null' || !activeCompString) ? null : activeCompString;
            setActiveCompanyId(cleanActiveComp);

            const params = [`page=${pageNumber}`, `limit=${PAGE_SIZE}`, ...buildQuery(userData, cleanActiveComp)];
            const headers = (selectedFilters.companyId || parentStaff?.entityId) ?
                { 'X-Company-Context': selectedFilters.companyId || parentStaff?.entityId } : {};

            try {
                const response = await apiClient.get(`/people?${params.join('&')}`, { headers });
                const rawData = response.data.people || [];
                const pagination = response.data.pagination || { hasMore: false };

                const shown = await withOutbox(rawData, pageNumber === 1);
                setPeople(prev => (pageNumber === 1 ? shown : [...prev, ...shown]));
                setTotal(pagination.total ?? null);
                setHasMore(pagination.hasMore);
                setPage(pageNumber);
                setOfflineSavedAt(null);

                if (pageNumber === 1 && isDefaultView()) {
                    saveOffline(OFFLINE_KEY, { people: rawData, total: pagination.total });
                }
            } catch (error) {
                if (pageNumber === 1 && isOfflineError(error)) {
                    const cached = await loadOffline(OFFLINE_KEY);
                    if (cached) {
                        setPeople(await withOutbox(cached.data.people || [], true));
                        setTotal(cached.data.total ?? null);
                        setOfflineSavedAt(cached.savedAt);
                    }
                }
                setHasMore(false); // Stop loading more on error to prevent loops
                if (!isOfflineError(error)) console.error('Fetch People Error:', error);
            }
        } finally {
            setLoading(false);
            setRefreshing(false);
            setLoadingMore(false);
        }
    };

    fetchRef.current = fetchPeople;

    useEffect(() => {
        const unsubscribe = navigation.addListener('focus', () => {
            // Re-fetch the first page to ensure list accuracy after returning from details/edit
            fetchPeople(1);
        });
        return unsubscribe;
    }, [navigation, selectedFilters, debouncedSearch]);

    useEffect(() => {
        setPage(1);
        setHasMore(true);
        setSelectedIds([]);
        fetchPeople(1);
    }, [parentStaff, selectedFilters, debouncedSearch, filterType]);

    useEffect(() => {
        if (selectedFilters.companyId) {
            apiClient.get(`/users?entity_id=${selectedFilters.companyId}&role=ADMIN&parent_id=null`)
                .then(res => setAdmins(res.data)).catch(() => {});
        } else {
            setAdmins([]);
            setL1Managers([]);
            setL2Supervisors([]);
        }
    }, [selectedFilters.companyId]);

    useEffect(() => {
        if (selectedFilters.adminId) {
            apiClient.get(`/users?parent_id=${selectedFilters.adminId}`)
                .then(res => setL1Managers(res.data)).catch(() => {});
        } else {
            setL1Managers([]);
            setL2Supervisors([]);
        }
    }, [selectedFilters.adminId]);

    useEffect(() => {
        if (selectedFilters.l1Id) {
            apiClient.get(`/users?parent_id=${selectedFilters.l1Id}`)
                .then(res => setL2Supervisors(res.data)).catch(() => {});
        } else {
            setL2Supervisors([]);
        }
    }, [selectedFilters.l1Id]);

    useEffect(() => {
        const fetchMetadata = async () => {
            try {
                const [sRes, userStr] = await Promise.all([
                    apiClient.get('/statuses'),
                    AsyncStorage.getItem('user')
                ]);
                setStatuses(sRes.data);

                if (userStr) {
                    const user = JSON.parse(userStr);
                    // Only sub-admins/super-admins should fetch companies
                    if (!user.entity_id) {
                        const cRes = await apiClient.get('/companies');
                        setCompanies(cRes.data);
                    }
                }
            } catch (error) {
                console.log('Metadata fetch partial fail (expected for some roles):', error.message);
            }
        };
        fetchMetadata();
    }, []);

    // City / area / tag choices for the company being viewed
    useEffect(() => {
        if (!showFilters) return;
        const headers = (selectedFilters.companyId || parentStaff?.entityId) ?
            { 'X-Company-Context': selectedFilters.companyId || parentStaff?.entityId } : {};
        apiClient.get('/people/filter-options', { headers })
            .then(res => setFilterOptions(res.data))
            .catch(() => {});
        apiClient.get('/lead-sources', { headers })
            .then(res => setLeadSources(res.data || []))
            .catch(() => setLeadSources([]));
        apiClient.get('/custom-fields', { headers, skipErrorScreen: true })
            .then(res => setChoiceFields((res.data || []).filter(cf => cf.type === 'choice' && cf.options?.length)))
            .catch(() => setChoiceFields([]));
    }, [showFilters, selectedFilters.companyId, parentStaff, activeCompanyId]);

    const onRefresh = () => {
        setRefreshing(true);
        setPage(1);
        setHasMore(true);
        fetchPeople(1, true);
    };

    const handleLoadMore = () => {
        if (!loadingMore && hasMore && !offlineSavedAt) {
            fetchPeople(page + 1);
        }
    };

    // ---------- Excel ----------
    const handleDownloadTemplate = async () => {
        setIsDownloadingTemplate(true);
        try {
            const fileName = `contacts_template_${Math.floor(Date.now() / 1000)}.xlsx`;
            const path = await downloadApiFile('/people/download-template', fileName, XLSX_MIME, companyHeader);
            appAlert('Download Complete', `Template saved to your Downloads folder as:\n${fileName}\n\nFill one contact per row, then use Upload Excel File.`, [
                { text: 'OK' },
                { text: 'Open / Share', onPress: () => shareFile(path, XLSX_MIME).catch(() => {}) },
            ]);
        } catch (error) {
            appAlert('Download failed', error.message || 'Could not complete the download.', error.path ? [
                { text: 'OK' },
                { text: 'Open / Share', onPress: () => shareFile(error.path, XLSX_MIME).catch(() => {}) },
            ] : undefined);
        } finally {
            setIsDownloadingTemplate(false);
        }
    };

    const handleExport = async () => {
        if (!currentUser) return;
        setIsExporting(true);
        try {
            const params = buildQuery(currentUser, activeCompanyId);
            const fileName = `contacts_${todayLocal()}_${Math.floor(Date.now() / 1000) % 100000}.xlsx`;
            const path = await downloadApiFile(`/people/export?${params.join('&')}`, fileName, XLSX_MIME, companyHeader);
            appAlert(
                'Export Complete',
                `${total ?? ''} contacts saved to Downloads as:\n${fileName}`,
                [
                    { text: 'OK' },
                    { text: 'Share', onPress: () => shareFile(path, XLSX_MIME).catch(() => {}) },
                ]
            );
        } catch (error) {
            appAlert('Export failed', error.message || 'Could not export contacts.');
        } finally {
            setIsExporting(false);
        }
    };

    const pollImportJob = (jobId) => {
        clearInterval(pollTimer.current);
        pollTimer.current = setInterval(async () => {
            try {
                const res = await apiClient.get(`/people/import-jobs/${jobId}`, { headers: companyHeader, skipErrorScreen: true });
                setImportJob(res.data);
                if (res.data.status !== 'running') {
                    clearInterval(pollTimer.current);
                    fetchPeople(1, true);
                    const skippedInfo = res.data.errors?.length
                        ? `\n\nSkipped rows (first ${Math.min(5, res.data.errors.length)}):\n` +
                          res.data.errors.slice(0, 5).map(e => `Row ${e.row}: ${e.error}`).join('\n')
                        : '';
                    appAlert(res.data.status === 'done' ? 'Import Complete' : 'Import Failed', `${res.data.message}${skippedInfo}`);
                }
            } catch (error) {
                if (error.response?.status === 404) {
                    clearInterval(pollTimer.current);
                    setImportJob(null);
                }
                // Network blips: keep polling
            }
        }, 1500);
    };

    const handleUploadExcel = async () => {
        let res;
        try {
            res = await DocumentPicker.pick({ type: [DocumentPicker.types.xlsx, DocumentPicker.types.xls] });
        } catch (err) {
            if (!DocumentPicker.isCancel(err)) appAlert('Error', 'Could not open the file.');
            return;
        }

        setImportJob({ status: 'uploading', processed: 0, total: 0, message: 'Uploading file...' });
        try {
            const formData = new FormData();
            formData.append('file', {
                uri: res[0].uri,
                type: res[0].type || XLSX_MIME,
                name: res[0].name || 'contacts.xlsx',
            });
            if (importAssignee) formData.append('assigned_to', importAssignee.id);

            const uploadRes = await apiClient.post('/people/bulk-upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data', ...companyHeader },
                timeout: 120000,
            });
            setImportJob(uploadRes.data.job || { status: 'running', processed: 0, total: 0, message: uploadRes.data.message });
            if (uploadRes.data.job_id) pollImportJob(uploadRes.data.job_id);
            else setImportJob(null);
        } catch (err) {
            setImportJob(null);
            appAlert('Import Error', err.response?.data?.message || err.message || 'Failed to upload contacts');
        }
    };

    // ---------- Selection + assignment ----------
    const loadAssignableUsers = async () => {
        try {
            const res = await apiClient.get('/users?role=L2', { headers: companyHeader });
            let users = res.data || [];
            if (role === 'L1') users = users.filter(u => u.parent_id === currentUser.id);
            // Company users may also take contacts themselves
            const me = currentUser?.entity_id ? [{ id: currentUser.id, name: `${currentUser.name} (Me)` }] : [];
            setAssignableUsers([...me, ...users.map(u => ({ id: u.id, name: u.name, sub: u.Parent?.name ? `L2 · under ${u.Parent.name}` : 'L2' }))]);
        } catch (e) {
            setAssignableUsers([]);
        }
    };

    const openAssignModal = (purpose) => {
        setShowAssignModal(purpose);
        loadAssignableUsers();
    };

    const toggleSelected = (id) => {
        setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
    };

    const handleBulkAssign = async (user) => {
        setAssigning(true);
        try {
            const res = await apiClient.post('/people/bulk-assign', {
                ids: selectedIds.slice(0, 500),
                assigned_to: user ? user.id : null,
            }, { headers: companyHeader });
            setShowAssignModal(null);
            setSelectedIds([]);
            fetchPeople(1, true);
            appAlert('Done', res.data.message || 'Contacts updated');
        } catch (error) {
            appAlert('Error', error.response?.data?.message || 'Could not assign contacts');
        } finally {
            setAssigning(false);
        }
    };

    const onPickAssignee = (user) => {
        if (showAssignModal === 'import') {
            setImportAssignee(user);
            setShowAssignModal(null);
            return;
        }
        const count = selectedIds.length;
        appAlert(
            user ? 'Assign contacts' : 'Unassign contacts',
            user ? `Assign ${count} contact${count === 1 ? '' : 's'} to ${user.name}?` : `Remove the assignee from ${count} contact${count === 1 ? '' : 's'}?`,
            [{ text: 'Cancel', style: 'cancel' }, { text: 'Yes', onPress: () => handleBulkAssign(user) }]
        );
    };

    // ---------- Rendering ----------
    const renderItem = ({ item }) => {
        const isAssigned = !!item.assigned_to;
        const assigneeName = item.Assignee?.name || 'Unassigned';
        const followUp = followUpInfo(item.follow_up_date);
        const selected = selectedIds.includes(item.id);

        return (
            <TouchableOpacity
                style={[styles.card, selected && styles.cardSelected]}
                onPress={() => (selectionMode
                    ? toggleSelected(item.id)
                    : navigation.navigate('PersonDetail', { personId: item.id, entityId: item.entity_id }))}
                onLongPress={() => canBulkAssign && toggleSelected(item.id)}
                delayLongPress={300}
            >
                <View style={styles.cardContent}>
                    {selectionMode && (
                        <Icon
                            name={selected ? 'check-circle' : 'circle'}
                            size={22}
                            color={selected ? Colors.primary : Colors.border}
                            style={{ marginRight: 12 }}
                        />
                    )}
                    <View style={styles.infoContainer}>
                        {/* Line 1: name, status on the right */}
                        <View style={styles.topRow}>
                            <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                            <TouchableOpacity
                                style={[styles.statusBadge, { backgroundColor: (item.Status?.color || Colors.border) + '20' }]}
                                onPress={() => (selectionMode ? toggleSelected(item.id) : canQuickEdit(item) && setQuickEdit(item))}
                                disabled={!selectionMode && !canQuickEdit(item)}
                                hitSlop={HIT_SLOP}
                                accessibilityLabel={`Update status of ${item.name}`}
                            >
                                <Text style={[styles.statusText, { color: item.Status?.color || Colors.textLight }]} numberOfLines={1}>
                                    {item.Status?.name || 'No Status'}
                                </Text>
                                {!selectionMode && canQuickEdit(item) && (
                                    <Icon name="chevron-down" size={16} color={item.Status?.color || Colors.textLight} style={{ marginLeft: 4 }} />
                                )}
                            </TouchableOpacity>
                        </View>
                        <View style={styles.bottomRow}>
                            <View style={{ flex: 1 }}>
                                {/* Line 2: ID and who it is assigned to */}
                                <View style={styles.metaRow}>
                                    {!!(item.text_id || item.textId) && (
                                        <Text style={styles.textId} numberOfLines={1}>ID: {item.text_id || item.textId}</Text>
                                    )}
                                    <Icon name="user" size={12} color={isAssigned ? Colors.primary : Colors.danger} />
                                    <Text style={[styles.assigneeText, { color: isAssigned ? Colors.primary : Colors.danger }]} numberOfLines={1}>
                                        {assigneeName}
                                    </Text>
                                </View>
                                {/* Line 3: small tags (sync, follow-up, call / message status, tags) */}
                                {(item._pending || followUp || !!item.call_status || !!item.message_status
                                    || (Array.isArray(item.tags) && item.tags.length > 0)) && (
                                    <View style={styles.chipRow}>
                                        {item._pending && (
                                            <View style={[styles.syncBadge, item._failed && styles.syncBadgeFailed]}>
                                                <Icon name={item._failed ? 'alert-triangle' : 'clock'} size={11} color={item._failed ? Colors.danger : Colors.warning} />
                                                <Text style={[styles.syncBadgeText, { color: item._failed ? Colors.danger : Colors.warning }]}>
                                                    {item._failed ? 'Not synced, needs attention' : 'Waiting to sync'}
                                                </Text>
                                            </View>
                                        )}
                                        {followUp && (
                                            <View style={[styles.followUpBadge, { backgroundColor: FOLLOW_UP_COLORS[followUp.tone] + '15' }]}>
                                                <Icon name="calendar" size={11} color={FOLLOW_UP_COLORS[followUp.tone]} />
                                                <Text style={[styles.followUpText, { color: FOLLOW_UP_COLORS[followUp.tone] }]}>
                                                    {followUp.label}{item.follow_up_time ? ' · ' : ''}{item.follow_up_time ? formatTime(item.follow_up_time) : ''}
                                                </Text>
                                            </View>
                                        )}
                                        {!!item.call_status && (
                                            <View style={[styles.outcomeChip, { backgroundColor: outcomeColor(item.call_status) + '18' }]}>
                                                <Icon name="phone" size={10} color={outcomeColor(item.call_status)} />
                                                <Text style={[styles.outcomeChipText, { color: outcomeColor(item.call_status) }]} numberOfLines={1}>{item.call_status}</Text>
                                            </View>
                                        )}
                                        {!!item.message_status && (
                                            <View style={[styles.outcomeChip, { backgroundColor: outcomeColor(item.message_status) + '18' }]}>
                                                <Icon name="message-circle" size={10} color={outcomeColor(item.message_status)} />
                                                <Text style={[styles.outcomeChipText, { color: outcomeColor(item.message_status) }]} numberOfLines={1}>{item.message_status}</Text>
                                            </View>
                                        )}
                                        {Array.isArray(item.tags) && item.tags.map((tag, idx) => (
                                            <View key={idx} style={styles.tagChip}>
                                                <Text style={styles.tagChipText}>{tag}</Text>
                                            </View>
                                        ))}
                                    </View>
                                )}
                            </View>
                            {/* Call button on the right of lines 2-3 */}
                            {!selectionMode && !!item.mobile && (
                                <TouchableOpacity
                                    style={styles.callBtn}
                                    onPress={() => callContact(item, { askResult: canQuickEdit(item) && !isLocalId(item.id) })}
                                    hitSlop={HIT_SLOP}
                                    accessibilityLabel={`Call ${item.name}`}
                                >
                                    <MIcon name="phone" size={20} color={Colors.white} />
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>
                </View>
            </TouchableOpacity>
        );
    };

    const getHeaderTitle = () => {
        if (parentStaff) return `${parentStaff.name}'s Contacts`;
        return isGlobalSuper ? 'Global Contacts' : 'Contacts';
    };

    const chip = (label, active, onPress, key) => (
        <TouchableOpacity key={key || label} style={[styles.filterChip, active && styles.filterChipActive]} onPress={onPress}>
            <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text>
        </TouchableOpacity>
    );

    // Filters behind the filter icon (the badge); assignment is always on screen
    const hiddenFilterCount = [selectedFilters.statusId, selectedFilters.followUp, selectedFilters.country, selectedFilters.state, selectedFilters.city, selectedFilters.area, selectedFilters.tag, selectedFilters.leadSourceId]
        .filter(Boolean).length + Object.values(selectedFilters.custom || {}).filter(Boolean).length;
    const activeFilterCount = hiddenFilterCount + (selectedFilters.assignment !== 'all' ? 1 : 0);

    const optionList = optionPicker === 'country' ? (filterOptions.countries || [])
        : optionPicker === 'state' ? (filterOptions.states || [])
        : optionPicker === 'city' ? filterOptions.cities
        : optionPicker === 'area' ? filterOptions.areas
            : optionPicker === 'tag' ? filterOptions.tags : [];
    const visibleOptions = optionList.filter(o => String(o).toLowerCase().includes(optionSearch.toLowerCase()));

    const importRunning = importJob && (importJob.status === 'uploading' || importJob.status === 'running');
    const importPct = importJob?.total ? Math.round((importJob.processed / importJob.total) * 100) : 0;

    return (
        <View style={styles.container}>
            {selectionMode ? (
                <View style={[styles.header, { backgroundColor: Colors.primary + '10' }]}>
                    <TouchableOpacity onPress={() => setSelectedIds([])} style={styles.backBtn} hitSlop={HIT_SLOP}>
                        <Icon name="x" size={24} color={Colors.text} />
                    </TouchableOpacity>
                    <Text style={styles.title} numberOfLines={1}>{selectedIds.length} selected</Text>
                    <View style={styles.headerActions}>
                        <TouchableOpacity
                            onPress={() => setSelectedIds(people.map(p => p.id).slice(0, 500))}
                            style={styles.headerIconBtn}
                            hitSlop={HIT_SLOP}
                        >
                            <Text style={styles.selectAllText}>All ({Math.min(people.length, 500)})</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => openAssignModal('bulk')}
                            style={styles.addButton}
                            hitSlop={HIT_SLOP}
                            accessibilityLabel="Assign selected contacts"
                        >
                            <Icon name="user-check" size={18} color={Colors.white} />
                        </TouchableOpacity>
                    </View>
                </View>
            ) : (
                <View style={styles.header}>
                    <TouchableOpacity
                        onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Dashboard'))}
                        style={styles.backBtn}
                        hitSlop={HIT_SLOP}
                    >
                        <Icon name="chevron-left" size={24} color={Colors.text} />
                    </TouchableOpacity>
                    <Text style={styles.title} numberOfLines={1}>{getHeaderTitle()}</Text>
                    <View style={styles.headerActions}>
                        {(canManage || canExport) && (
                            <TouchableOpacity
                                onPress={() => setShowExcelModal(true)}
                                style={styles.headerIconBtn}
                                hitSlop={HIT_SLOP}
                            >
                                <MIcon name="file-excel" size={24} color={importRunning ? Colors.warning : Colors.success} />
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity
                            onPress={() => setShowFilters(!showFilters)}
                            style={styles.headerIconBtn}
                            hitSlop={HIT_SLOP}
                        >
                            <Icon name="filter" size={22} color={showFilters || hiddenFilterCount ? Colors.primary : Colors.textLight} />
                            {hiddenFilterCount > 0 && (
                                <View style={styles.filterBadge}><Text style={styles.filterBadgeText}>{hiddenFilterCount}</Text></View>
                            )}
                        </TouchableOpacity>
                        {(!currentUser?.entity_id ? !!activeCompanyId : true) && (
                            <TouchableOpacity
                                onPress={() => setShowAddMenu(true)}
                                style={styles.addButton}
                                hitSlop={HIT_SLOP}
                                accessibilityLabel="Add new contact"
                            >
                                <Icon name="plus" size={20} color={Colors.white} />
                            </TouchableOpacity>
                        )}
                    </View>
                </View>
            )}

            <View style={styles.searchContainer}>
                <TextInput
                    style={styles.searchInput}
                    placeholder="Search name, ID or mobile..."
                    value={search}
                    onChangeText={setSearch}
                    placeholderTextColor={Colors.textLight}
                />
                <View style={styles.countRow}>
                    <Text style={styles.countText}>
                        {total !== null ? `${total.toLocaleString('en-IN')} contact${total === 1 ? '' : 's'}` : ' '}
                    </Text>
                    {canBulkAssign && !selectionMode && people.length > 0 && (
                        <Text style={styles.hintText}>Long-press to select</Text>
                    )}
                </View>
            </View>

            {/* Assignment: always on screen; the other filters open with the filter icon */}
            <View style={styles.assignmentBar}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                    {selectedFilters.showDeleted ? (
                        chip('Viewing Archive · tap to leave', true, () => setSelectedFilters(prev => ({ ...prev, showDeleted: false })))
                    ) : (
                        <>
                            {chip('All Contacts', selectedFilters.assignment === 'all', () => setSelectedFilters(prev => ({ ...prev, assignment: 'all' })))}
                            {chip('Assigned to Me', selectedFilters.assignment === 'me', () => setSelectedFilters(prev => ({ ...prev, assignment: 'me' })))}
                            {chip('Unassigned', selectedFilters.assignment === 'unassigned', () => setSelectedFilters(prev => ({ ...prev, assignment: 'unassigned' })))}
                        </>
                    )}
                </ScrollView>
            </View>

            {offlineSavedAt && (
                <View style={styles.offlineNote}>
                    <Icon name="wifi-off" size={14} color={Colors.warning} />
                    <Text style={styles.offlineNoteText}>Offline: showing the list saved {savedAgo(offlineSavedAt)}</Text>
                </View>
            )}

            {importRunning && (
                <TouchableOpacity style={styles.importBar} onPress={() => setShowExcelModal(true)}>
                    <Text style={styles.importBarText}>
                        {importJob.status === 'uploading' ? 'Uploading Excel file...' : `Importing contacts... ${importPct}%`}
                    </Text>
                    <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${importPct}%` }]} /></View>
                </TouchableOpacity>
            )}

            {showFilters && (
                <View style={styles.globalFilters}>
                    {/* Special Filter for Super Admin: Show Deleted */}
                    {isGlobalSuper && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                            <TouchableOpacity
                                style={[styles.filterChip, selectedFilters.showDeleted && { backgroundColor: Colors.danger, borderColor: Colors.danger }]}
                                onPress={() => setSelectedFilters(prev => ({ ...prev, showDeleted: !prev.showDeleted }))}
                            >
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <Icon name="trash-2" size={14} color={selectedFilters.showDeleted ? Colors.white : Colors.textLight} style={{ marginRight: 6 }} />
                                    <Text style={[styles.filterChipText, selectedFilters.showDeleted && { color: Colors.white }]}>
                                        {selectedFilters.showDeleted ? 'Viewing Archive' : 'View Deleted'}
                                    </Text>
                                </View>
                            </TouchableOpacity>
                    </ScrollView>
                    )}

                    {/* Follow-up */}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                        {FOLLOW_UP_FILTERS.map(f => chip(
                            f.key ? f.label : 'Any follow-up',
                            selectedFilters.followUp === f.key,
                            () => setSelectedFilters(prev => ({ ...prev, followUp: f.key })),
                            `fu-${f.key}`
                        ))}
                    </ScrollView>

                    {/* Status */}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                        {chip('All Status', !selectedFilters.statusId, () => setSelectedFilters(prev => ({ ...prev, statusId: null })))}
                        {statuses.map(s => (
                            <TouchableOpacity
                                key={s.id}
                                style={[styles.filterChip, selectedFilters.statusId === s.id && styles.filterChipActive]}
                                onPress={() => setSelectedFilters(prev => ({ ...prev, statusId: s.id }))}
                            >
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <View style={{ backgroundColor: s.color, width: 8, height: 8, borderRadius: 4, marginRight: 6 }} />
                                    <Text style={[styles.filterChipText, selectedFilters.statusId === s.id && styles.filterChipTextActive]}>{s.name}</Text>
                                </View>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>

                    {/* Lead source */}
                    {leadSources.length > 0 && (!isGlobalSuper || selectedFilters.companyId) && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                            {chip('Any source', !selectedFilters.leadSourceId, () => setSelectedFilters(prev => ({ ...prev, leadSourceId: null })), 'src-any')}
                            {leadSources.map(s => chip(s.name, selectedFilters.leadSourceId === s.id,
                                () => setSelectedFilters(prev => ({ ...prev, leadSourceId: s.id })), `src-${s.id}`))}
                            {chip('No source', selectedFilters.leadSourceId === 'none', () => setSelectedFilters(prev => ({ ...prev, leadSourceId: 'none' })), 'src-none')}
                        </ScrollView>
                    )}

                    {/* The company's choice fields (e.g. Course interested) */}
                    {(!isGlobalSuper || selectedFilters.companyId) && choiceFields.map(field => {
                        const current = selectedFilters.custom?.[field.id];
                        const setValue = (value) => setSelectedFilters(prev => {
                            const custom = { ...(prev.custom || {}) };
                            if (value) custom[field.id] = value; else delete custom[field.id];
                            return { ...prev, custom };
                        });
                        return (
                            <ScrollView key={field.id} horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                                {chip(`Any ${field.label}`, !current, () => setValue(null), `cf-any-${field.id}`)}
                                {field.options.map(option => chip(option, current === option, () => setValue(option), `cf-${field.id}-${option}`))}
                            </ScrollView>
                        );
                    })}

                    {/* Country / State / City / Area / Tag pickers */}
                    {!isGlobalSuper || selectedFilters.companyId ? (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                            {[
                                { key: 'country', label: 'Country', icon: 'globe' },
                                { key: 'state', label: 'State', icon: 'flag' },
                                { key: 'city', label: 'City', icon: 'map-pin' },
                                { key: 'area', label: 'Area', icon: 'map' },
                                { key: 'tag', label: 'Tag', icon: 'tag' },
                            ].map(f => {
                                const value = selectedFilters[f.key];
                                return (
                                    <TouchableOpacity
                                        key={f.key}
                                        style={[styles.filterChip, styles.pickerChip, value && styles.filterChipActive]}
                                        onPress={() => (value
                                            ? setSelectedFilters(prev => ({ ...prev, [f.key]: null }))
                                            : (setOptionSearch(''), setOptionPicker(f.key)))}
                                    >
                                        <Icon name={f.icon} size={12} color={value ? Colors.white : Colors.textLight} />
                                        <Text style={[styles.filterChipText, { marginLeft: 6 }, value && styles.filterChipTextActive]} numberOfLines={1}>
                                            {value ? `${value}` : `${f.label}`}
                                        </Text>
                                        <Icon name={value ? 'x' : 'chevron-down'} size={12} color={value ? Colors.white : Colors.textLight} style={{ marginLeft: 4 }} />
                                    </TouchableOpacity>
                                );
                            })}
                            {activeFilterCount > 0 && chip('Clear all', false, () => setSelectedFilters(prev => ({
                                ...prev, statusId: null, followUp: null, country: null, state: null, city: null, area: null, tag: null, leadSourceId: null, custom: {}, assignment: 'all'
                            })))}
                        </ScrollView>
                    ) : null}

                    {/* Hierarchy Filters (Only for Global Admins) */}
                    {!parentStaff && isGlobalSuper && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                            {chip('All Companies', !selectedFilters.companyId, () => setSelectedFilters(prev => ({ ...prev, companyId: null, adminId: null, l1Id: null, l2Id: null, country: null, state: null, city: null, area: null, tag: null, leadSourceId: null, custom: {} })))}
                            {companies.map(c => chip(c.name, selectedFilters.companyId === c.id,
                                () => setSelectedFilters(prev => ({ ...prev, companyId: c.id, adminId: null, l1Id: null, l2Id: null, country: null, state: null, city: null, area: null, tag: null, leadSourceId: null, custom: {} })), c.id))}
                        </ScrollView>
                    )}

                    {selectedFilters.companyId && admins.length > 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                            {chip('All Admins', !selectedFilters.adminId, () => setSelectedFilters(prev => ({ ...prev, adminId: null, l1Id: null, l2Id: null })))}
                            {admins.map(a => chip(a.name, selectedFilters.adminId === a.id,
                                () => setSelectedFilters(prev => ({ ...prev, adminId: a.id, l1Id: null, l2Id: null })), a.id))}
                        </ScrollView>
                    )}

                    {selectedFilters.adminId && l1Managers.length > 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                            {chip('All L1', !selectedFilters.l1Id, () => setSelectedFilters(prev => ({ ...prev, l1Id: null, l2Id: null })))}
                            {l1Managers.map(l1 => chip(l1.name, selectedFilters.l1Id === l1.id,
                                () => setSelectedFilters(prev => ({ ...prev, l1Id: l1.id, l2Id: null })), l1.id))}
                        </ScrollView>
                    )}

                    {selectedFilters.l1Id && l2Supervisors.length > 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
                            {chip('All L2', !selectedFilters.l2Id, () => setSelectedFilters(prev => ({ ...prev, l2Id: null })))}
                            {l2Supervisors.map(l2 => chip(l2.name, selectedFilters.l2Id === l2.id,
                                () => setSelectedFilters(prev => ({ ...prev, l2Id: l2.id })), l2.id))}
                        </ScrollView>
                    )}
                </View>
            )}

            {loading && page === 1 ? (
                <SkeletonList variant="contact" count={6} />
            ) : (
                <FlatList
                    data={people}
                    renderItem={renderItem}
                    extraData={selectedIds}
                    keyExtractor={item => item.id.toString()}
                    contentContainerStyle={styles.listContent}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
                    onEndReached={handleLoadMore}
                    onEndReachedThreshold={0.5}
                    ListFooterComponent={
                        loadingMore ? (
                            <ActivityIndicator style={{ marginVertical: 20 }} color={Colors.primary} />
                        ) : null
                    }
                    ListEmptyComponent={
                        <Text style={styles.emptyText}>
                            {loading ? 'Loading...' : (offlineSavedAt === null && activeFilterCount === 0 && !debouncedSearch
                                ? 'No contacts found' : 'No contacts match these filters')}
                        </Text>
                    }
                />
            )}

            {/* Quick update: status, call status, message status */}
            <Modal visible={!!quickEdit} transparent animationType="slide" onRequestClose={() => setQuickEdit(null)}>
                <View style={styles.modalOverlay}>
                    <View style={[styles.excelModalContent, { maxHeight: '85%' }]}>
                        <View style={styles.modalHeader}>
                            <View style={{ flex: 1, marginRight: 12 }}>
                                <Text style={styles.modalTitle} numberOfLines={1}>{quickEdit?.name}</Text>
                                <Text style={styles.quickSub}>Changes save as soon as you tap</Text>
                            </View>
                            <TouchableOpacity onPress={() => setQuickEdit(null)}>
                                <Icon name="x" size={24} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                            <View style={styles.quickHeadRow}>
                                <Icon name="flag" size={15} color={Colors.textLight} />
                                <Text style={styles.quickHead}>Status</Text>
                                {quickSaving === 'status_id' && <ActivityIndicator size="small" color={Colors.primary} />}
                            </View>
                            <View style={styles.quickChips}>
                                {statuses.map(s => {
                                    const active = quickEdit?.status_id === s.id;
                                    return (
                                        <TouchableOpacity
                                            key={s.id}
                                            style={[styles.quickStatusChip, { borderColor: s.color }, active && { backgroundColor: s.color }]}
                                            onPress={() => !active && saveQuick('status_id', s.id)}
                                            disabled={!!quickSaving}
                                        >
                                            {active && <Icon name="check" size={12} color={Colors.white} style={{ marginRight: 4 }} />}
                                            <Text style={[styles.quickStatusText, { color: active ? Colors.white : s.color }]}>{s.name}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>

                            <View style={styles.quickHeadRow}>
                                <Icon name="phone" size={15} color={Colors.textLight} />
                                <Text style={styles.quickHead}>Call Status</Text>
                            </View>
                            <OutcomePicker
                                options={CALL_STATUSES}
                                value={quickEdit?.call_status || ''}
                                onChange={(v) => saveQuick('call_status', v)}
                                instant
                                saving={quickSaving === 'call_status'}
                                disabled={!!quickSaving && quickSaving !== 'call_status'}
                                placeholder="Type the call status"
                            />

                            <View style={styles.quickHeadRow}>
                                <Icon name="message-circle" size={15} color={Colors.textLight} />
                                <Text style={styles.quickHead}>Message Status</Text>
                            </View>
                            <OutcomePicker
                                options={MESSAGE_STATUSES}
                                value={quickEdit?.message_status || ''}
                                onChange={(v) => saveQuick('message_status', v)}
                                instant
                                saving={quickSaving === 'message_status'}
                                disabled={!!quickSaving && quickSaving !== 'message_status'}
                                placeholder="Type the message status"
                            />

                            <TouchableOpacity style={styles.quickDone} onPress={() => setQuickEdit(null)}>
                                <Text style={styles.quickDoneText}>Done</Text>
                            </TouchableOpacity>
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            {/* City / Area / Tag picker */}
            <Modal visible={!!optionPicker} transparent animationType="slide" onRequestClose={() => setOptionPicker(null)}>
                <View style={styles.modalOverlay}>
                    <View style={[styles.excelModalContent, { maxHeight: '75%' }]}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>
                                {{ country: 'Filter by Country', state: 'Filter by State', city: 'Filter by City', area: 'Filter by Area' }[optionPicker] || 'Filter by Tag'}
                            </Text>
                            <TouchableOpacity onPress={() => setOptionPicker(null)}>
                                <Icon name="x" size={24} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        <TextInput
                            style={[styles.searchInput, { marginBottom: 12 }]}
                            placeholder="Search..."
                            value={optionSearch}
                            onChangeText={setOptionSearch}
                            placeholderTextColor={Colors.textLight}
                        />
                        <FlatList
                            data={visibleOptions}
                            keyExtractor={(o) => String(o)}
                            keyboardShouldPersistTaps="handled"
                            renderItem={({ item: option }) => (
                                <TouchableOpacity
                                    style={styles.optionRow}
                                    onPress={() => {
                                        setSelectedFilters(prev => ({ ...prev, [optionPicker]: option }));
                                        setOptionPicker(null);
                                    }}
                                >
                                    <Text style={styles.optionText}>{option}</Text>
                                </TouchableOpacity>
                            )}
                            ListEmptyComponent={<Text style={styles.emptyText}>No values yet. Add them on contacts first.</Text>}
                        />
                    </View>
                </View>
            </Modal>

            {/* Choose an assignee (bulk assign or import) */}
            <Modal visible={!!showAssignModal} transparent animationType="slide" onRequestClose={() => setShowAssignModal(null)}>
                <View style={styles.modalOverlay}>
                    <View style={[styles.excelModalContent, { maxHeight: '75%' }]}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>
                                {showAssignModal === 'import' ? 'Assign imported contacts to' : `Assign ${selectedIds.length} contact${selectedIds.length === 1 ? '' : 's'}`}
                            </Text>
                            <TouchableOpacity onPress={() => setShowAssignModal(null)}>
                                <Icon name="x" size={24} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        {assigning ? <ActivityIndicator color={Colors.primary} style={{ marginVertical: 30 }} /> : (
                            <FlatList
                                data={[{ id: null, name: showAssignModal === 'import' ? 'Nobody (leave unassigned)' : 'Unassigned', sub: 'No owner' }, ...assignableUsers]}
                                keyExtractor={(u) => String(u.id)}
                                renderItem={({ item: u }) => (
                                    <TouchableOpacity style={styles.optionRow} onPress={() => onPickAssignee(u.id ? u : null)}>
                                        <Icon name={u.id ? 'user' : 'user-x'} size={18} color={u.id ? Colors.primary : Colors.textLight} />
                                        <View style={{ marginLeft: 12, flex: 1 }}>
                                            <Text style={styles.optionText}>{u.name}</Text>
                                            {!!u.sub && <Text style={styles.modalBtnSub}>{u.sub}</Text>}
                                        </View>
                                        {showAssignModal === 'import' && (importAssignee?.id || null) === u.id && (
                                            <Icon name="check" size={18} color={Colors.primary} />
                                        )}
                                    </TouchableOpacity>
                                )}
                                ListFooterComponent={assignableUsers.length === 0 ? (
                                    <Text style={[styles.emptyText, { marginTop: 12 }]}>No L2 Supervisors to assign to yet.</Text>
                                ) : null}
                            />
                        )}
                    </View>
                </View>
            </Modal>

            {/* Add: type one, or pick from the phone's contacts */}
            <Modal visible={showAddMenu} transparent animationType="slide" onRequestClose={() => setShowAddMenu(false)}>
                <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowAddMenu(false)}>
                    <View style={styles.excelModalContent} onStartShouldSetResponder={() => true}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Add Contact</Text>
                            <TouchableOpacity onPress={() => setShowAddMenu(false)}>
                                <Icon name="x" size={24} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        <TouchableOpacity
                            style={[styles.modalBtn, { backgroundColor: Colors.primary + '12' }]}
                            onPress={() => { setShowAddMenu(false); navigation.navigate('AddUpdatePerson', { parentStaff }); }}
                        >
                            <View style={styles.modalBtnIcon}><Icon name="user-plus" size={20} color={Colors.primary} /></View>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.modalBtnTitle, { color: Colors.primary }]}>New contact</Text>
                                <Text style={styles.modalBtnSub}>Type the details of one person</Text>
                            </View>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.modalBtn, { backgroundColor: Colors.success + '12' }]}
                            onPress={() => { setShowAddMenu(false); navigation.navigate('PhoneContacts'); }}
                        >
                            <View style={styles.modalBtnIcon}><Icon name="smartphone" size={20} color={Colors.success} /></View>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.modalBtnTitle, { color: Colors.success }]}>From phone contacts</Text>
                                <Text style={styles.modalBtnSub}>Pick many people and add them in one go</Text>
                            </View>
                        </TouchableOpacity>
                    </View>
                </TouchableOpacity>
            </Modal>

            {/* Excel Actions Modal */}
            <Modal
                visible={showExcelModal}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setShowExcelModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.excelModalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Excel Import/Export</Text>
                            <TouchableOpacity onPress={() => setShowExcelModal(false)}>
                                <Icon name="x" size={24} color={Colors.text} />
                            </TouchableOpacity>
                        </View>

                        {canExport && (
                            <TouchableOpacity
                                style={[styles.modalBtn, { backgroundColor: Colors.indigo + '12' }]}
                                onPress={handleExport}
                                disabled={isExporting}
                            >
                                <View style={styles.modalBtnIcon}>
                                    <Icon name="share" size={20} color={Colors.indigo} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.modalBtnTitle, { color: Colors.indigo }]}>Export Contacts</Text>
                                    <Text style={styles.modalBtnSub}>
                                        {activeFilterCount || debouncedSearch ? 'The contacts matching your filters' : 'All contacts'}
                                        {total !== null ? ` (${total.toLocaleString('en-IN')})` : ''}
                                    </Text>
                                </View>
                                {isExporting && <ActivityIndicator size="small" color={Colors.indigo} />}
                            </TouchableOpacity>
                        )}

                        {canManage && (
                            <>
                                <TouchableOpacity
                                    style={[styles.modalBtn, { backgroundColor: Colors.primary + '15' }]}
                                    onPress={handleDownloadTemplate}
                                    disabled={isDownloadingTemplate}
                                >
                                    <View style={styles.modalBtnIcon}>
                                        <Icon name="download" size={20} color={Colors.primary} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.modalBtnTitle, { color: Colors.primary }]}>Download Template</Text>
                                        <Text style={styles.modalBtnSub}>Get the latest Excel format</Text>
                                    </View>
                                    {isDownloadingTemplate && <ActivityIndicator size="small" color={Colors.primary} />}
                                </TouchableOpacity>

                                <TouchableOpacity style={styles.assignRow} onPress={() => openAssignModal('import')} disabled={importRunning}>
                                    <Icon name="user-plus" size={16} color={Colors.textLight} />
                                    <Text style={styles.assignRowText} numberOfLines={1}>
                                        Assign imported contacts to: <Text style={{ fontWeight: '700', color: Colors.text }}>{importAssignee ? importAssignee.name : 'Nobody'}</Text>
                                    </Text>
                                    <Icon name="chevron-down" size={16} color={Colors.textLight} />
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[styles.modalBtn, { backgroundColor: Colors.success + '15' }]}
                                    onPress={handleUploadExcel}
                                    disabled={importRunning}
                                >
                                    <View style={styles.modalBtnIcon}>
                                        <Icon name="upload" size={20} color={Colors.success} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.modalBtnTitle, { color: Colors.success }]}>Upload Excel File</Text>
                                        <Text style={styles.modalBtnSub}>Large files import in the background</Text>
                                    </View>
                                    {importRunning && <ActivityIndicator size="small" color={Colors.success} />}
                                </TouchableOpacity>

                                {importJob && (
                                    <View style={styles.importStatus}>
                                        <Text style={styles.importStatusText}>
                                            {importJob.status === 'uploading' ? 'Uploading file...'
                                                : importJob.status === 'running'
                                                    ? `Imported ${importJob.created || 0} of ${importJob.total || '?'} rows${importJob.skipped ? ` · skipped ${importJob.skipped}` : ''}`
                                                    : importJob.message}
                                        </Text>
                                        {importRunning && (
                                            <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${importPct}%` }]} /></View>
                                        )}
                                    </View>
                                )}
                            </>
                        )}

                        <TouchableOpacity
                            style={styles.closeModalBtn}
                            onPress={() => setShowExcelModal(false)}
                        >
                            <Text style={styles.closeModalBtnText}>{importRunning ? 'Hide (import continues)' : 'Done'}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    header: {
        paddingTop: 10,
        paddingLeft: 16,
        // Extra right padding keeps the action buttons clear of curved screen edges
        paddingRight: 24,
        paddingBottom: 10,
        backgroundColor: Colors.white,
        flexDirection: 'row',
        alignItems: 'center',
    },
    backBtn: {
        padding: 4,
        marginRight: 6,
    },
    title: {
        flex: 1, // shrink (with ellipsis) instead of pushing the actions off-screen
        fontSize: normalize(22),
        fontWeight: '800',
        color: Colors.text,
    },
    headerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0,
        marginLeft: 8,
    },
    headerIconBtn: {
        padding: 4,
        marginRight: 10,
    },
    selectAllText: {
        color: Colors.primary,
        fontWeight: '700',
        fontSize: 13,
    },
    filterBadge: {
        position: 'absolute',
        top: -2,
        right: -4,
        backgroundColor: Colors.primary,
        borderRadius: 8,
        minWidth: 16,
        height: 16,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 3,
    },
    filterBadgeText: {
        color: Colors.white,
        fontSize: 10,
        fontWeight: '800',
    },
    addButton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: Colors.primary,
        justifyContent: 'center',
        alignItems: 'center',
    },
    searchContainer: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 0,
        backgroundColor: Colors.white,
    },
    searchInput: {
        backgroundColor: Colors.background,
        borderRadius: 12,
        paddingHorizontal: 16,
        height: 48,
        fontSize: 16,
        color: Colors.text,
    },
    countRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: 8,
    },
    countText: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.textLight,
    },
    hintText: {
        fontSize: 12,
        color: Colors.textLight,
    },
    offlineNote: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.warning + '18',
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    offlineNoteText: {
        color: Colors.text,
        fontSize: 12,
        marginLeft: 8,
        flex: 1,
    },
    importBar: {
        backgroundColor: Colors.success + '12',
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    importBarText: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.success,
        marginBottom: 6,
    },
    progressTrack: {
        height: 6,
        borderRadius: 3,
        backgroundColor: Colors.border,
        overflow: 'hidden',
    },
    progressFill: {
        height: 6,
        backgroundColor: Colors.success,
    },
    listContent: {
        padding: 16,
        paddingBottom: 100,
    },
    card: {
        backgroundColor: Colors.white,
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginBottom: 10,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
        borderWidth: 1.5,
        borderColor: 'transparent',
    },
    cardSelected: {
        borderColor: Colors.primary,
        // Opaque: Android draws the elevation shadow through translucent backgrounds
        backgroundColor: '#EFF5FF',
    },
    cardContent: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    infoContainer: {
        flex: 1,
    },
    name: {
        flex: 1,
        fontSize: 17,
        fontWeight: '700',
        color: Colors.text,
        marginRight: 10,
    },
    // Line 2: ID and assignee
    metaRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    // Line 3: small tags, wrapping
    chipRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 6,
    },
    syncBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: Colors.warning + '18',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
    },
    syncBadgeFailed: { backgroundColor: Colors.danger + '15' },
    syncBadgeText: { fontSize: 11, fontWeight: '700' },
    topRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    bottomRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 6,
    },
    textId: {
        maxWidth: '50%',
        fontSize: 13,
        color: Colors.textLight,
        marginRight: 12,
    },
    statusBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        maxWidth: '50%',
    },
    outcomeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: 6,
        maxWidth: 150,
    },
    outcomeChipText: { fontSize: 11, fontWeight: '700', marginLeft: 4 },
    cardActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    quickBtn: {
        marginTop: 10,
        width: 34,
        height: 34,
        borderRadius: 17,
        backgroundColor: Colors.primary + '15',
        alignItems: 'center',
        justifyContent: 'center',
    },
    quickSub: { fontSize: 12, color: Colors.textLight, marginTop: 2 },
    quickHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 18, marginBottom: 10 },
    quickHead: { fontSize: 15, fontWeight: '700', color: Colors.text, flex: 1 },
    quickChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    quickStatusChip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 16,
        borderWidth: 1.5,
        backgroundColor: Colors.white,
    },
    quickStatusText: { fontSize: 12, fontWeight: '700' },
    quickDone: {
        marginTop: 24,
        backgroundColor: Colors.primary,
        borderRadius: 14,
        paddingVertical: 14,
        alignItems: 'center',
    },
    quickDoneText: { color: Colors.white, fontWeight: '700', fontSize: 15 },
    statusText: {
        fontSize: 13,
        fontWeight: '700',
        flexShrink: 1,
    },
    assigneeText: {
        flexShrink: 1,
        fontSize: 13,
        marginLeft: 4,
        fontWeight: '600',
    },
    followUpBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
    },
    followUpText: {
        fontSize: 11,
        fontWeight: '700',
        marginLeft: 4,
    },
    badgeContainer: {
        alignItems: 'flex-end',
        marginLeft: 8,
    },
    // Round green call button with the phone handset, right of lines 2-3
    callBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.success,
        marginLeft: 10,
        elevation: 2,
    },
    assignmentBar: {
        backgroundColor: Colors.white,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    globalFilters: {
        backgroundColor: Colors.white,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    filterRow: {
        paddingHorizontal: 16,
        paddingTop: 10,
    },
    filterChip: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 20,
        backgroundColor: Colors.background,
        marginRight: 8,
        borderWidth: 1,
        borderColor: Colors.border,
        marginBottom: 4,
    },
    pickerChip: {
        flexDirection: 'row',
        alignItems: 'center',
        maxWidth: 200,
    },
    filterChipActive: {
        backgroundColor: Colors.primary,
        borderColor: Colors.primary,
    },
    filterChipText: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.textLight,
    },
    filterChipTextActive: {
        color: Colors.white,
    },
    loader: {
        marginTop: 40,
    },
    emptyText: {
        textAlign: 'center',
        marginTop: 40,
        color: Colors.textLight,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'flex-end',
    },
    excelModalContent: {
        backgroundColor: Colors.white,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 24,
        paddingBottom: 40,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 16,
    },
    modalTitle: {
        fontSize: 20,
        fontWeight: '800',
        color: Colors.text,
        flex: 1,
        marginRight: 12,
    },
    modalBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 16,
        borderRadius: 16,
        marginBottom: 16,
    },
    modalBtnIcon: {
        width: 44,
        height: 44,
        borderRadius: 12,
        backgroundColor: Colors.white,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 16,
    },
    modalBtnTitle: {
        fontSize: 16,
        fontWeight: '700',
    },
    modalBtnSub: {
        fontSize: 12,
        color: Colors.textLight,
        marginTop: 2,
    },
    assignRow: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginBottom: 12,
    },
    assignRowText: {
        flex: 1,
        marginHorizontal: 10,
        fontSize: 13,
        color: Colors.textLight,
    },
    importStatus: {
        backgroundColor: Colors.background,
        borderRadius: 12,
        padding: 12,
        marginBottom: 8,
    },
    importStatusText: {
        fontSize: 13,
        color: Colors.text,
        marginBottom: 8,
    },
    optionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        borderBottomWidth: 1,
        borderBottomColor: Colors.background,
    },
    optionText: {
        fontSize: 15,
        color: Colors.text,
        fontWeight: '600',
    },
    closeModalBtn: {
        marginTop: 8,
        padding: 16,
        alignItems: 'center',
    },
    closeModalBtnText: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.textLight,
    },
    tagChip: {
        backgroundColor: Colors.background,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 0.5,
        borderColor: Colors.border,
    },
    tagChipText: {
        fontSize: 11,
        color: Colors.textLight,
        fontWeight: '500',
    },
});

export default PeopleListScreen;
