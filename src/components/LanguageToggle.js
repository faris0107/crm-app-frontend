import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/Colors';
import { LANGUAGES, setLanguage, useLanguage } from '../i18n';

/** Small "English | தமிழ்" switch (used on the sign-in screens) */
const LanguageToggle = ({ style }) => {
    const language = useLanguage();
    return (
        <View style={[styles.row, style]}>
            {LANGUAGES.map((l, i) => (
                <React.Fragment key={l.code}>
                    {i > 0 && <Text style={styles.sep}>|</Text>}
                    <TouchableOpacity onPress={() => setLanguage(l.code)} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}>
                        <Text style={[styles.option, language === l.code && styles.active]}>{l.label}</Text>
                    </TouchableOpacity>
                </React.Fragment>
            ))}
        </View>
    );
};

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
    sep: { color: Colors.border, fontSize: 14 },
    option: { fontSize: 14, color: Colors.textLight, fontWeight: '600' },
    active: { color: Colors.primary, textDecorationLine: 'underline' },
});

export default LanguageToggle;
