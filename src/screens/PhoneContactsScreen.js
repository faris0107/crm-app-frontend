import React, { useEffect, useMemo, useState } from 'react';
import {
    View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, ActivityIndicator,
    PermissionsAndroid, Platform, Linking, ScrollView,
} from 'react-native';
import Contacts from 'react-native-contacts';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import { isOfflineError, loadOffline, saveOffline } from '../utils/offlineCache';
import { phoneBookNumber, displayMobile } from '../utils/phone';
import { emitPersonChanged } from '../utils/personEvents';
import { SkeletonList } from '../components/Skeleton';
import { appAlert } from '../components/AppAlert';

// The server takes at most this many per request; bigger picks go in parts
const BATCH = 500;

/** One row per phone contact that has a usable number (a mobile number first) */
const readPhoneBook = (list) => {
    const rows = [];
    const seen = new Set();
    for (const c of list) {
        const numbers = (c.phoneNumbers || [])
            .map(p => phoneBookNumber(p.number))
            .filter(Boolean)
            .sort((a, b) => Number(b.mobile) - Number(a.mobile));
        const best = numbers[0];
        if (!best || seen.has(best.e164)) continue;
        seen.add(best.e164);
        const name = (c.displayName || [c.givenName, c.familyName].filter(Boolean).join(' ')).trim();
        rows.push({ key: best.e164, name: name || displayMobile(best.e164), mobile: best.e164, country_code: best.callingCode });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
};

const askPermission = async () => {
    if (Platform.OS !== 'android') return (await Contacts.requestPermission()) === 'authorized';
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS, {
        title: 'Allow access to contacts',
        message: 'To add people from your phone, the app needs to read your contacts. Nothing is added until you pick.',
        buttonPositive: 'Allow',
        buttonNegative: 'Not now',
    });
    if (result === PermissionsAndroid.RESULTS.GRANTED) return true;
    return result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : false;
};

const PhoneContactsScreen = ({ navigation }) => {
    const [phase, setPhase] = useState('loading'); // loading | denied | blocked | ready | done
    const [rows, setRows] = useState([]);
    const [selected, setSelected] = useState(() => new Set());
    const [search, setSearch] = useState('');
    const [sources, setSources] = useState([]);
    const [sourceId, setSourceId] = useState(null);
    const [saving, setSaving] = useState(false);
    const [result, setResult] = useState(null);

    const load = async () => {
        setPhase('loading');
        try {
            const allowed = await askPermission();
            if (allowed !== true) { setPhase(allowed === 'blocked' ? 'blocked' : 'denied'); return; }
            setRows(readPhoneBook(await Contacts.getAllWithoutPhotos()));
            setPhase('ready');
        } catch (e) {
            appAlert('Could not read contacts', 'Please try again.');
            setPhase('denied');
        }
    };

    useEffect(() => {
        load();
        (async () => {
            try {
                const res = await apiClient.get('/lead-sources');
                setSources(res.data || []);
                saveOffline('lead-sources', res.data || []);
            } catch (e) {
                const cached = await loadOffline('lead-sources');
                if (cached?.data) setSources(cached.data);
            }
        })();
    }, []);

    const shown = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return rows;
        const digits = q.replace(/\D/g, '');
        return rows.filter(r => r.name.toLowerCase().includes(q) || (digits && r.mobile.includes(digits)));
    }, [rows, search]);

    const toggle = (key) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });
    const allShownPicked = shown.length > 0 && shown.every(r => selected.has(r.key));
    const toggleAllShown = () => setSelected(prev => {
        const next = new Set(prev);
        shown.forEach(r => (allShownPicked ? next.delete(r.key) : next.add(r.key)));
        return next;
    });

    const add = async () => {
        const picked = rows.filter(r => selected.has(r.key))
            .map(({ name, mobile, country_code }) => ({ name, mobile, country_code }));
        if (!picked.length) return;
        setSaving(true);
        const total = { created: 0, skipped: [] };
        try {
            for (let i = 0; i < picked.length; i += BATCH) {
                const res = await apiClient.post('/people/bulk-create', {
                    contacts: picked.slice(i, i + BATCH),
                    lead_source_id: sourceId,
                });
                total.created += res.data.created || 0;
                total.skipped.push(...(res.data.skipped || []));
            }
            if (total.created) emitPersonChanged(null, { added: total.created });
            setResult(total);
            setPhase('done');
        } catch (error) {
            const partly = total.created ? ` ${total.created} were already added.` : '';
            appAlert(
                'Could not add contacts',
                isOfflineError(error)
                    ? `No internet connection. Adding from phone contacts needs internet.${partly}`
                    : (error.response?.data?.message || 'Please try again.') + partly
            );
        } finally {
            setSaving(false);
        }
    };

    const header = (
        <View style={styles.header}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
                <Icon name="chevron-left" size={24} color={Colors.primary} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Add from Phone</Text>
            <View style={{ width: 32 }} />
        </View>
    );

    if (phase === 'loading') {
        return <View style={styles.container}>{header}<SkeletonList variant="status" count={9} /></View>;
    }

    if (phase === 'denied' || phase === 'blocked') {
        return (
            <View style={styles.container}>
                {header}
                <View style={styles.center}>
                    <Icon name="users" size={40} color={Colors.textLight} />
                    <Text style={styles.centerTitle}>Contacts access needed</Text>
                    <Text style={styles.centerText}>
                        {phase === 'blocked'
                            ? 'Contacts access is turned off for this app. Turn it on in the phone settings (Permissions → Contacts).'
                            : 'Allow access to your contacts to pick the people to add.'}
                    </Text>
                    <TouchableOpacity style={styles.primaryBtn} onPress={phase === 'blocked' ? () => Linking.openSettings() : load}>
                        <Text style={styles.primaryText}>{phase === 'blocked' ? 'Open settings' : 'Allow access'}</Text>
                    </TouchableOpacity>
                </View>
            </View>
        );
    }

    if (phase === 'done') {
        return (
            <View style={styles.container}>
                {header}
                <ScrollView contentContainerStyle={{ padding: 20 }}>
                    <View style={styles.resultCard}>
                        <Icon name="check-circle" size={40} color={Colors.success} />
                        <Text style={styles.resultTitle}>{`${result.created} contacts added`}</Text>
                        {result.skipped.length > 0 && (
                            <Text style={styles.centerText}>{`${result.skipped.length} skipped`}</Text>
                        )}
                    </View>
                    {result.skipped.map((s, i) => (
                        <View key={i} style={styles.skipRow}>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.rowName} numberOfLines={1}>{s.name}</Text>
                                <Text style={styles.rowMobile}>{displayMobile(s.mobile)}</Text>
                            </View>
                            <Text style={styles.skipReason} numberOfLines={2}>{s.reason}</Text>
                        </View>
                    ))}
                    <TouchableOpacity style={[styles.primaryBtn, { alignSelf: 'stretch', marginTop: 20 }]} onPress={() => navigation.goBack()}>
                        <Text style={styles.primaryText}>Done</Text>
                    </TouchableOpacity>
                </ScrollView>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            {header}
            <View style={styles.searchBox}>
                <Icon name="search" size={18} color={Colors.textLight} />
                <TextInput
                    style={styles.searchInput}
                    placeholder="Search name or number"
                    placeholderTextColor={Colors.textLight}
                    value={search}
                    onChangeText={setSearch}
                />
                {!!search && (
                    <TouchableOpacity onPress={() => setSearch('')}>
                        <Icon name="x" size={18} color={Colors.textLight} />
                    </TouchableOpacity>
                )}
            </View>
            <View style={styles.toolbar}>
                <Text style={styles.count}>{`${selected.size} of ${rows.length} selected`}</Text>
                <TouchableOpacity onPress={toggleAllShown} disabled={!shown.length}>
                    <Text style={styles.link}>{allShownPicked ? 'Clear all' : 'Select all'}</Text>
                </TouchableOpacity>
            </View>
            <FlatList
                data={shown}
                keyExtractor={r => r.key}
                initialNumToRender={20}
                windowSize={10}
                contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12 }}
                ListEmptyComponent={
                    <Text style={[styles.centerText, { marginTop: 30 }]}>
                        {rows.length ? 'No contacts match your search.' : 'No contacts with a valid phone number on this phone.'}
                    </Text>
                }
                renderItem={({ item }) => {
                    const on = selected.has(item.key);
                    return (
                        <TouchableOpacity style={styles.row} onPress={() => toggle(item.key)} activeOpacity={0.7}>
                            <View style={[styles.check, on && styles.checkOn]}>
                                {on && <Icon name="check" size={14} color={Colors.white} />}
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.rowName} numberOfLines={1}>{item.name}</Text>
                                <Text style={styles.rowMobile}>{displayMobile(item.mobile)}</Text>
                            </View>
                        </TouchableOpacity>
                    );
                }}
            />
            <View style={styles.footer}>
                {sources.length > 0 && (
                    <>
                        <Text style={styles.footerLabel}>Lead source (optional)</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
                            {sources.map(s => {
                                const on = sourceId === s.id;
                                return (
                                    <TouchableOpacity
                                        key={s.id}
                                        style={[styles.sourceChip, on && styles.sourceChipOn]}
                                        onPress={() => setSourceId(on ? null : s.id)}
                                    >
                                        <Text style={[styles.sourceText, on && { color: Colors.white }]}>{s.name}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </>
                )}
                <TouchableOpacity
                    style={[styles.primaryBtn, { alignSelf: 'stretch' }, (!selected.size || saving) && { opacity: 0.5 }]}
                    onPress={add}
                    disabled={!selected.size || saving}
                >
                    {saving
                        ? <ActivityIndicator color={Colors.white} />
                        : <Text style={styles.primaryText}>{selected.size ? `Add ${selected.size} contacts` : 'Pick contacts to add'}</Text>}
                </TouchableOpacity>
            </View>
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
    searchBox: {
        flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.white, margin: 16, marginBottom: 8,
        borderRadius: 12, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12,
    },
    searchInput: { flex: 1, paddingVertical: 10, paddingHorizontal: 8, fontSize: 15, color: Colors.text },
    toolbar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 8 },
    count: { fontSize: 13, color: Colors.textLight, fontWeight: '600' },
    link: { fontSize: 14, color: Colors.primary, fontWeight: '700' },
    row: {
        flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.white, borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 10, marginBottom: 6,
    },
    check: {
        width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: Colors.border,
        alignItems: 'center', justifyContent: 'center', marginRight: 12,
    },
    checkOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    rowName: { fontSize: 15, fontWeight: '600', color: Colors.text },
    rowMobile: { fontSize: 13, color: Colors.textLight, marginTop: 2 },
    footer: { backgroundColor: Colors.white, padding: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: Colors.border },
    footerLabel: { fontSize: 12, fontWeight: '700', color: Colors.textLight, marginBottom: 8 },
    sourceChip: { borderWidth: 1, borderColor: Colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
    sourceChipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    sourceText: { fontSize: 13, fontWeight: '600', color: Colors.text },
    primaryBtn: {
        backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 24,
        alignItems: 'center', marginTop: 16,
    },
    primaryText: { color: Colors.white, fontSize: 16, fontWeight: '700' },
    center: { alignItems: 'center', padding: 32 },
    centerTitle: { fontSize: 18, fontWeight: '700', color: Colors.text, marginTop: 14 },
    centerText: { fontSize: 14, color: Colors.textLight, textAlign: 'center', lineHeight: 20, marginTop: 8 },
    resultCard: { alignItems: 'center', backgroundColor: Colors.white, borderRadius: 16, padding: 24, marginBottom: 16 },
    resultTitle: { fontSize: 20, fontWeight: '700', color: Colors.text, marginTop: 10 },
    skipRow: {
        flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.white, borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 10, marginBottom: 6,
    },
    skipReason: { fontSize: 12, color: Colors.danger, fontWeight: '600', maxWidth: '45%', textAlign: 'right', marginLeft: 8 },
});

export default PhoneContactsScreen;
