import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/Feather';
import AppInput from './AppInput';
import { Colors } from '../theme/Colors';

/**
 * Up to `max` previously used values that match what is typed:
 * ones that start with the text first, then ones that contain it.
 * The exact value already typed and any in `exclude` are left out.
 */
export const matchSuggestions = (options, text, { max = 5, exclude = [] } = {}) => {
    const q = (text || '').trim().toLowerCase();
    const skip = new Set(exclude.map(v => String(v).toLowerCase()));
    const seen = new Set();
    const starts = [];
    const contains = [];
    for (const raw of options || []) {
        const v = String(raw || '').trim();
        const low = v.toLowerCase();
        if (!v || seen.has(low) || skip.has(low) || low === q) continue;
        seen.add(low);
        if (!q || low.startsWith(q)) starts.push(v);
        else if (low.includes(q)) contains.push(v);
    }
    return [...starts, ...contains].slice(0, max);
};

/** Tappable list of suggestions shown under an input */
export const SuggestionList = ({ items, onPick }) => {
    if (!items.length) return null;
    return (
        <View style={styles.list}>
            {items.map((item, i) => (
                <TouchableOpacity
                    key={item}
                    style={[styles.item, i === items.length - 1 && styles.itemLast]}
                    onPress={() => onPick(item)}
                >
                    <Icon name="corner-down-right" size={13} color={Colors.textLight} />
                    <Text style={styles.itemText} numberOfLines={1}>{item}</Text>
                </TouchableOpacity>
            ))}
        </View>
    );
};

/**
 * A text input that suggests values already used before (e.g. cities of earlier contacts)
 * while typing. Any new value can still be typed freely.
 * The parent ScrollView needs keyboardShouldPersistTaps="handled" so a tap picks the value.
 */
const SuggestInput = ({ options, value, onChangeText, max = 5, ...inputProps }) => {
    const [focused, setFocused] = useState(false);
    const items = useMemo(
        () => (focused ? matchSuggestions(options, value, { max }) : []),
        [focused, options, value, max]
    );

    return (
        <View>
            <AppInput
                {...inputProps}
                value={value}
                onChangeText={onChangeText}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
            />
            <View style={styles.anchor}>
                <SuggestionList
                    items={items}
                    onPick={(v) => { onChangeText(v); setFocused(false); }}
                />
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    anchor: { marginTop: -6 },
    list: {
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        marginBottom: 8,
        overflow: 'hidden',
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    itemLast: { borderBottomWidth: 0 },
    itemText: { flex: 1, fontSize: 15, color: Colors.text },
});

export default SuggestInput;
