import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import apiClient from '../api/client';
import { setTemplatePicker } from '../utils/contactActions';
import { fillTemplate, templateValues } from '../utils/messageTemplates';
import { saveOffline, loadOffline } from '../utils/offlineCache';

const cacheKey = (entityId) => `message-templates:${entityId || 'own'}`;

/**
 * Before WhatsApp opens, offers the company's message templates with the contact's
 * name filled in (or a blank message). Without templates, WhatsApp opens straight away.
 */
const WhatsAppTemplateHost = () => {
    const [request, setRequest] = useState(null); // { person, done }
    const [templates, setTemplates] = useState(null);
    const [values, setValues] = useState({});
    const requestRef = useRef(null);

    useEffect(() => {
        setTemplatePicker(async (person, done) => {
            const key = cacheKey(person.entity_id);
            const cached = await loadOffline(key);
            const fetchList = apiClient.get('/message-templates', {
                headers: person.entity_id ? { 'X-Company-Context': person.entity_id } : {},
                skipErrorScreen: true,
            }).then(res => {
                saveOffline(key, res.data || []);
                return res.data || [];
            });
            let list = cached?.data;
            if (!list) {
                try { list = await fetchList; } catch (e) { list = []; }
            } else {
                // Shown from the phone's copy at once; refreshed for next time
                fetchList.catch(() => {});
            }
            if (!list.length) { done(''); return; }
            setValues(await templateValues(person));
            setTemplates(list);
            requestRef.current = { person, done };
            setRequest({ person, done });
        });
        return () => setTemplatePicker(null);
    }, []);

    const pick = (text) => {
        const current = requestRef.current;
        requestRef.current = null;
        setRequest(null);
        if (current) current.done(text);
    };

    return (
        <Modal visible={!!request} transparent animationType="slide" onRequestClose={() => { requestRef.current = null; setRequest(null); }}>
            <View style={styles.overlay}>
                <View style={styles.sheet}>
                    <View style={styles.header}>
                        <Text style={styles.title}>Send on WhatsApp</Text>
                        <TouchableOpacity onPress={() => { requestRef.current = null; setRequest(null); }} accessibilityLabel="Close">
                            <Icon name="x" size={22} color={Colors.text} />
                        </TouchableOpacity>
                    </View>
                    <Text style={styles.sub} numberOfLines={1}>{request?.person?.name}</Text>
                    {!templates ? <ActivityIndicator color={Colors.primary} style={{ margin: 20 }} /> : (
                        <ScrollView style={{ maxHeight: 420 }}>
                            {templates.map(tpl => {
                                const text = fillTemplate(tpl.body, values);
                                return (
                                    <TouchableOpacity key={tpl.id} style={styles.item} onPress={() => pick(text)}>
                                        <Text style={styles.itemTitle}>{tpl.title}</Text>
                                        <Text style={styles.itemBody} numberOfLines={3}>{text}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                            <TouchableOpacity style={[styles.item, styles.blank]} onPress={() => pick('')}>
                                <Icon name="edit-3" size={16} color={Colors.textLight} />
                                <Text style={styles.blankText}>Blank message</Text>
                            </TouchableOpacity>
                        </ScrollView>
                    )}
                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: Colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 28 },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    title: { fontSize: 18, fontWeight: '700', color: Colors.text },
    sub: { fontSize: 14, color: Colors.textLight, marginTop: 2, marginBottom: 12 },
    item: { borderWidth: 1, borderColor: Colors.border, borderRadius: 14, padding: 14, marginBottom: 10 },
    itemTitle: { fontSize: 15, fontWeight: '700', color: '#15803D', marginBottom: 4 },
    itemBody: { fontSize: 14, color: Colors.text, lineHeight: 20 },
    blank: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    blankText: { fontSize: 15, fontWeight: '600', color: Colors.textLight },
});

export default WhatsAppTemplateHost;
