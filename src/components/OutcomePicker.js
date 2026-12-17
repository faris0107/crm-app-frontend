import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import { moderateScale, normalize } from '../theme/Scaling';
import { FieldError } from './FormField';
import { OUTCOME_MAX_LENGTH } from '../utils/contactStatus';

/**
 * Chips for a call / message outcome, plus "Other" with a text box for a custom value.
 *
 * instant=false (forms): every change calls onChange(value) and the form saves later.
 * instant=true (contact page): tapping a chip saves at once; "Other" saves with its Save button.
 * value '' / null = not set.
 */
const OutcomePicker = ({ options, value, onChange, instant = false, saving = false, disabled = false, placeholder }) => {
    const isCustom = !!value && !options.includes(value);
    const [otherOpen, setOtherOpen] = useState(isCustom);
    const [otherText, setOtherText] = useState(isCustom ? value : '');
    const [error, setError] = useState('');

    // Keep in step when the saved value changes (e.g. after a reload)
    useEffect(() => {
        const custom = !!value && !options.includes(value);
        if (custom) {
            setOtherOpen(true);
            setOtherText(value);
        } else if (instant) {
            setOtherOpen(false);
            setOtherText('');
        }
    }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

    const pick = (option) => {
        setError('');
        setOtherOpen(false);
        setOtherText('');
        onChange(value === option ? '' : option); // tapping the selected chip clears it
    };

    const openOther = () => {
        setError('');
        setOtherOpen(true);
        if (!instant) onChange(otherText.trim());
    };

    const typeOther = (text) => {
        setError('');
        setOtherText(text);
        if (!instant) onChange(text.trim());
    };

    const saveOther = () => {
        const text = otherText.trim();
        if (!text) {
            setError('Type the status, or pick one of the options above');
            return;
        }
        onChange(text);
    };

    return (
        <View>
            <View style={styles.chips}>
                {options.map(option => {
                    const active = value === option;
                    return (
                        <TouchableOpacity
                            key={option}
                            style={[styles.chip, active && styles.chipActive]}
                            onPress={() => pick(option)}
                            disabled={disabled || saving}
                        >
                            {active && <Icon name="check" size={12} color={Colors.white} style={{ marginRight: 4 }} />}
                            <Text style={[styles.chipText, active && styles.chipTextActive]}>{option}</Text>
                        </TouchableOpacity>
                    );
                })}
                <TouchableOpacity
                    style={[styles.chip, (otherOpen || isCustom) && styles.chipActive]}
                    onPress={openOther}
                    disabled={disabled || saving}
                >
                    <Icon name="edit-3" size={12} color={(otherOpen || isCustom) ? Colors.white : Colors.textLight} style={{ marginRight: 4 }} />
                    <Text style={[styles.chipText, (otherOpen || isCustom) && styles.chipTextActive]}>Other</Text>
                </TouchableOpacity>
                {saving && <ActivityIndicator size="small" color={Colors.primary} style={{ marginLeft: 4 }} />}
            </View>

            {otherOpen && (
                <View style={styles.otherRow}>
                    <TextInput
                        style={[styles.otherInput, error && styles.otherInputError]}
                        value={otherText}
                        onChangeText={typeOther}
                        placeholder={placeholder || 'Type a status'}
                        placeholderTextColor={Colors.textLight}
                        maxLength={OUTCOME_MAX_LENGTH}
                        editable={!disabled && !saving}
                        autoCapitalize="sentences"
                        returnKeyType="done"
                        onSubmitEditing={instant ? saveOther : undefined}
                    />
                    {instant && (
                        <TouchableOpacity style={styles.saveBtn} onPress={saveOther} disabled={disabled || saving}>
                            <Text style={styles.saveText}>Save</Text>
                        </TouchableOpacity>
                    )}
                </View>
            )}
            <FieldError message={error} />
        </View>
    );
};

const styles = StyleSheet.create({
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: moderateScale(8) },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: moderateScale(12),
        paddingVertical: moderateScale(7),
        borderRadius: moderateScale(16),
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    chipText: { fontSize: normalize(12), fontWeight: '600', color: Colors.text },
    chipTextActive: { color: Colors.white },
    otherRow: { flexDirection: 'row', alignItems: 'center', marginTop: moderateScale(10), gap: moderateScale(8) },
    otherInput: {
        flex: 1,
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: moderateScale(10),
        paddingHorizontal: moderateScale(12),
        paddingVertical: moderateScale(8),
        fontSize: normalize(14),
        color: Colors.text,
    },
    otherInputError: { borderColor: Colors.danger, borderWidth: 1.5 },
    saveBtn: {
        backgroundColor: Colors.primary,
        borderRadius: moderateScale(10),
        paddingHorizontal: moderateScale(16),
        paddingVertical: moderateScale(10),
    },
    saveText: { color: Colors.white, fontWeight: '700', fontSize: normalize(13) },
});

export default OutcomePicker;
