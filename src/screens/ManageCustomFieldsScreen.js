import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, Modal, Switch, ActivityIndicator, RefreshControl } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import { SkeletonList } from '../components/Skeleton';
import { appAlert } from '../components/AppAlert';

const LABEL_MAX = 60;
export const FIELD_TYPES = [
    { key: 'text', label: 'Text', icon: 'type', hint: 'Any words, e.g. Parent name' },
    { key: 'number', label: 'Number', icon: 'hash', hint: 'e.g. Budget' },
    { key: 'date', label: 'Date', icon: 'calendar', hint: 'e.g. Joining date' },
    { key: 'choice', label: 'Choice', icon: 'list', hint: 'Pick from a list, e.g. Course interested. Can be used as a filter.' },
];
const typeOf = (key) => FIELD_TYPES.find(t => t.key === key) || FIELD_TYPES[0];

/** Admins add their company's own contact fields ("Course interested", "Budget"...) */
const ManageCustomFieldsScreen = ({ navigation }) => {
    const [fields, setFields] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [noCompany, setNoCompany] = useState(false);
    const [editing, setEditing] = useState(null); // { id?, label, type, optionsText }
    const [saving, setSaving] = useState(false);
    const [busyId, setBusyId] = useState(null);

    const load = useCallback(async () => {
        try {
            const user = JSON.parse((await AsyncStorage.getItem('user')) || '{}');
            const activeId = await AsyncStorage.getItem('activeCompanyId');
            if (!user.entity_id && (!activeId || activeId === 'null')) {
                setNoCompany(true);
                return;
            }
            const res = await apiClient.get('/custom-fields?all=true');
            setFields(res.data || []);
        } catch (error) {
            appAlert('Error', error.response?.data?.message || 'Could not load fields');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const save = async () => {
        setSaving(true);
        try {
            const payload = { label: editing.label };
            if (editing.type === 'choice') payload.options = editing.optionsText.split(/[,\n]/);
            if (editing.id) {
                const res = await apiClient.put(`/custom-fields/${editing.id}`, payload);
                setFields(prev => prev.map(f => (f.id === editing.id ? res.data : f)));
            } else {
                const res = await apiClient.post('/custom-fields', { ...payload, type: editing.type });
                setFields(prev => [...prev, res.data]);
            }
            setEditing(null);
        } catch (error) {
            appAlert('Could not save', error.response?.data?.message || 'Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const toggle = async (field, active) => {
        setBusyId(field.id);
        try {
            const res = await apiClient.put(`/custom-fields/${field.id}`, { active });
            setFields(prev => prev.map(f => (f.id === field.id ? res.data : f)));
        } catch (error) {
            appAlert('Could not save', error.response?.data?.message || 'Please try again.');
        } finally {
            setBusyId(null);
        }
    };

    const remove = (field) => appAlert(
        'Delete field',
        `Delete "${field.label}"? It disappears from all contacts. To hide it for a while instead, switch it off.`,
        [
            { text: 'Cancel' },
            {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                    setBusyId(field.id);
                    try {
                        await apiClient.delete(`/custom-fields/${field.id}`);
                        setFields(prev => prev.filter(f => f.id !== field.id));
                    } catch (error) {
                        appAlert('Could not delete', error.response?.data?.message || 'Please try again.');
                    } finally {
                        setBusyId(null);
                    }
                },
            },
        ]
    );

    const canSave = editing && editing.label.trim() && (editing.type !== 'choice' || editing.optionsText.split(/[,\n]/).some(o => o.trim()));

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
                    <Icon name="chevron-left" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Custom Fields</Text>
                {noCompany ? <View style={{ width: 36 }} /> : (
                    <TouchableOpacity
                        style={styles.addBtn}
                        onPress={() => setEditing({ label: '', type: 'text', optionsText: '' })}
                        accessibilityLabel="Add field"
                    >
                        <Icon name="plus" size={20} color={Colors.white} />
                    </TouchableOpacity>
                )}
            </View>

            {noCompany ? (
                <Text style={styles.empty}>Fields belong to a company. Switch to a company first (Profile → Switch company).</Text>
            ) : loading ? (
                <SkeletonList variant="status" count={4} />
            ) : (
                <FlatList
                    data={fields}
                    keyExtractor={f => f.id}
                    contentContainerStyle={{ padding: 16 }}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
                    ListHeaderComponent={
                        <Text style={styles.help}>Extra details your company keeps for each contact. They show on the contact form and page, and in Excel download and upload. Choice fields can be used as filters.</Text>
                    }
                    ListEmptyComponent={<Text style={styles.empty}>No fields yet. Tap + to add one, e.g. "Course interested".</Text>}
                    renderItem={({ item }) => {
                        const type = typeOf(item.type);
                        return (
                            <View style={[styles.card, !item.active && { backgroundColor: '#F8FAFC' }]}>
                                <View style={styles.cardTop}>
                                    <View style={styles.typeIcon}><Icon name={type.icon} size={15} color={Colors.primary} /></View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.cardTitle, !item.active && { color: Colors.textLight }]} numberOfLines={1}>{item.label}</Text>
                                        <Text style={styles.cardSub} numberOfLines={2}>
                                            {type.label}{item.type === 'choice' && item.options?.length ? ` · ${item.options.join(', ')}` : ''}
                                        </Text>
                                    </View>
                                    {busyId === item.id ? <ActivityIndicator size="small" color={Colors.primary} /> : (
                                        <Switch
                                            value={!!item.active}
                                            onValueChange={(v) => toggle(item, v)}
                                            trackColor={{ true: Colors.primary + '80', false: Colors.border }}
                                            thumbColor={item.active ? Colors.primary : '#f4f3f4'}
                                        />
                                    )}
                                </View>
                                <View style={styles.cardActions}>
                                    <TouchableOpacity
                                        style={styles.actionBtn}
                                        onPress={() => setEditing({ id: item.id, label: item.label, type: item.type, optionsText: (item.options || []).join(', ') })}
                                    >
                                        <Icon name="edit-2" size={14} color={Colors.primary} />
                                        <Text style={styles.actionText}>Edit</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity style={styles.actionBtn} onPress={() => remove(item)}>
                                        <Icon name="trash-2" size={14} color={Colors.danger} />
                                        <Text style={[styles.actionText, { color: Colors.danger }]}>Delete</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>
                        );
                    }}
                />
            )}

            <Modal visible={!!editing} transparent animationType="slide" onRequestClose={() => setEditing(null)}>
                <View style={styles.overlay}>
                    <View style={styles.sheet}>
                        <View style={styles.sheetHeader}>
                            <Text style={styles.sheetTitle}>{editing?.id ? 'Edit field' : 'New field'}</Text>
                            <TouchableOpacity onPress={() => setEditing(null)} accessibilityLabel="Close">
                                <Icon name="x" size={22} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        <Text style={styles.label}>Field name</Text>
                        <TextInput
                            style={styles.input}
                            value={editing?.label || ''}
                            onChangeText={(v) => setEditing(prev => ({ ...prev, label: v }))}
                            placeholder="e.g. Course interested"
                            placeholderTextColor={Colors.textLight}
                            maxLength={LABEL_MAX}
                        />
                        <Text style={styles.label}>Type</Text>
                        {editing?.id ? (
                            <Text style={styles.fixedType}>{typeOf(editing.type).label} (can't be changed)</Text>
                        ) : (
                            <View style={styles.types}>
                                {FIELD_TYPES.map(t => {
                                    const on = editing?.type === t.key;
                                    return (
                                        <TouchableOpacity key={t.key} style={[styles.typeChip, on && styles.typeChipOn]} onPress={() => setEditing(prev => ({ ...prev, type: t.key }))}>
                                            <Icon name={t.icon} size={14} color={on ? Colors.white : Colors.primary} />
                                            <Text style={[styles.typeChipText, on && { color: Colors.white }]}>{t.label}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        )}
                        {!editing?.id && <Text style={styles.hint}>{typeOf(editing?.type).hint}</Text>}
                        {editing?.type === 'choice' && (
                            <>
                                <Text style={styles.label}>Choices</Text>
                                <TextInput
                                    style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
                                    value={editing.optionsText}
                                    onChangeText={(v) => setEditing(prev => ({ ...prev, optionsText: v }))}
                                    placeholder="BCA, MBA, B.Com"
                                    placeholderTextColor={Colors.textLight}
                                    multiline
                                />
                                <Text style={styles.hint}>Separate with commas or new lines.</Text>
                            </>
                        )}
                        <TouchableOpacity style={[styles.saveBtn, (!canSave || saving) && { opacity: 0.5 }]} onPress={save} disabled={!canSave || saving}>
                            {saving ? <ActivityIndicator color={Colors.white} /> : <Text style={styles.saveText}>Save</Text>}
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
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
    addBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
    help: { fontSize: 13, color: Colors.textLight, lineHeight: 19, marginBottom: 12 },
    empty: { fontSize: 14, color: Colors.textLight, textAlign: 'center', lineHeight: 20, padding: 24 },
    card: { backgroundColor: Colors.white, borderRadius: 14, padding: 14, marginBottom: 10 },
    cardTop: { flexDirection: 'row', alignItems: 'center' },
    typeIcon: {
        width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.primary + '12',
        alignItems: 'center', justifyContent: 'center', marginRight: 10,
    },
    cardTitle: { fontSize: 15, fontWeight: '700', color: Colors.text },
    cardSub: { fontSize: 12, color: Colors.textLight, marginTop: 2 },
    cardActions: { flexDirection: 'row', marginTop: 10, gap: 16, paddingLeft: 42 },
    actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 },
    actionText: { fontSize: 13, fontWeight: '700', color: Colors.primary },
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: Colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 28 },
    sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    sheetTitle: { fontSize: 18, fontWeight: '700', color: Colors.text },
    label: { fontSize: 13, fontWeight: '700', color: Colors.text, marginTop: 12, marginBottom: 6 },
    input: {
        borderWidth: 1, borderColor: Colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
        fontSize: 15, color: Colors.text, backgroundColor: Colors.background,
    },
    types: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    typeChip: {
        flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: Colors.primary + '40',
        borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7,
    },
    typeChipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    typeChipText: { fontSize: 13, fontWeight: '700', color: Colors.primary },
    fixedType: { fontSize: 14, color: Colors.textLight },
    hint: { fontSize: 12, color: Colors.textLight, marginTop: 6, lineHeight: 17 },
    saveBtn: { backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 18 },
    saveText: { color: Colors.white, fontSize: 16, fontWeight: '700' },
});

export default ManageCustomFieldsScreen;
