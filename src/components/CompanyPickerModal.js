import React from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';

/**
 * Lets a person who belongs to several companies choose which one to work in.
 * companies: [{ entity_id, name, code, role }]
 */
const CompanyPickerModal = ({
    visible, companies = [], currentEntityId, onSelect, onCancel, loadingEntityId,
    title = 'Choose a company',
}) => (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
        <View style={styles.overlay}>
            <View style={styles.sheet}>
                <View style={styles.headerRow}>
                    <Text style={styles.title}>{title}</Text>
                    {onCancel && (
                        <TouchableOpacity onPress={onCancel} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                            <Icon name="x" size={22} color={Colors.text} />
                        </TouchableOpacity>
                    )}
                </View>
                <Text style={styles.subtitle}>Your account has access to more than one company.</Text>

                <ScrollView style={{ maxHeight: 360 }}>
                    {companies.map(c => {
                        const isCurrent = (c.entity_id || null) === (currentEntityId || null);
                        const isLoading = loadingEntityId !== undefined && (loadingEntityId || null) === (c.entity_id || null);
                        return (
                            <TouchableOpacity
                                key={c.entity_id || 'system'}
                                style={[styles.item, isCurrent && styles.itemCurrent]}
                                onPress={() => !isCurrent && onSelect(c)}
                                disabled={isCurrent || loadingEntityId !== undefined}
                            >
                                <View style={styles.itemIcon}>
                                    <Icon name={c.entity_id ? 'briefcase' : 'globe'} size={18} color={Colors.primary} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.itemName} numberOfLines={1}>{c.name}</Text>
                                    <Text style={styles.itemMeta}>{c.role}{c.code ? ` · ${c.code}` : ''}</Text>
                                </View>
                                {isLoading ? (
                                    <ActivityIndicator size="small" color={Colors.primary} />
                                ) : isCurrent ? (
                                    <Text style={styles.currentText}>Current</Text>
                                ) : (
                                    <Icon name="chevron-right" size={18} color={Colors.textLight} />
                                )}
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            </View>
        </View>
    </Modal>
);

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'flex-end',
    },
    sheet: {
        backgroundColor: Colors.white,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 24,
        paddingBottom: 40,
    },
    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    title: {
        fontSize: 20,
        fontWeight: '800',
        color: Colors.text,
    },
    subtitle: {
        fontSize: 13,
        color: Colors.textLight,
        marginTop: 6,
        marginBottom: 16,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 14,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: Colors.border,
        marginBottom: 10,
    },
    itemCurrent: {
        borderColor: Colors.primary,
        backgroundColor: Colors.primary + '08',
    },
    itemIcon: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: Colors.primary + '15',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    itemName: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.text,
    },
    itemMeta: {
        fontSize: 12,
        color: Colors.textLight,
        marginTop: 2,
    },
    currentText: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.primary,
    },
});

export default CompanyPickerModal;
