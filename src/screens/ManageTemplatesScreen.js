import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, Modal, ActivityIndicator, RefreshControl } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import { SkeletonList } from '../components/Skeleton';
import { appAlert } from '../components/AppAlert';
import { PLACEHOLDERS, fillTemplate } from '../utils/messageTemplates';

const TITLE_MAX = 60;
const BODY_MAX = 1000;
const SAMPLE = { name: 'Priya', my_name: 'Umar', company: 'Your company' };

/** Admins write the company's WhatsApp messages; staff pick one when messaging a contact */
const ManageTemplatesScreen = ({ navigation }) => {
    const [templates, setTemplates] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [noCompany, setNoCompany] = useState(false);
    const [editing, setEditing] = useState(null); // { id?, title, body }
    const [selection, setSelection] = useState({ start: 0, end: 0 });
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        try {
            const user = JSON.parse((await AsyncStorage.getItem('user')) || '{}');
            const activeId = await AsyncStorage.getItem('activeCompanyId');
            if (!user.entity_id && (!activeId || activeId === 'null')) {
                setNoCompany(true);
                return;
            }
            const res = await apiClient.get('/message-templates');
            setTemplates(res.data || []);
        } catch (error) {
            appAlert('Error', error.response?.data?.message || 'Could not load templates');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const insert = (key) => {
        const body = editing.body || '';
        const { start, end } = selection;
        const next = (body.slice(0, start) + key + body.slice(end)).slice(0, BODY_MAX);
        setEditing(prev => ({ ...prev, body: next }));
        setSelection({ start: start + key.length, end: start + key.length });
    };

    const save = async () => {
        setSaving(true);
        try {
            const payload = { title: editing.title, body: editing.body };
            if (editing.id) {
                const res = await apiClient.put(`/message-templates/${editing.id}`, payload);
                setTemplates(prev => prev.map(t => (t.id === editing.id ? res.data : t)));
            } else {
                const res = await apiClient.post('/message-templates', payload);
                setTemplates(prev => [...prev, res.data]);
            }
            setEditing(null);
        } catch (error) {
            appAlert('Could not save', error.response?.data?.message || 'Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const remove = (tpl) => appAlert('Delete template', `Delete "${tpl.title}"?`, [
        { text: 'Cancel' },
        {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
                try {
                    await apiClient.delete(`/message-templates/${tpl.id}`);
                    setTemplates(prev => prev.filter(t => t.id !== tpl.id));
                } catch (error) {
                    appAlert('Could not delete', error.response?.data?.message || 'Please try again.');
                }
            },
        },
    ]);

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
                    <Icon name="chevron-left" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>WhatsApp Templates</Text>
                {noCompany ? <View style={{ width: 36 }} /> : (
                    <TouchableOpacity
                        style={styles.addBtn}
                        onPress={() => { setEditing({ title: '', body: '' }); setSelection({ start: 0, end: 0 }); }}
                        accessibilityLabel="Add template"
                    >
                        <Icon name="plus" size={20} color={Colors.white} />
                    </TouchableOpacity>
                )}
            </View>

            {noCompany ? (
                <Text style={styles.empty}>Templates belong to a company. Switch to a company first (Profile → Switch company).</Text>
            ) : loading ? (
                <SkeletonList variant="status" count={4} />
            ) : (
                <FlatList
                    data={templates}
                    keyExtractor={t => t.id}
                    contentContainerStyle={{ padding: 16 }}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
                    ListHeaderComponent={
                        <Text style={styles.help}>Staff pick one of these when they tap WhatsApp on a contact. {'{name}'} becomes the contact's name, {'{my_name}'} the staff member's name, {'{company}'} the company.</Text>
                    }
                    ListEmptyComponent={<Text style={styles.empty}>No templates yet. Tap + to add one.</Text>}
                    renderItem={({ item }) => (
                        <View style={styles.card}>
                            <View style={styles.cardTop}>
                                <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
                                <TouchableOpacity style={styles.iconBtn} onPress={() => { setEditing({ ...item }); setSelection({ start: item.body.length, end: item.body.length }); }} accessibilityLabel="Edit template">
                                    <Icon name="edit-2" size={17} color={Colors.primary} />
                                </TouchableOpacity>
                                <TouchableOpacity style={styles.iconBtn} onPress={() => remove(item)} accessibilityLabel="Delete template">
                                    <Icon name="trash-2" size={17} color={Colors.danger} />
                                </TouchableOpacity>
                            </View>
                            <Text style={styles.cardBody}>{item.body}</Text>
                        </View>
                    )}
                />
            )}

            <Modal visible={!!editing} transparent animationType="slide" onRequestClose={() => setEditing(null)}>
                <View style={styles.overlay}>
                    <View style={styles.sheet}>
                        <View style={styles.sheetHeader}>
                            <Text style={styles.sheetTitle}>{editing?.id ? 'Edit template' : 'New template'}</Text>
                            <TouchableOpacity onPress={() => setEditing(null)} accessibilityLabel="Close">
                                <Icon name="x" size={22} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        <Text style={styles.label}>Name</Text>
                        <TextInput
                            style={styles.input}
                            value={editing?.title || ''}
                            onChangeText={(v) => setEditing(prev => ({ ...prev, title: v }))}
                            placeholder="e.g. Fee details"
                            placeholderTextColor={Colors.textLight}
                            maxLength={TITLE_MAX}
                        />
                        <Text style={styles.label}>Message</Text>
                        <TextInput
                            style={[styles.input, styles.bodyInput]}
                            value={editing?.body || ''}
                            onChangeText={(v) => setEditing(prev => ({ ...prev, body: v }))}
                            onSelectionChange={(e) => setSelection(e.nativeEvent.selection)}
                            placeholder="Hello {name}, ..."
                            placeholderTextColor={Colors.textLight}
                            maxLength={BODY_MAX}
                            multiline
                        />
                        <View style={styles.chips}>
                            {PLACEHOLDERS.map(p => (
                                <TouchableOpacity key={p.key} style={styles.chip} onPress={() => insert(p.key)}>
                                    <Icon name="plus" size={12} color={Colors.primary} />
                                    <Text style={styles.chipText}>{p.label}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                        {!!editing?.body && (
                            <View style={styles.preview}>
                                <Text style={styles.previewLabel}>Preview</Text>
                                <Text style={styles.previewText}>{fillTemplate(editing.body, SAMPLE)}</Text>
                            </View>
                        )}
                        <TouchableOpacity
                            style={[styles.saveBtn, (!editing?.title?.trim() || !editing?.body?.trim() || saving) && { opacity: 0.5 }]}
                            onPress={save}
                            disabled={!editing?.title?.trim() || !editing?.body?.trim() || saving}
                        >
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
    cardTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: Colors.text },
    cardBody: { fontSize: 14, color: Colors.textLight, lineHeight: 20, marginTop: 6 },
    iconBtn: { padding: 6, marginLeft: 4 },
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: Colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 28 },
    sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    sheetTitle: { fontSize: 18, fontWeight: '700', color: Colors.text },
    label: { fontSize: 13, fontWeight: '700', color: Colors.text, marginTop: 10, marginBottom: 6 },
    input: {
        borderWidth: 1, borderColor: Colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
        fontSize: 15, color: Colors.text, backgroundColor: Colors.background,
    },
    bodyInput: { minHeight: 110, maxHeight: 180, textAlignVertical: 'top' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    chip: {
        flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6,
        backgroundColor: Colors.primary + '12',
    },
    chipText: { fontSize: 12, fontWeight: '700', color: Colors.primary },
    preview: { backgroundColor: '#DCFCE7', borderRadius: 12, padding: 12, marginTop: 12 },
    previewLabel: { fontSize: 11, fontWeight: '700', color: '#15803D', marginBottom: 4 },
    previewText: { fontSize: 14, color: Colors.text, lineHeight: 20 },
    saveBtn: { backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
    saveText: { color: Colors.white, fontSize: 16, fontWeight: '700' },
});

export default ManageTemplatesScreen;
