import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { Colors } from '../theme/Colors';
import AppInput from '../components/AppInput';
import AppButton from '../components/AppButton';
import apiClient from '../api/client';
import Icon from 'react-native-vector-icons/Feather';
import { moderateScale, normalize } from '../theme/Scaling';
import AppConfirmModal from '../components/AppConfirmModal';
import { RequiredNote, FormErrorBanner } from '../components/FormField';
import { rules, validate, hasErrors, clearError, serverFieldError } from '../utils/validation';
import { useLoginIdField, LoginIdInput } from '../components/LoginIdField';

const AddCompanyScreen = ({ navigation }) => {
    const [loading, setLoading] = useState(false);
    const [formData, setFormData] = useState({
        name: '',
        code: '',
        primary_email: '',
        primary_mobile: '',
        admin_name: '',
        admin_email: '',
        admin_password: '',
    });
    const [modalConfig, setModalConfig] = useState({ visible: false, title: '', message: '', onConfirm: () => { } });
    const [errors, setErrors] = useState({});
    const scrollRef = React.useRef(null);
    // Admin's sign-in User ID; an admin who already has an account keeps theirs (and their password)
    const adminLogin = useLoginIdField({ email: formData.admin_email });
    const existingAdmin = !!adminLogin.person;
    const setField = (field, value) => {
        setFormData(prev => ({ ...prev, [field]: value }));
        clearError(setErrors, field);
    };

    const handleCreate = async () => {
        const errs = validate({
            name: [rules.required('Company name'), rules.minLength('Company name', 2), rules.maxLength('Company name', 100)],
            code: [rules.required('Company code'), rules.maxLength('Company code', 20),
                rules.pattern(/^[A-Z0-9_-]+$/, 'Company code can contain only letters, numbers, - and _ (no spaces)')],
            primary_email: [rules.email('Business email')],
            primary_mobile: [rules.mobile('Business mobile')],
            admin_name: [rules.required('Admin full name'), rules.minLength('Admin full name', 2)],
            admin_email: [rules.required('Admin email'), rules.email('Admin email')],
            // An admin who already has an account (in another company) keeps their password
            admin_password: existingAdmin
                ? []
                : [rules.required('Admin password'), rules.minLength('Admin password', 6)],
        }, formData);
        const adminLoginMsg = adminLogin.validate(adminLogin.required);
        if (adminLoginMsg) errs.admin_login_id = adminLoginMsg;
        setErrors(errs);
        if (hasErrors(errs)) {
            scrollRef.current?.scrollTo({ y: 0, animated: true });
            return;
        }

        setModalConfig({
            visible: true,
            title: 'Create Company',
            message: 'Are you sure all details are correct? This will create a new company and its admin account.',
            confirmText: 'Create',
            onCancel: () => setModalConfig(prev => ({ ...prev, visible: false })),
            onConfirm: async () => {
                setModalConfig(prev => ({ ...prev, visible: false }));
                setLoading(true);
                try {
                    const res = await apiClient.post('/companies', {
                        ...formData,
                        admin_password: existingAdmin ? undefined : formData.admin_password,
                        admin_login_id: adminLogin.loginId || undefined,
                    });
                    setModalConfig({
                        visible: true,
                        title: 'Success',
                        // Existing person as admin: they keep their current password
                        message: res.data?.linked_existing_account
                            ? res.data.message
                            : 'Company and Admin created successfully',
                        confirmText: 'OK',
                        type: 'success',
                        onConfirm: () => {
                            setModalConfig(prev => ({ ...prev, visible: false }));
                            navigation.goBack();
                        }
                    });
                } catch (error) {
                    const m = error.response?.data?.message || '';
                    const f = serverFieldError(m);
                    const map = { email: 'primary_email', mobile: 'primary_mobile', code: 'code', name: 'name' };
                    const named = error.response?.data?.field;
                    if (named === 'admin_login_id') {
                        setErrors({ admin_login_id: m });
                    } else if (['code', 'primary_email', 'primary_mobile', 'name'].includes(named)) {
                        setErrors({ [named]: m });
                    } else if (/admin password/i.test(m)) {
                        setErrors({ admin_password: 'This admin is new, so please set a password (at least 6 characters)' });
                    } else if (f && map[f]) setErrors({ [map[f]]: m });
                    setModalConfig({
                        visible: true,
                        title: 'Could not create company',
                        message: m || 'Failed to create company',
                        confirmText: 'OK',
                        type: 'danger',
                        onConfirm: () => setModalConfig(prev => ({ ...prev, visible: false }))
                    });
                } finally {
                    setLoading(false);
                }
            }
        });
    };

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
                    <Icon name="x" size={24} color={Colors.text} />
                </TouchableOpacity>
                <Text style={styles.title}>Add New Company</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                <FormErrorBanner count={Object.keys(errors).length} />
                <RequiredNote />
                <Text style={styles.sectionTitle}>Company Details</Text>
                <AppInput
                    label="Company Name"
                    required
                    error={errors.name}
                    placeholder="e.g. Acme Corp"
                    value={formData.name}
                    onChangeText={(v) => setField('name', v)}
                    autoCapitalize="words"
                />
                <AppInput
                    label="Company Code"
                    required
                    error={errors.code}
                    placeholder="e.g. ACME"
                    value={formData.code}
                    onChangeText={(v) => setField('code', v.toUpperCase().replace(/\s/g, ''))}
                    maxLength={20}
                />
                <AppInput
                    label="Business Email"
                    error={errors.primary_email}
                    placeholder="contact@company.com"
                    value={formData.primary_email}
                    onChangeText={(v) => setField('primary_email', v.trim())}
                    keyboardType="email-address"
                />
                <AppInput
                    label="Business Mobile"
                    error={errors.primary_mobile}
                    placeholder="+91 9876543210"
                    value={formData.primary_mobile}
                    onChangeText={(v) => setField('primary_mobile', v)}
                    keyboardType="phone-pad"
                />

                <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Primary Admin User</Text>
                <AppInput
                    label="Admin Full Name"
                    required
                    error={errors.admin_name}
                    placeholder="John Doe"
                    value={formData.admin_name}
                    onChangeText={(v) => setField('admin_name', v)}
                    autoCapitalize="words"
                />
                <AppInput
                    label="Admin Email"
                    required
                    error={errors.admin_email}
                    placeholder="admin@company.com"
                    value={formData.admin_email}
                    onChangeText={(v) => setField('admin_email', v.trim())}
                    keyboardType="email-address"
                />
                <LoginIdInput
                    field={adminLogin}
                    label="Admin User ID"
                    required={adminLogin.required}
                    error={errors.admin_login_id}
                    onChange={() => clearError(setErrors, 'admin_login_id')}
                />
                {existingAdmin ? (
                    <Text style={styles.hint}>Password: this admin keeps their current password.</Text>
                ) : (
                    <AppInput
                        label="Admin Password"
                        required
                        error={errors.admin_password}
                        placeholder="At least 6 characters"
                        secureTextEntry
                        value={formData.admin_password}
                        onChangeText={(v) => setField('admin_password', v)}
                    />
                )}

                <AppButton
                    title="Create Company"
                    onPress={handleCreate}
                    loading={loading}
                    style={styles.submitBtn}
                />
            </ScrollView>

            <AppConfirmModal
                visible={modalConfig.visible}
                title={modalConfig.title}
                message={modalConfig.message}
                confirmText={modalConfig.confirmText}
                type={modalConfig.type}
                onConfirm={modalConfig.onConfirm}
                onCancel={modalConfig.onCancel}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: 10,
        paddingHorizontal: 20,
        paddingBottom: 10,
        backgroundColor: Colors.white,
    },
    backBtn: {
        padding: 4,
    },
    title: {
        fontSize: normalize(18),
        fontWeight: '700',
        color: Colors.text,
    },
    content: {
        padding: 20,
    },
    hint: { fontSize: normalize(12), color: Colors.textLight, marginLeft: 4, marginTop: -2, lineHeight: 17 },
    sectionTitle: {
        fontSize: normalize(14),
        fontWeight: '700',
        color: Colors.textLight,
        textTransform: 'uppercase',
        letterSpacing: 1,
        marginBottom: 12,
    },
    submitBtn: {
        marginTop: 32,
        marginBottom: 40,
    },
});

export default AddCompanyScreen;
