import React from 'react';
import { Text, View, StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/Feather';
import { Colors } from '../theme/Colors';
import { moderateScale, normalize } from '../theme/Scaling';

// Field label with a red * for mandatory fields. Pass style to match a screen's own label look.
export const FieldLabel = ({ children, required, style }) => (
    <Text style={[styles.label, style]}>
        {children}
        {required ? <Text style={styles.star}> *</Text> : null}
    </Text>
);

// Red message shown under a field that failed validation
export const FieldError = ({ message, style }) =>
    message ? (
        <View style={[styles.errorRow, style]}>
            <Icon name="alert-circle" size={moderateScale(12)} color={Colors.danger} />
            <Text style={styles.errorText}>{message}</Text>
        </View>
    ) : null;

// One-line note for the top of a form: "Fields marked * are required"
export const RequiredNote = ({ style }) => (
    <Text style={[styles.note, style]}>
        Fields marked <Text style={styles.star}>*</Text> are required
    </Text>
);

// Banner shown when a submit was blocked, so errors further down the form are not missed
export const FormErrorBanner = ({ count }) =>
    count > 0 ? (
        <View style={styles.banner}>
            <Icon name="alert-triangle" size={moderateScale(16)} color={Colors.danger} />
            <Text style={styles.bannerText}>
                Please fix {count === 1 ? 'the highlighted field' : `the ${count} highlighted fields`} below
            </Text>
        </View>
    ) : null;

const styles = StyleSheet.create({
    label: {
        fontSize: normalize(14),
        fontWeight: '500',
        color: Colors.text,
        marginBottom: moderateScale(6),
        marginLeft: moderateScale(4),
    },
    star: { color: Colors.danger, fontWeight: '700' },
    errorRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: moderateScale(4),
        marginLeft: moderateScale(4),
        gap: moderateScale(4),
    },
    errorText: { color: Colors.danger, fontSize: normalize(12), flexShrink: 1 },
    note: { fontSize: normalize(12), color: Colors.textLight, marginBottom: moderateScale(8), marginLeft: moderateScale(4) },
    banner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: moderateScale(8),
        backgroundColor: '#FDECEC',
        borderWidth: 1,
        borderColor: Colors.danger,
        borderRadius: moderateScale(10),
        padding: moderateScale(10),
        marginBottom: moderateScale(8),
    },
    bannerText: { color: Colors.danger, fontSize: normalize(13), fontWeight: '600', flexShrink: 1 },
});
