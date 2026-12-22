import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, Switch, ActivityIndicator, RefreshControl } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import { SkeletonList } from '../components/Skeleton';
import { appAlert } from '../components/AppAlert';

const NAME_MAX = 100;

/** Admins manage where contacts come from (Referral, Walk-in, Facebook...), per company */
const ManageLeadSourcesScreen = ({ navigation }) => {
    const [sources, setSources] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [noCompany, setNoCompany] = useState(false);
    const [newName, setNewName] = useState('');
    const [adding, setAdding] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [editName, setEditName] = useState('');
    const [busyId, setBusyId] = useState(null);

    const load = useCallback(async () => {
        try {
            const user = JSON.parse((await AsyncStorage.getItem('user')) || '{}');
            const activeId = await AsyncStorage.getItem('activeCompanyId');
            // A system admin manages the lead sources of the company they switched to
            if (!user.entity_id && (!activeId || activeId === 'null')) {
                setNoCompany(true);
                return;
            }
            const res = await apiClient.get('/lead-sources?all=true');
            setSources(res.data || []);
        } catch (error) {
            appAlert('Error', error.response?.data?.message || 'Could not load lead sources');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const add = async () => {
        const name = newName.trim();
        if (!name) return;
        setAdding(true);
        try {
            const res = await apiClient.post('/lead-sources', { name });
            setSources(prev => [...prev, res.data]);
            setNewName('');
        } catch (error) {
            appAlert('Could not add', error.response?.data?.message || 'Please try again.');
        } finally {
            setAdding(false);
        }
    };

    const update = async (source, changes) => {
        setBusyId(source.id);
        try {
            const res = await apiClient.put(`/lead-sources/${source.id}`, changes);
            setSources(prev => prev.map(s => (s.id === source.id ? res.data : s)));
            setEditingId(null);
        } catch (error) {
            appAlert('Could not save', error.response?.data?.message || 'Please try again.');
        } finally {
            setBusyId(null);
        }
    };

    const remove = (source) => appAlert(
        'Delete lead source',
        `Delete "${source.name}"? Contacts that already have it keep showing it, but it can't be picked any more.`,
        [
            { text: 'Cancel' },
            {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                    setBusyId(source.id);
                    try {
                        await apiClient.delete(`/lead-sources/${source.id}`);
                        setSources(prev => prev.filter(s => s.id !== source.id));
                    } catch (error) {
                        appAlert('Could not delete', error.response?.data?.message || 'Please try again.');
                    } finally {
                        setBusyId(null);
                    }
                },
            },
        ]
    );

    const renderItem = ({ item }) => {
        const editing = editingId === item.id;
        return (
            <View style={[styles.row, !item.active && styles.rowOff]}>
                {editing ? (
                    <TextInput
                        style={styles.editInput}
                        value={editName}
                        onChangeText={setEditName}
                        maxLength={NAME_MAX}
                        autoFocus
                        onSubmitEditing={() => update(item, { name: editName })}
                    />
                ) : (
                    <Text style={[styles.name, !item.active && styles.nameOff]} numberOfLines={1}>{item.name}</Text>
                )}
                {busyId === item.id ? (
                    <ActivityIndicator size="small" color={Colors.primary} />
                ) : editing ? (
                    <>
                        <TouchableOpacity style={styles.iconBtn} onPress={() => update(item, { name: editName })}>
                            <Icon name="check" size={20} color={Colors.success} />
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.iconBtn} onPress={() => setEditingId(null)}>
                            <Icon name="x" size={20} color={Colors.textLight} />
                        </TouchableOpacity>
                    </>
                ) : (
                    <>
                        <Switch
                            value={!!item.active}
                            onValueChange={(v) => update(item, { active: v })}
                            trackColor={{ true: Colors.primary + '80', false: Colors.border }}
                            thumbColor={item.active ? Colors.primary : '#f4f3f4'}
                        />
                        <TouchableOpacity style={styles.iconBtn} onPress={() => { setEditingId(item.id); setEditName(item.name); }}>
                            <Icon name="edit-2" size={17} color={Colors.primary} />
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.iconBtn} onPress={() => remove(item)}>
                            <Icon name="trash-2" size={17} color={Colors.danger} />
                        </TouchableOpacity>
                    </>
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
                <Text style={styles.headerTitle}>Lead Sources</Text>
                <View style={{ width: 32 }} />
            </View>

            {noCompany ? (
                <View style={styles.empty}>
                    <Icon name="briefcase" size={36} color={Colors.textLight} />
                    <Text style={styles.emptyText}>Lead sources belong to a company. Switch to a company first (Profile → Switch company).</Text>
                </View>
            ) : (
                <>
                    <Text style={styles.help}>Where your contacts come from. Staff pick one when adding a contact; the Reports screen counts contacts per source.</Text>
                    <View style={styles.addRow}>
                        <TextInput
                            style={styles.addInput}
                            placeholder="New lead source, e.g. YouTube"
                            placeholderTextColor={Colors.textLight}
                            value={newName}
                            onChangeText={setNewName}
                            maxLength={NAME_MAX}
                            onSubmitEditing={add}
                        />
                        <TouchableOpacity style={[styles.addBtn, !newName.trim() && { opacity: 0.5 }]} onPress={add} disabled={adding || !newName.trim()}>
                            {adding ? <ActivityIndicator size="small" color={Colors.white} /> : <Icon name="plus" size={20} color={Colors.white} />}
                        </TouchableOpacity>
                    </View>
                    {loading ? (
                        <SkeletonList variant="status" count={6} />
                    ) : (
                        <FlatList
                            data={sources}
                            keyExtractor={s => s.id}
                            renderItem={renderItem}
                            contentContainerStyle={{ padding: 16, paddingTop: 4 }}
                            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
                            ListEmptyComponent={<Text style={styles.emptyText}>No lead sources yet. Add one above.</Text>}
                        />
                    )}
                </>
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
    help: { fontSize: 13, color: Colors.textLight, lineHeight: 19, paddingHorizontal: 16, paddingTop: 14 },
    addRow: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingBottom: 10 },
    addInput: {
        flex: 1, backgroundColor: Colors.white, borderRadius: 12, borderWidth: 1, borderColor: Colors.border,
        paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, color: Colors.text,
    },
    addBtn: {
        width: 46, height: 46, borderRadius: 12, backgroundColor: Colors.primary,
        alignItems: 'center', justifyContent: 'center', marginLeft: 10,
    },
    row: {
        flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.white, borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8, minHeight: 54,
    },
    rowOff: { backgroundColor: '#F8FAFC' },
    name: { flex: 1, fontSize: 15, fontWeight: '600', color: Colors.text },
    nameOff: { color: Colors.textLight },
    editInput: {
        flex: 1, fontSize: 15, color: Colors.text, borderBottomWidth: 1.5, borderBottomColor: Colors.primary, paddingVertical: 4,
    },
    iconBtn: { padding: 8, marginLeft: 4 },
    empty: { alignItems: 'center', padding: 32, gap: 12 },
    emptyText: { fontSize: 14, color: Colors.textLight, textAlign: 'center', lineHeight: 20, marginTop: 20 },
});

export default ManageLeadSourcesScreen;
