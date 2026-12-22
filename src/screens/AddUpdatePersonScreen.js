import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Colors } from '../theme/Colors';
import AppInput from '../components/AppInput';
import AppButton from '../components/AppButton';
import apiClient from '../api/client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Feather';
import { normalize } from '../theme/Scaling';
import AppConfirmModal from '../components/AppConfirmModal';
import { TextInput, Platform } from 'react-native';
import PhoneInput from 'react-native-phone-number-input';
import { useRef } from 'react';
import { addDaysLocal, formatDateOnly, isValidDateOnly, FOLLOW_UP_PRESETS, FOLLOW_UP_TIMES, TIME_24H, formatTime } from '../utils/dates';
import { FieldLabel, FieldError, RequiredNote, FormErrorBanner } from '../components/FormField';
import { rules, validate, hasErrors, clearError } from '../utils/validation';
import OutcomePicker from '../components/OutcomePicker';
import { CALL_STATUSES, MESSAGE_STATUSES } from '../utils/contactStatus';
import { appAlert } from '../components/AppAlert';
import SuggestInput, { matchSuggestions, SuggestionList } from '../components/SuggestInput';
import { countryNames, stateNames, cityNames, countryNameOf } from '../utils/locationOptions';
import { checkMobile, splitStoredMobile, mobileExample, mobileMaxDigits, cleanMobileInput } from '../utils/phone';
import { saveOffline, loadOffline, isOfflineError } from '../utils/offlineCache';
import { queueCreate, queueUpdate, isLocalId } from '../utils/outbox';

// Loads form data from the server and keeps a copy, so the form also works offline
const withOfflineCopy = async (key, request) => {
    try {
        const res = await request();
        saveOffline(key, res.data);
        return res.data;
    } catch (error) {
        if (isOfflineError(error)) {
            const cached = await loadOffline(key);
            if (cached) return cached.data;
        }
        throw error;
    }
};

const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) ||
    (a == null && b === '') || (a === '' && b == null);

// "a, b" -> ['a', 'b']: tags typed or pasted with commas become separate tags
const splitTags = (text) => String(text || '').split(',').map(t => t.trim()).filter(Boolean);

// Adds new tags, skipping ones already there (case-insensitive)
const mergeTags = (tags, additions) => {
    const out = [...tags];
    for (const t of additions) {
        if (!out.some(x => x.toLowerCase() === t.toLowerCase())) out.push(t);
    }
    return out;
};

const NOTES_MAX_LENGTH = 500;

const parseTags = (tags) => {
    if (!tags) return [];
    if (Array.isArray(tags)) return tags;
    if (typeof tags === 'string') {
        try {
            // Handle both valid JSON and single-quoted "JSON" like strings
            const parsed = JSON.parse(tags);
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            // If it's a plain string like "tag1, tag2", split it or return as single item
            return tags.split(',').map(t => t.trim()).filter(t => t !== '');
        }
    }
    return [];
};

const AddUpdatePersonScreen = ({ route, navigation }) => {
    const person = route.params?.person;
    const parentStaff = route.params?.parentStaff;
    const isEdit = !!person;

    const [currentUser, setCurrentUser] = useState(null);
    const [form, setForm] = useState({
        name: person?.name || '',
        text_id: person?.text_id || '',
        mobile: person?.mobile || '',
        status_id: person?.status_id || '',
        tags: parseTags(person?.tags),
        assigned_to: person?.assigned_to || parentStaff?.id || '',
        referred_by: person?.referred_by || '',
        lead_source_id: person?.lead_source_id || '',
        notes: person?.notes || '',
        country: person?.country || '',
        state: person?.state || '',
        city: person?.city || '',
        area: person?.area || '',
        follow_up_date: person?.follow_up_date ? String(person.follow_up_date).slice(0, 10) : '',
        follow_up_time: person?.follow_up_time || '',
        custom_fields: person?.custom_fields && typeof person.custom_fields === 'object' ? { ...person.custom_fields } : {},
        call_status: person?.call_status || '',
        message_status: person?.message_status || '',
    });
    const [newTagText, setNewTagText] = useState('');
    // The saved number split into its country and national digits (e.g. +971... opens on UAE)
    const initialPhone = React.useMemo(() => splitStoredMobile(person?.mobile), []);
    const [mobileRaw, setMobileRaw] = useState(initialPhone.national);
    const [phoneCountry, setPhoneCountry] = useState({ iso: initialPhone.iso, name: '' });
    const [tagFocused, setTagFocused] = useState(false);
    // Values used on earlier contacts of this company, suggested while typing
    const [usedValues, setUsedValues] = useState({ countries: [], states: [], cities: [], areas: [], tags: [] });
    // Suggestions: values used before first, then the country / state / city lists
    const countryOptions = React.useMemo(
        () => [...usedValues.countries, ...countryNames()],
        [usedValues.countries]
    );
    const stateOptions = React.useMemo(
        () => [...stateNames(form.country), ...usedValues.states],
        [form.country, usedValues.states]
    );
    const cityOptions = React.useMemo(
        () => [...cityNames(form.country, form.state), ...usedValues.cities],
        [form.country, form.state, usedValues.cities]
    );

    const [statuses, setStatuses] = useState([]);
    const [leadSources, setLeadSources] = useState([]);
    const [customFields, setCustomFields] = useState([]);
    const setCustomValue = (id, value) => {
        setForm(prev => ({ ...prev, custom_fields: { ...prev.custom_fields, [id]: value } }));
        clearError(setErrors, `cf_${id}`);
    };
    const [allUsers, setAllUsers] = useState([]);
    const [allAdmins, setAllAdmins] = useState([]);
    const [allL1, setAllL1] = useState([]);
    const [allL2, setAllL2] = useState([]);
    const [selectedAdminId, setSelectedAdminId] = useState(null);
    const [selectedL1Id, setSelectedL1Id] = useState(null);
    const [dropdowns, setDropdowns] = useState({ status: false, admin: false, l1: false, l2: false });
    const [loading, setLoading] = useState(false);
    const phoneInput = useRef(null);
    const [modalConfig, setModalConfig] = useState({ visible: false, title: '', message: '', onConfirm: () => { } });
    const [errors, setErrors] = useState({});
    const scrollRef = React.useRef(null);
    // Sets a text field and clears its error once the user edits it
    const setField = (field, value) => {
        setForm(prev => ({ ...prev, [field]: value }));
        clearError(setErrors, field);
    };

    useEffect(() => {
        const checkPermission = async () => {
            await fetchInitialData();

            const userDataString = await AsyncStorage.getItem('user');
            if (userDataString && isEdit && person) {
                const user = JSON.parse(userDataString);
                if (user.role === 'L2' && person.assigned_to !== user.id) {
                    appAlert('Unauthorized', 'You can only edit contacts assigned to you.');
                    navigation.goBack();
                }
            }
        };
        checkPermission();
    }, []);

    const fetchInitialData = async () => {
        try {
            const userDataString = await AsyncStorage.getItem('user');
            let effectiveEntityId = null;

            if (userDataString) {
                const parsed = JSON.parse(userDataString);
                setCurrentUser(parsed);
                effectiveEntityId = parsed.entity_id;

                if (!effectiveEntityId) {
                    effectiveEntityId = await AsyncStorage.getItem('activeCompanyId');
                }

                // New contacts are assigned to their creator by default (company users only;
                // a global super admin isn't part of the company, so they pick an assignee)
                if (!isEdit && !parentStaff && parsed.entity_id) {
                    setForm(prev => ({ ...prev, assigned_to: prev.assigned_to || parsed.id }));
                }
            }

            const contextId = person?.entity_id || effectiveEntityId;
            withOfflineCopy('form:used-values', () =>
                apiClient.get('/people/filter-options', contextId ? { headers: { 'X-Company-Context': contextId } } : {}))
                .then(data => setUsedValues(prev => ({ ...prev, ...data })))
                .catch(() => {});

            withOfflineCopy('form:lead-sources', () =>
                apiClient.get('/lead-sources', contextId ? { headers: { 'X-Company-Context': contextId } } : {}))
                .then(list => {
                    const active = list || [];
                    // A source switched off later still shows on the contacts that have it
                    const current = person?.LeadSource;
                    setLeadSources(current && !active.some(s => s.id === current.id) ? [...active, current] : active);
                })
                .catch(() => {});

            withOfflineCopy('form:custom-fields', () =>
                apiClient.get('/custom-fields', contextId ? { headers: { 'X-Company-Context': contextId } } : {}))
                .then(list => setCustomFields(list || []))
                .catch(() => {});

            const [statusList, userList] = await Promise.all([
                withOfflineCopy('form:statuses', () => apiClient.get('/statuses')),
                withOfflineCopy('form:users', () => apiClient.get(`/users?entity_id=${effectiveEntityId || ''}`)),
            ]);
            const sRes = { data: statusList || [] };
            const uRes = { data: userList || [] };
            setStatuses(sRes.data);

            // New contacts default to the first status in the list
            if (!isEdit && sRes.data.length > 0) {
                setForm(prev => ({ ...prev, status_id: prev.status_id || sRes.data[0].id }));
            }

            setAllUsers(uRes.data);

            const admins = uRes.data.filter(u => u.Role?.name === 'ADMIN');
            const l1 = uRes.data.filter(u => u.Role?.name === 'L1');
            const l2 = uRes.data.filter(u => u.Role?.name === 'L2');

            setAllAdmins(admins);
            setAllL1(l1);
            setAllL2(l2);

            if (parentStaff) {
                // If we came from a specific L2 drill-down
                const l2Obj = l2.find(u => u.id === parentStaff.id);
                if (l2Obj) {
                    const l1Obj = l1.find(u => u.id === l2Obj.parent_id);
                    if (l1Obj) setSelectedAdminId(l1Obj.parent_id);
                    setSelectedL1Id(l2Obj.parent_id);
                }
            } else if (isEdit && person?.assigned_to) {
                // Pre-populate hierarchy for existing assignment
                const l2Obj = l2.find(u => u.id === person.assigned_to);
                if (l2Obj) {
                    const l1Obj = l1.find(u => u.id === l2Obj.parent_id);
                    if (l1Obj) {
                        setSelectedAdminId(l1Obj.parent_id);
                        setSelectedL1Id(l2Obj.parent_id);
                    }
                }
            }
        } catch (error) {
            console.error(error);
        }
    };

    const handleSave = async () => {

        // --- Mobile: checked against the selected country's mobile number format ---
        let mobileCheck = checkMobile(mobileRaw, phoneCountry.iso, phoneCountry.name || countryNameOf(phoneCountry.iso));
        // A number saved earlier (e.g. imported) that was not touched is kept as it is
        const untouched = isEdit && !!person?.mobile && phoneCountry.iso === initialPhone.iso &&
            String(mobileRaw).replace(/\D/g, '') === initialPhone.national;
        if (!mobileCheck.ok && untouched) mobileCheck = { ok: true, e164: person.mobile };
        const mobileToSave = mobileCheck.ok ? mobileCheck.e164 : '';

        const errs = validate({
            name: [rules.required('Full name'), rules.minLength('Full name', 2), rules.maxLength('Full name', 100)],
            text_id: [rules.maxLength('Contact ID', 50)],
            referred_by: [rules.maxLength('Referred by', 100)],
            notes: [rules.maxLength('Notes', NOTES_MAX_LENGTH)],
            call_status: [rules.maxLength('Call status', 100)],
            message_status: [rules.maxLength('Message status', 100)],
        }, form);
        if (form.follow_up_date && !isValidDateOnly(form.follow_up_date)) {
            errs.follow_up_date = 'Enter a real date as YYYY-MM-DD (e.g. 2026-12-31), or tap a quick option';
        }
        if (!mobileCheck.ok) errs.mobile = `${mobileCheck.message}, or leave it empty`;
        if (form.follow_up_date && form.follow_up_time && !TIME_24H.test(form.follow_up_time)) {
            errs.follow_up_time = 'Enter the time as HH:MM, 24-hour (e.g. 15:30), or tap a quick option';
        }
        for (const field of customFields) {
            const value = String(form.custom_fields[field.id] ?? '').trim();
            if (!value) continue;
            if (field.type === 'number' && !Number.isFinite(Number(value.replace(/,/g, '')))) errs[`cf_${field.id}`] = `${field.label} must be a number`;
            if (field.type === 'date' && !isValidDateOnly(value)) errs[`cf_${field.id}`] = `${field.label} must be a date as YYYY-MM-DD`;
            if (field.type === 'text' && value.length > 500) errs[`cf_${field.id}`] = `${field.label} cannot exceed 500 characters`;
        }
        setErrors(errs);
        if (hasErrors(errs)) {
            scrollRef.current?.scrollTo({ y: 0, animated: true });
            return;
        }

        setModalConfig({
            visible: true,
            title: isEdit ? 'Update Contact' : 'Create Contact',
            message: isEdit ? 'Save changes to this contact?' : 'Add this new contact to the system?',
            confirmText: isEdit ? 'Save' : 'Create',
            type: 'default',
            onCancel: () => setModalConfig(prev => ({ ...prev, visible: false })),
            onConfirm: async () => {
                setModalConfig(prev => ({ ...prev, visible: false }));
                const payload = {
                        ...form,
                        mobile: mobileToSave,
                        country_code: mobileCheck.callingCode || form.country_code,
                        tags: mergeTags(form.tags, splitTags(newTagText)),
                        status_id: form.status_id || null,
                        assigned_to: form.assigned_to || null,
                        referred_by: form.referred_by || null,
                        lead_source_id: form.lead_source_id || null,
                        notes: form.notes.trim() || null,
                        country: form.country.trim() || null,
                        state: form.state.trim() || null,
                        city: form.city.trim() || null,
                        area: form.area.trim() || null,
                        follow_up_date: form.follow_up_date || null,
                        follow_up_time: form.follow_up_date && form.follow_up_time ? form.follow_up_time : null,
                        custom_fields: Object.fromEntries(customFields.map(cf => [cf.id, String(form.custom_fields[cf.id] ?? '').trim()])),
                        call_status: form.call_status.trim() || null,
                        message_status: form.message_status.trim() || null,
                    };
                // On edit, notes are added in the contact's notes history instead
                if (isEdit) delete payload.notes;
                if (!customFields.length) delete payload.custom_fields;
                await submit(payload);
            }
        });
    };

    const closeModal = () => setModalConfig(prev => ({ ...prev, visible: false }));

    // Saves the contact. Duplicates come back as 409 with a code:
    // same name -> ask to save anyway; same mobile/ID -> offer to open the existing contact
    // Names shown for a contact saved offline, until the server's copy is back
    const displayFor = (payload) => {
        const s = statuses.find(st => st.id === payload.status_id);
        const a = allUsers.find(u => u.id === payload.assigned_to);
        const src = leadSources.find(ls => ls.id === payload.lead_source_id);
        return {
            Status: s ? { name: s.name, color: s.color } : null,
            Assignee: a ? { name: a.name } : null,
            LeadSource: src ? { id: src.id, name: src.name } : null,
        };
    };

    /** No internet: keep the change on the phone and send it later */
    const saveForLater = async (payload) => {
        if (isEdit) {
            const changes = Object.fromEntries(
                Object.entries(payload).filter(([k, v]) => !sameValue(v, person?.[k]) && k !== 'allow_duplicate_name')
            );
            await queueUpdate(person.id, changes, displayFor({ ...person, ...payload }));
        } else {
            await queueCreate(payload, displayFor(payload));
        }
        setModalConfig({
            visible: true,
            title: 'Saved on this phone',
            message: 'You are offline. The contact is saved on this phone and will sync automatically when you are back online.',
            confirmText: 'OK',
            type: 'success',
            onConfirm: () => {
                setModalConfig(prev => ({ ...prev, visible: false }));
                navigation.goBack();
            }
        });
    };

    const submit = async (payload) => {
                setLoading(true);
                try {
                    // A contact that is itself still waiting to sync can only be changed on the phone
                    if (isEdit && isLocalId(person?.id)) {
                        await saveForLater(payload);
                        return;
                    }
                    try {
                        if (isEdit) {
                            await apiClient.put(`/people/${person.id}`, payload);
                        } else {
                            await apiClient.post('/people', payload);
                        }
                    } catch (error) {
                        if (isOfflineError(error)) {
                            await saveForLater(payload);
                            return;
                        }
                        throw error;
                    }

                    setModalConfig({
                        visible: true,
                        title: 'Success',
                        message: `Contact ${isEdit ? 'updated' : 'created'} successfully`,
                        confirmText: 'OK',
                        type: 'success',
                        onConfirm: () => {
                            setModalConfig(prev => ({ ...prev, visible: false }));
                            navigation.goBack();
                        }
                    });
                } catch (error) {
                    const data = error.response?.data || {};
                    if (data.code === 'DUPLICATE_NAME') {
                        setModalConfig({
                            visible: true,
                            title: 'Same name exists',
                            message: `${data.message}${data.existing?.mobile ? ` (${data.existing.mobile})` : ''}. Is this a different person? Save anyway?`,
                            confirmText: 'Save anyway',
                            cancelText: 'Go back',
                            type: 'default',
                            onCancel: closeModal,
                            onConfirm: () => {
                                closeModal();
                                submit({ ...payload, allow_duplicate_name: true });
                            }
                        });
                    } else if ((data.code === 'DUPLICATE_MOBILE' || data.code === 'DUPLICATE_ID') && data.existing?.id) {
                        setErrors({ [data.code === 'DUPLICATE_MOBILE' ? 'mobile' : 'text_id']: data.message });
                        setModalConfig({
                            visible: true,
                            title: 'Already in your contacts',
                            message: `${data.message}. Each mobile number and ID can be used once.`,
                            confirmText: 'Open existing',
                            cancelText: 'Edit',
                            type: 'danger',
                            onCancel: closeModal,
                            onConfirm: () => {
                                closeModal();
                                navigation.replace('PersonDetail', { personId: data.existing.id });
                            }
                        });
                    } else {
                        setModalConfig({
                            visible: true,
                            title: 'Error',
                            message: error.code === 'OFFLINE'
                                ? 'You are offline. Connect to the internet and try again.'
                                : (data.message || 'Failed to save'),
                            confirmText: 'OK',
                            type: 'danger',
                            onConfirm: closeModal
                        });
                    }
                } finally {
                    setLoading(false);
                }
    };

    const isSuperAdmin = !currentUser?.entity_id;
    const isAdmin = currentUser?.role === 'ADMIN';
    const isL1 = currentUser?.role === 'L1';
    const isL2 = currentUser?.role === 'L2';

    const toggleDropdown = (key) => {
        setDropdowns(prev => ({
            status: key === 'status' ? !prev.status : false,
            admin: key === 'admin' ? !prev.admin : false,
            l1: key === 'l1' ? !prev.l1 : false,
            l2: key === 'l2' ? !prev.l2 : false,
        }));
    };

    const addTag = (text = newTagText) => {
        const additions = splitTags(text);
        if (additions.length) {
            setForm(prev => ({ ...prev, tags: mergeTags(prev.tags, additions) }));
        }
        setNewTagText('');
    };

    const removeTag = (index) => {
        const newTags = [...form.tags];
        newTags.splice(index, 1);
        setForm(prev => ({ ...prev, tags: newTags }));
    };

    // Company users can own contacts themselves; a global super admin cannot
    const canSelfAssign = !!currentUser?.entity_id;
    const defaultAssignee = canSelfAssign ? currentUser.id : '';

    const getAssigneeLabel = (id) => {
        if (!id) return 'Unassigned';
        if (id === currentUser?.id) return `${currentUser.name} (Me)`;
        return allUsers.find(u => u.id === id)?.name
            || (person?.assigned_to === id ? person?.Assignee?.name : null)
            || 'Unknown user';
    };

    const renderAssignmentHierarchy = () => {
        const currentAdminId = isAdmin ? currentUser.id : selectedAdminId;
        const currentL1Id = isL1 ? currentUser.id : selectedL1Id;

        const filteredL1 = allL1.filter(l1 => l1.parent_id === currentAdminId);
        const filteredL2 = allL2.filter(l2 => l2.parent_id === currentL1Id);

        // L2: contacts they create or edit are always theirs
        if (isL2) {
            return (
                <>
                    <Text style={styles.label}>Assigned To</Text>
                    <View style={[styles.dropdown, { backgroundColor: Colors.border + '30' }]}>
                        <Text style={styles.dropdownValue}>{getAssigneeLabel(currentUser.id)}</Text>
                        <Icon name="lock" size={16} color={Colors.textLight} />
                    </View>
                </>
            );
        }

        // L1: themselves (default) or one of their own L2s
        if (isL1) {
            const options = [currentUser, ...filteredL2];
            return (
                <>
                    <Text style={styles.label}>Assigned To</Text>
                    <TouchableOpacity style={styles.dropdown} onPress={() => toggleDropdown('l2')}>
                        <Text style={styles.dropdownValue}>{getAssigneeLabel(form.assigned_to)}</Text>
                        <Icon name={dropdowns.l2 ? "chevron-up" : "chevron-down"} size={20} color={Colors.textLight} />
                    </TouchableOpacity>
                    {dropdowns.l2 && (
                        <View style={styles.dropdownContent}>
                            {options.map(u => (
                                <TouchableOpacity
                                    key={u.id}
                                    style={styles.dropdownItem}
                                    onPress={() => {
                                        setForm(prev => ({ ...prev, assigned_to: u.id }));
                                        toggleDropdown(null);
                                    }}
                                >
                                    <Text style={styles.itemText}>
                                        {u.id === currentUser.id ? `${u.name} (Me)` : `${u.name} · L2`}
                                    </Text>
                                    {form.assigned_to === u.id && <Icon name="check" size={16} color={Colors.primary} />}
                                </TouchableOpacity>
                            ))}
                        </View>
                    )}
                </>
            );
        }

        // Admin / Super Admin: drill down Admin -> L1 -> L2
        return (
            <>
                <Text style={styles.label}>Assigned To</Text>
                <View style={[styles.dropdown, styles.assigneeSummary]}>
                    <Text style={styles.dropdownValue}>{getAssigneeLabel(form.assigned_to)}</Text>
                    <View style={{ flexDirection: 'row' }}>
                        {canSelfAssign && form.assigned_to !== currentUser.id && (
                            <TouchableOpacity
                                onPress={() => {
                                    setSelectedL1Id(null);
                                    setForm(prev => ({ ...prev, assigned_to: currentUser.id }));
                                }}
                            >
                                <Text style={styles.assignMeText}>Assign to me</Text>
                            </TouchableOpacity>
                        )}
                        {!!form.assigned_to && (
                            <TouchableOpacity
                                style={{ marginLeft: 14 }}
                                onPress={() => {
                                    setSelectedL1Id(null);
                                    setForm(prev => ({ ...prev, assigned_to: '' }));
                                }}
                            >
                                <Text style={[styles.assignMeText, { color: Colors.textLight }]}>Unassign</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                </View>
                <Text style={styles.hintText}>Or assign to an L2 Supervisor:</Text>

                {/* 1. Admin Select (Only for SuperAdmin) */}
                {!isAdmin && !isL1 && (
                    <>
                        <Text style={styles.label}>Select Admin</Text>
                        <TouchableOpacity style={styles.dropdown} onPress={() => toggleDropdown('admin')}>
                            <Text style={styles.dropdownValue}>
                                {selectedAdminId ? allAdmins.find(a => a.id === selectedAdminId)?.name : 'Choose Admin'}
                            </Text>
                            <Icon name={dropdowns.admin ? "chevron-up" : "chevron-down"} size={20} color={Colors.textLight} />
                        </TouchableOpacity>
                        {dropdowns.admin && (
                            <View style={styles.dropdownContent}>
                                {allAdmins.map(a => (
                                    <TouchableOpacity
                                        key={a.id}
                                        style={styles.dropdownItem}
                                        onPress={() => {
                                            setSelectedAdminId(a.id);
                                            setSelectedL1Id(null);
                                            setForm(prev => ({ ...prev, assigned_to: defaultAssignee }));
                                            toggleDropdown(null);
                                        }}
                                    >
                                        <Text style={styles.itemText}>{a.name}</Text>
                                        {selectedAdminId === a.id && <Icon name="check" size={16} color={Colors.primary} />}
                                    </TouchableOpacity>
                                ))}
                            </View>
                        )}
                    </>
                )}

                {/* 2. L1 Manager Select */}
                {!isL1 && (
                    <>
                        <Text style={styles.label}>Select L1 Manager</Text>
                        <TouchableOpacity
                            style={[styles.dropdown, !currentAdminId && { backgroundColor: Colors.border + '30' }]}
                            onPress={() => currentAdminId && toggleDropdown('l1')}
                            disabled={!currentAdminId}
                        >
                            <Text style={[styles.dropdownValue, !currentAdminId && { color: Colors.textLight }]}>
                                {selectedL1Id ? allL1.find(l => l.id === selectedL1Id)?.name : (currentAdminId ? 'Choose L1' : 'Select Admin First')}
                            </Text>
                            <Icon name={dropdowns.l1 ? "chevron-up" : "chevron-down"} size={20} color={Colors.textLight} />
                        </TouchableOpacity>
                        {dropdowns.l1 && (
                            <View style={styles.dropdownContent}>
                                {filteredL1.length > 0 ? filteredL1.map(l => (
                                    <TouchableOpacity
                                        key={l.id}
                                        style={styles.dropdownItem}
                                        onPress={() => {
                                            setSelectedL1Id(l.id);
                                            setForm(prev => ({ ...prev, assigned_to: defaultAssignee }));
                                            toggleDropdown(null);
                                        }}
                                    >
                                        <Text style={styles.itemText}>{l.name}</Text>
                                        {selectedL1Id === l.id && <Icon name="check" size={16} color={Colors.primary} />}
                                    </TouchableOpacity>
                                )) : (
                                    <View style={styles.emptyItem}><Text style={styles.emptyText}>No L1 Managers found</Text></View>
                                )}
                            </View>
                        )}
                    </>
                )}

                {/* 3. L2 Supervisor Select */}
                <Text style={styles.label}>Select L2 Supervisor</Text>
                <TouchableOpacity
                    style={[styles.dropdown, !currentL1Id && { backgroundColor: Colors.border + '30' }]}
                    onPress={() => currentL1Id && toggleDropdown('l2')}
                    disabled={!currentL1Id}
                >
                    <Text style={[styles.dropdownValue, !currentL1Id && { color: Colors.textLight }]}>
                        {allL2.find(l => l.id === form.assigned_to)?.name || (currentL1Id ? 'Choose L2' : 'Select L1 First')}
                    </Text>
                    <Icon name={dropdowns.l2 ? "chevron-up" : "chevron-down"} size={20} color={Colors.textLight} />
                </TouchableOpacity>
                {dropdowns.l2 && (
                    <View style={styles.dropdownContent}>
                        {filteredL2.length > 0 ? filteredL2.map(l => (
                            <TouchableOpacity
                                key={l.id}
                                style={styles.dropdownItem}
                                onPress={() => {
                                    setForm(prev => ({ ...prev, assigned_to: l.id }));
                                    toggleDropdown(null);
                                }}
                            >
                                <Text style={styles.itemText}>{l.name}</Text>
                                {form.assigned_to === l.id && <Icon name="check" size={16} color={Colors.primary} />}
                            </TouchableOpacity>
                        )) : (
                            <View style={styles.emptyItem}><Text style={styles.emptyText}>No L2 Supervisors found</Text></View>
                        )}
                    </View>
                )}
            </>
        );
    };

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.headerBtn}>
                    <Icon name="x" size={24} color={Colors.danger} />
                </TouchableOpacity>
                <Text style={styles.title}>{isEdit ? 'Edit Contact' : 'New Contact'}</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                <FormErrorBanner count={Object.keys(errors).length} />
                <RequiredNote />
                <AppInput
                    label="Full Name"
                    required
                    value={form.name}
                    onChangeText={(v) => setField('name', v)}
                    placeholder="Enter name"
                    autoCapitalize="words"
                    maxLength={100}
                    error={errors.name}
                />

                <FieldLabel style={styles.label}>Mobile Number</FieldLabel>
                <PhoneInput
                    ref={phoneInput}
                    defaultValue={initialPhone.national}
                    defaultCode={initialPhone.iso}
                    layout="first"
                    value={mobileRaw}
                    onChangeCountry={(c) => {
                        setPhoneCountry({ iso: c.cca2, name: typeof c.name === 'string' ? c.name : (c.name?.common || c.cca2) });
                        // Another country may allow fewer digits
                        setMobileRaw(prev => cleanMobileInput(prev, c.cca2));
                        clearError(setErrors, 'mobile');
                    }}
                    onChangeText={(text) => {
                        // Only digits, and no more than the selected country's mobile numbers have
                        setMobileRaw(cleanMobileInput(text, phoneCountry.iso));
                        clearError(setErrors, 'mobile');
                    }}
                    textInputProps={{ maxLength: mobileMaxDigits(phoneCountry.iso), keyboardType: 'number-pad' }}
                    onChangeFormattedText={(text) => {
                        setForm(prev => ({ ...prev, mobile: text }));
                    }}
                    containerStyle={[styles.phoneInputContainer, errors.mobile && styles.errorBorder]}
                    textContainerStyle={styles.phoneTextContainer}
                    textInputStyle={styles.phoneInputText}
                    codeTextStyle={styles.phoneCodeText}
                    placeholder="Enter mobile number"
                    disableArrowIcon={false}
                />
                <FieldError message={errors.mobile} />
                {!errors.mobile && !!mobileExample(phoneCountry.iso) && (
                    <Text style={styles.mobileHint}>
                        {mobileExample(phoneCountry.iso).digits}-digit mobile number, e.g. {mobileExample(phoneCountry.iso).sample}
                    </Text>
                )}

                <AppInput
                    label="Contact ID"
                    value={form.text_id}
                    onChangeText={(v) => setField('text_id', v)}
                    placeholder="e.g. PERS001"
                    maxLength={50}
                    error={errors.text_id}
                />

                <Text style={styles.label}>Pipeline Status</Text>
                <TouchableOpacity style={styles.dropdown} onPress={() => toggleDropdown('status')}>
                    <Text style={styles.dropdownValue}>
                        {form.status_id ? statuses.find(s => s.id === form.status_id)?.name : 'Choose Status'}
                    </Text>
                    <Icon name={dropdowns.status ? "chevron-up" : "chevron-down"} size={20} color={Colors.textLight} />
                </TouchableOpacity>
                {dropdowns.status && (
                    <View style={styles.dropdownContent}>
                        {statuses.map(s => (
                            <TouchableOpacity
                                key={s.id}
                                style={styles.dropdownItem}
                                onPress={() => {
                                    setForm(prev => ({ ...prev, status_id: s.id }));
                                    toggleDropdown(null);
                                }}
                            >
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <View style={[styles.statusDot, { backgroundColor: s.color }]} />
                                    <Text style={styles.itemText}>{s.name}</Text>
                                </View>
                                {form.status_id === s.id && <Icon name="check" size={16} color={Colors.primary} />}
                            </TouchableOpacity>
                        ))}
                    </View>
                )}

                {renderAssignmentHierarchy()}

                <Text style={styles.label}>Follow-up Date</Text>
                <View style={styles.followUpChips}>
                    {FOLLOW_UP_PRESETS.map(p => {
                        const value = addDaysLocal(p.days);
                        const active = form.follow_up_date === value;
                        return (
                            <TouchableOpacity
                                key={p.label}
                                style={[styles.followUpChip, active && styles.followUpChipActive]}
                                onPress={() => setField('follow_up_date', value)}
                            >
                                <Text style={[styles.followUpChipText, active && { color: Colors.white }]}>{p.label}</Text>
                            </TouchableOpacity>
                        );
                    })}
                    {!!form.follow_up_date && (
                        <TouchableOpacity
                            style={[styles.followUpChip, { backgroundColor: Colors.border }]}
                            onPress={() => setField('follow_up_date', '')}
                        >
                            <Text style={[styles.followUpChipText, { color: Colors.textLight }]}>Clear</Text>
                        </TouchableOpacity>
                    )}
                </View>
                <AppInput
                    value={form.follow_up_date}
                    onChangeText={(v) => setField('follow_up_date', v.replace(/[^\d-]/g, '').slice(0, 10))}
                    placeholder="Or type a date: YYYY-MM-DD"
                    keyboardType="numbers-and-punctuation"
                    error={errors.follow_up_date}
                />
                {!!form.follow_up_date && (
                    <>
                        <Text style={styles.label}>Time (optional, for a reminder)</Text>
                        <View style={styles.followUpChips}>
                            {FOLLOW_UP_TIMES.map(p => {
                                const active = form.follow_up_time === p.value;
                                return (
                                    <TouchableOpacity
                                        key={p.value}
                                        style={[styles.followUpChip, active && styles.followUpChipActive]}
                                        onPress={() => setField('follow_up_time', active ? '' : p.value)}
                                    >
                                        <Text style={[styles.followUpChipText, active && { color: Colors.white }]}>{`${p.label} ${formatTime(p.value)}`}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                        <AppInput
                            value={form.follow_up_time}
                            onChangeText={(v) => setField('follow_up_time', v.replace(/[^\d:]/g, '').slice(0, 5))}
                            placeholder="Or type a time: HH:MM (e.g. 15:30)"
                            keyboardType="numbers-and-punctuation"
                            error={errors.follow_up_time}
                        />
                    </>
                )}
                {isValidDateOnly(form.follow_up_date) && (
                    <Text style={styles.hintText}>Follow up on {formatDateOnly(form.follow_up_date)}</Text>
                )}

                <View style={styles.divider} />

                <FieldLabel style={styles.label}>Call Status</FieldLabel>
                <OutcomePicker
                    options={CALL_STATUSES}
                    value={form.call_status}
                    onChange={(v) => setField('call_status', v)}
                    placeholder="Type the call status"
                />
                <FieldError message={errors.call_status} />

                <FieldLabel style={[styles.label, { marginTop: 16 }]}>Message Status</FieldLabel>
                <OutcomePicker
                    options={MESSAGE_STATUSES}
                    value={form.message_status}
                    onChange={(v) => setField('message_status', v)}
                    placeholder="Type the message status"
                />
                <FieldError message={errors.message_status} />

                <View style={styles.divider} />

                <Text style={styles.label}>Tags</Text>
                <View style={styles.tagsContainer}>
                    {form.tags.map((tag, index) => (
                        <View key={index} style={styles.tagChip}>
                            <Text style={styles.tagText}>{tag}</Text>
                            <TouchableOpacity onPress={() => removeTag(index)} style={styles.removeTagBtn}>
                                <Icon name="x" size={12} color={Colors.textLight} />
                            </TouchableOpacity>
                        </View>
                    ))}
                <View style={styles.addTagInputContainer}>
                    <TextInput
                        style={styles.addTagInput}
                        value={newTagText}
                        onChangeText={(v) => {
                            // A comma finishes a tag
                            if (v.includes(',')) { addTag(v); return; }
                            setNewTagText(v);
                        }}
                        placeholder="Type a tag and tap +"
                        placeholderTextColor={Colors.textLight}
                        onFocus={() => setTagFocused(true)}
                        onBlur={() => setTagFocused(false)}
                        onSubmitEditing={() => addTag()}
                        blurOnSubmit={false}
                        returnKeyType="done"
                    />
                    <TouchableOpacity
                        onPress={() => addTag()}
                        style={[styles.confirmTagBtn, !newTagText.trim() && { opacity: 0.4 }]}
                        disabled={!newTagText.trim()}
                    >
                        <Icon name="plus" size={18} color={Colors.primary} />
                    </TouchableOpacity>
                </View>
                </View>
                {tagFocused && (
                    <SuggestionList
                        items={matchSuggestions(usedValues.tags, newTagText, { max: 6, exclude: form.tags })}
                        onPick={(t) => addTag(t)}
                    />
                )}

                <AppInput
                    label="Referred By"
                    value={form.referred_by}
                    onChangeText={(v) => setField('referred_by', v)}
                    placeholder="Enter who referred this contact"
                    maxLength={100}
                    error={errors.referred_by}
                />

                {leadSources.length > 0 && (
                    <>
                        <Text style={styles.label}>Lead Source</Text>
                        <View style={styles.followUpChips}>
                            {leadSources.map(s => {
                                const active = form.lead_source_id === s.id;
                                return (
                                    <TouchableOpacity
                                        key={s.id}
                                        style={[styles.followUpChip, active && styles.followUpChipActive]}
                                        onPress={() => setField('lead_source_id', active ? '' : s.id)}
                                    >
                                        <Text style={[styles.followUpChipText, active && { color: Colors.white }]}>{s.name}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </>
                )}

                <View style={styles.divider} />
                <Text style={styles.sectionHeading}>Location</Text>

                <SuggestInput
                    options={countryOptions}
                    label="Country"
                    value={form.country}
                    onChangeText={(v) => setForm(prev => ({ ...prev, country: v }))}
                    placeholder="e.g. India"
                    autoCapitalize="words"
                />
                <SuggestInput
                    options={stateOptions}
                    label="State"
                    value={form.state}
                    onChangeText={(v) => setForm(prev => ({ ...prev, state: v }))}
                    placeholder="e.g. Tamil Nadu"
                    autoCapitalize="words"
                />
                <SuggestInput
                    options={cityOptions}
                    label="City"
                    value={form.city}
                    onChangeText={(v) => setForm(prev => ({ ...prev, city: v }))}
                    placeholder="e.g. Chennai"
                    autoCapitalize="words"
                />
                <SuggestInput
                    options={usedValues.areas}
                    label="Area"
                    value={form.area}
                    onChangeText={(v) => setForm(prev => ({ ...prev, area: v }))}
                    placeholder="e.g. T. Nagar"
                    autoCapitalize="words"
                />

                {customFields.length > 0 && (
                    <>
                        <View style={styles.divider} />
                        <Text style={styles.sectionHeading}>More Details</Text>
                        {customFields.map(field => {
                            const value = form.custom_fields[field.id];
                            const error = errors[`cf_${field.id}`];
                            if (field.type === 'choice') {
                                return (
                                    <View key={field.id} style={{ marginBottom: 12 }}>
                                        <Text style={styles.label}>{field.label}</Text>
                                        <View style={styles.followUpChips}>
                                            {(field.options || []).map(option => {
                                                const active = value === option;
                                                return (
                                                    <TouchableOpacity
                                                        key={option}
                                                        style={[styles.followUpChip, active && styles.followUpChipActive]}
                                                        onPress={() => setCustomValue(field.id, active ? '' : option)}
                                                    >
                                                        <Text style={[styles.followUpChipText, active && { color: Colors.white }]}>{option}</Text>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    </View>
                                );
                            }
                            return (
                                <AppInput
                                    key={field.id}
                                    label={field.label}
                                    value={value === undefined || value === null ? '' : String(value)}
                                    onChangeText={(v) => setCustomValue(field.id, field.type === 'date' ? v.replace(/[^\d-]/g, '').slice(0, 10) : v)}
                                    placeholder={field.type === 'date' ? 'YYYY-MM-DD' : field.type === 'number' ? 'e.g. 50000' : `Enter ${field.label.toLowerCase()}`}
                                    keyboardType={field.type === 'number' ? 'numeric' : field.type === 'date' ? 'numbers-and-punctuation' : 'default'}
                                    maxLength={field.type === 'text' ? 500 : 30}
                                    error={error}
                                />
                            );
                        })}
                    </>
                )}

                {!isEdit && <View style={styles.divider} />}

                {!isEdit && (
                <AppInput
                    label="Notes"
                    value={form.notes}
                    onChangeText={(v) => setField('notes', v)}
                    error={errors.notes}
                    placeholder="Add notes about this contact"
                    multiline
                    maxLength={NOTES_MAX_LENGTH}
                    autoCapitalize="sentences"
                />
                )}
                {!isEdit && <Text style={styles.charCount}>{form.notes.length}/{NOTES_MAX_LENGTH}</Text>}

                <View style={{ height: 40 }} />

                {isEdit && person && (
                    <View style={styles.auditContainer}>
                        <Text style={styles.auditText}>
                            Created: {person.createdAt ? new Date(person.createdAt).toLocaleString() : 'N/A'}
                            {person.Creator ? ` by ${person.Creator.name}` : ''}
                        </Text>
                        {(person.updatedAt && String(person.updatedAt) !== String(person.createdAt)) && (
                            <Text style={styles.auditText}>
                                Last Updated: {new Date(person.updatedAt).toLocaleString()}
                                {person.Updater ? ` by ${person.Updater.name}` : ''}
                            </Text>
                        )}
                    </View>
                )}
                <View style={{ height: 100 }} />
            </ScrollView>

            <View style={styles.bottomContainer}>
                <AppButton
                    title={isEdit ? "Update Contact" : "Create Contact"}
                    onPress={handleSave}
                    loading={loading}
                    style={styles.fixedSaveBtn}
                />
            </View>

            <AppConfirmModal
                visible={modalConfig.visible}
                title={modalConfig.title}
                message={modalConfig.message}
                confirmText={modalConfig.confirmText}
                cancelText={modalConfig.cancelText}
                type={modalConfig.type}
                onConfirm={modalConfig.onConfirm}
                onCancel={modalConfig.onCancel}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: {
        paddingTop: 10,
        paddingHorizontal: 20,
        paddingBottom: 10,
        backgroundColor: Colors.white,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        elevation: 2,
    },
    headerBtn: { padding: 4 },
    title: { fontSize: normalize(18), fontWeight: '700', color: Colors.text },
    content: { padding: 24 },
    followUpChips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        marginBottom: 4,
    },
    followUpChip: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 16,
        backgroundColor: Colors.primary + '12',
        marginRight: 8,
        marginBottom: 8,
    },
    followUpChipActive: {
        backgroundColor: Colors.primary,
    },
    followUpChipText: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.primary,
    },
    label: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.text,
        marginTop: 18,
        marginBottom: 12,
        marginLeft: 4,
    },
    toggleRow: {
        flexDirection: 'row',
        backgroundColor: Colors.border + '50',
        borderRadius: 12,
        padding: 4,
        marginBottom: 16,
    },
    toggleBtn: {
        flex: 1,
        paddingVertical: 10,
        alignItems: 'center',
        borderRadius: 10,
    },
    toggleBtnActive: {
        backgroundColor: Colors.white,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
    },
    toggleText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.textLight,
    },
    toggleTextActive: {
        color: Colors.primary,
    },
    dropdown: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 16,
        backgroundColor: Colors.white,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        marginBottom: 8,
    },
    dropdownValue: {
        fontSize: 14,
        color: Colors.text,
        fontWeight: '600',
    },
    dropdownContent: {
        backgroundColor: Colors.white,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        overflow: 'hidden',
        marginBottom: 16,
        elevation: 3,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
    },
    dropdownItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 14,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    itemText: {
        fontSize: 14,
        color: Colors.text,
        fontWeight: '500',
    },
    statusDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        marginRight: 10,
    },
    emptyItem: {
        padding: 16,
        alignItems: 'center',
    },
    emptyText: {
        fontSize: 12,
        color: Colors.danger,
        fontStyle: 'italic',
    },
    infoBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.primary + '10',
        padding: 12,
        borderRadius: 12,
        marginTop: 10,
    },
    infoText: {
        marginLeft: 8,
        fontSize: 13,
        color: Colors.primary,
        fontWeight: '500',
    },
    divider: {
        height: 1,
        backgroundColor: Colors.border,
        marginVertical: 24,
        opacity: 0.5,
    },
    saveBtn: { marginTop: 20, marginBottom: 20 },
    sectionHeading: {
        fontSize: 16,
        fontWeight: '800',
        color: Colors.text,
        marginLeft: 4,
    },
    charCount: {
        fontSize: 11,
        color: Colors.textLight,
        textAlign: 'right',
        marginRight: 4,
    },
    assigneeSummary: {
        backgroundColor: Colors.primary + '08',
        borderColor: Colors.primary + '40',
    },
    assignMeText: {
        fontSize: 13,
        fontWeight: '700',
        color: Colors.primary,
    },
    hintText: {
        fontSize: 12,
        color: Colors.textLight,
        marginTop: 8,
        marginLeft: 4,
    },
    auditContainer: {
        marginTop: 10,
        padding: 15,
        backgroundColor: Colors.white,
        borderRadius: 12,
        marginBottom: 40,
        borderWidth: 1,
        borderColor: Colors.border,
        borderStyle: 'dashed',
    },
    auditText: {
        fontSize: 10,
        color: Colors.textLight,
        textAlign: 'center',
        lineHeight: 16,
    },
    mobileHint: { fontSize: 12, color: Colors.textLight, marginLeft: 4, marginTop: 4 },
    tagsContainer: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        backgroundColor: Colors.white,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 8,
        alignItems: 'center',
        marginBottom: 6,
    },
    tagChip: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        borderRadius: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        margin: 4,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    tagText: {
        fontSize: 13,
        color: Colors.text,
        fontWeight: '500',
    },
    removeTagBtn: {
        marginLeft: 6,
        padding: 2,
    },
    addTagBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: Colors.border,
        borderStyle: 'dashed',
        margin: 4,
    },
    addTagText: {
        fontSize: 13,
        color: Colors.textLight,
        marginLeft: 4,
    },
    addTagInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.white,
        paddingHorizontal: 6,
        margin: 2,
        flexBasis: '100%',
    },
    addTagInput: {
        flex: 1,
        paddingVertical: 8,
        fontSize: 15,
        color: Colors.text,
    },
    confirmTagBtn: {
        padding: 4,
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
    fixedSaveBtn: {
        marginTop: 0,
    },
    errorBorder: { borderColor: Colors.danger, borderWidth: 1.5 },
    phoneInputContainer: {
        width: '100%',
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        height: 60,
    },
    phoneTextContainer: {
        backgroundColor: Colors.white,
        borderTopRightRadius: 12,
        borderBottomRightRadius: 12,
        paddingVertical: 0,
    },
    phoneInputText: {
        fontSize: 16,
        color: Colors.text,
        height: 60,
    },
    phoneCodeText: {
        fontSize: 16,
        color: Colors.text,
        fontWeight: '600',
    },
});

export default AddUpdatePersonScreen;
