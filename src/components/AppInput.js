import React, { useState } from 'react';
import { View, TextInput, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Colors } from '../theme/Colors';
import { moderateScale, normalize } from '../theme/Scaling';
import Icon from 'react-native-vector-icons/Feather';
import { FieldLabel, FieldError } from './FormField';

const AppInput = ({
    label, value, onChangeText, placeholder, secureTextEntry, keyboardType, error,
    multiline, maxLength, autoCapitalize = 'none', required, editable = true, onBlur, onFocus,
    onSubmitEditing, blurOnSubmit, returnKeyType,
}) => {
    const [isPasswordVisible, setIsPasswordVisible] = useState(false);

    return (
        <View style={styles.container}>
            {label ? <FieldLabel required={required}>{label}</FieldLabel> : null}
            <View style={[styles.inputContainer, multiline && styles.multilineContainer, error && styles.errorBorder, !editable && styles.disabled]}>
                <TextInput
                    style={[styles.input, multiline && styles.multilineInput]}
                    value={value}
                    onChangeText={onChangeText}
                    placeholder={placeholder}
                    placeholderTextColor={Colors.textLight}
                    secureTextEntry={secureTextEntry && !isPasswordVisible}
                    keyboardType={keyboardType}
                    autoCapitalize={autoCapitalize}
                    multiline={multiline}
                    maxLength={maxLength}
                    editable={editable}
                    onBlur={onBlur}
                    onFocus={onFocus}
                    onSubmitEditing={onSubmitEditing}
                    blurOnSubmit={blurOnSubmit}
                    returnKeyType={returnKeyType}
                    textAlignVertical={multiline ? 'top' : 'center'}
                />
                {secureTextEntry && (
                    <TouchableOpacity
                        onPress={() => setIsPasswordVisible(!isPasswordVisible)}
                        style={styles.iconContainer}
                    >
                        <Icon
                            name={isPasswordVisible ? 'eye' : 'eye-off'}
                            size={moderateScale(20)}
                            color={Colors.textLight}
                        />
                    </TouchableOpacity>
                )}
            </View>
            <FieldError message={error} />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        marginVertical: moderateScale(8),
        width: '100%',
    },
    label: {
        fontSize: normalize(14),
        fontWeight: '500',
        color: Colors.text,
        marginBottom: moderateScale(6),
        marginLeft: moderateScale(4),
    },
    inputContainer: {
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: moderateScale(12),
        paddingHorizontal: moderateScale(14),
        minHeight: moderateScale(54),
        flexDirection: 'row',
        alignItems: 'center',
    },
    input: {
        flex: 1,
        fontSize: normalize(16),
        color: Colors.text,
        paddingVertical: Platform.OS === 'ios' ? moderateScale(12) : moderateScale(8),
    },
    multilineContainer: {
        alignItems: 'flex-start',
    },
    multilineInput: {
        minHeight: moderateScale(100),
    },
    iconContainer: {
        padding: moderateScale(4),
    },
    errorBorder: {
        borderColor: Colors.danger,
        borderWidth: 1.5,
    },
    disabled: {
        backgroundColor: Colors.background,
    },
    errorText: {
        color: Colors.danger,
        fontSize: normalize(12),
        marginTop: moderateScale(4),
        marginLeft: moderateScale(4),
    },
});

export default AppInput;
