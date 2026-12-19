import React, { useState } from 'react';
import { View, Text, StyleSheet, Image, KeyboardAvoidingView, Platform, ScrollView, Alert, TouchableOpacity } from 'react-native';
import { Colors } from '../theme/Colors';
import AppInput from '../components/AppInput';
import AppButton from '../components/AppButton';
import apiClient from '../api/client';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import AppConfirmModal from '../components/AppConfirmModal';
import CompanyPickerModal from '../components/CompanyPickerModal';
import { saveSession } from '../api/session';
import LanguageToggle from '../components/LanguageToggle';
import { rules, validate, hasErrors, clearError } from '../utils/validation';

// Replace with your Web Client ID from Google Cloud Console
const GOOGLE_WEB_CLIENT_ID = '84393753692-23ussfo15feh1nmpflkq2357348l3rid.apps.googleusercontent.com';

const LoginScreen = ({ navigation }) => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [errors, setErrors] = useState({});
    const [modalConfig, setModalConfig] = useState({ visible: false, title: '', message: '', onConfirm: () => { } });

    React.useEffect(() => {
        GoogleSignin.configure({
            webClientId: GOOGLE_WEB_CLIENT_ID,
            offlineAccess: true,
        });
    }, []);

    // Set when the account belongs to several companies: the same login is sent
    // again with the chosen company's entity_id
    const [pendingLogin, setPendingLogin] = useState(null); // { endpoint, body, companies }
    const [selectingEntityId, setSelectingEntityId] = useState(undefined);

    /** Sends a login request; signs in, or asks the person to choose a company */
    const submitLogin = async (endpoint, body) => {
        const response = await apiClient.post(endpoint, body);
        if (response.data.requiresCompanySelection) {
            setPendingLogin({ endpoint, body, companies: response.data.companies });
            return;
        }
        setPendingLogin(null);
        await saveSession(response.data);
        navigation.replace('Dashboard');
    };

    const handleCompanySelected = async (company) => {
        setSelectingEntityId(company.entity_id);
        try {
            await submitLogin(pendingLogin.endpoint, { ...pendingLogin.body, entity_id: company.entity_id });
        } catch (error) {
            setPendingLogin(null);
            setModalConfig({
                visible: true,
                title: 'Login Error',
                message: error.response?.data?.message || 'Could not sign in to this company. Please try again.',
                confirmText: 'OK',
                type: 'danger',
                onConfirm: () => setModalConfig(prev => ({ ...prev, visible: false }))
            });
        } finally {
            setSelectingEntityId(undefined);
        }
    };

    const handleLogin = async () => {
        const errs = validate({
            email: [rules.required('User ID or email')],
            password: [rules.required('Password')],
        }, { email, password });
        setErrors(errs);
        if (hasErrors(errs)) return;
        setLoading(true);
        try {
            // "login" = User ID or email; the server works out which
            await submitLogin('/auth/login', { login: email.trim(), email: email.trim(), password });
        } catch (error) {
            setModalConfig({
                visible: true,
                title: 'Login Error',
                message: error.response?.data?.message || 'Invalid credentials or connection error.',
                confirmText: 'OK',
                type: 'danger',
                onConfirm: () => setModalConfig(prev => ({ ...prev, visible: false }))
            });
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleLogin = async () => {
        setLoading(true);
        try {
            await GoogleSignin.hasPlayServices();
            await GoogleSignin.signOut(); // Force clear previous session to show account picker
            const userInfo = await GoogleSignin.signIn();
            const idToken = userInfo.data ? userInfo.data.idToken : userInfo.idToken;

            if (!idToken) {
                console.log('Google Sign-In response structure:', JSON.stringify(userInfo));
                throw new Error('Google Sign-In failed: No ID Token received');
            }

            await submitLogin('/auth/google-login', { idToken });
        } catch (error) {
            let errorMsg = error.response?.data?.message || error.message || 'Google login failed';
            if (error.code === statusCodes.SIGN_IN_CANCELLED) {
                return;
            } else if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
                errorMsg = 'Google Play Services not available or outdated';
            }

            setModalConfig({
                visible: true,
                title: 'Google Login',
                message: errorMsg,
                confirmText: 'OK',
                type: 'danger',
                onConfirm: () => setModalConfig(prev => ({ ...prev, visible: false }))
            });
        } finally {
            setLoading(false);
        }
    };

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.container}
        >
            <ScrollView contentContainerStyle={styles.scrollContent}>
                <LanguageToggle style={{ marginBottom: 16 }} />
                <View style={styles.header}>
                    <Text style={styles.title}>Welcome back</Text>
                    <Text style={styles.subtitle}>Sign in to continue</Text>
                </View>

                <View style={styles.card}>
                    <AppInput
                        label="User ID or Email"
                        placeholder="e.g. ravi01"
                        value={email}
                        onChangeText={(v) => { setEmail(v.trim()); clearError(setErrors, 'email'); }}
                        autoCapitalize="none"
                        required
                        error={errors.email}
                    />
                    <AppInput
                        label="Password"
                        placeholder="Enter your password"
                        value={password}
                        onChangeText={(v) => { setPassword(v); clearError(setErrors, 'password'); }}
                        secureTextEntry
                        required
                        error={errors.password}
                    />

                    <TouchableOpacity
                        style={styles.forgotBtn}
                        onPress={() => navigation.navigate('ForgotPassword')}
                    >
                        <Text style={styles.forgotText}>Forgot Password?</Text>
                    </TouchableOpacity>

                    <AppButton
                        title="Sign In"
                        onPress={handleLogin}
                        loading={loading}
                    />

                    <View style={styles.divider}>
                        <View style={styles.line} />
                        <Text style={styles.dividerText}>or</Text>
                        <View style={styles.line} />
                    </View>

                    <AppButton
                        title="Sign in with Google"
                        variant="secondary"
                        onPress={handleGoogleLogin}
                        loading={loading}
                    />
                </View>
            </ScrollView>

            <CompanyPickerModal
                visible={!!pendingLogin}
                companies={pendingLogin?.companies || []}
                onSelect={handleCompanySelected}
                onCancel={() => setPendingLogin(null)}
                loadingEntityId={selectingEntityId}
                title="Sign in to"
            />

            <AppConfirmModal
                visible={modalConfig.visible}
                title={modalConfig.title}
                message={modalConfig.message}
                confirmText={modalConfig.confirmText}
                type={modalConfig.type}
                onConfirm={modalConfig.onConfirm}
                onCancel={modalConfig.onCancel}
            />
        </KeyboardAvoidingView>
    );
};

import { normalize, moderateScale, verticalScale } from '../theme/Scaling';

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    scrollContent: {
        flexGrow: 1,
        padding: moderateScale(24),
        justifyContent: 'center',
    },
    header: {
        marginBottom: verticalScale(40),
        alignItems: 'center',
    },
    title: {
        fontSize: normalize(32),
        fontWeight: '800',
        color: Colors.text,
        marginBottom: moderateScale(8),
    },
    subtitle: {
        fontSize: normalize(16),
        color: Colors.textLight,
        textAlign: 'center',
    },
    card: {
        backgroundColor: Colors.white,
        borderRadius: moderateScale(24),
        padding: moderateScale(24),
        elevation: 4,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
    },
    divider: {
        flexDirection: 'row',
        alignItems: 'center',
        marginVertical: verticalScale(20),
    },
    line: {
        flex: 1,
        height: 1,
        backgroundColor: Colors.border,
    },
    dividerText: {
        marginHorizontal: moderateScale(10),
        color: Colors.textLight,
        fontSize: normalize(14),
    },
    forgotBtn: {
        alignSelf: 'flex-end',
        marginBottom: verticalScale(20),
        marginTop: verticalScale(-8),
    },
    forgotText: {
        color: Colors.primary,
        fontSize: normalize(14),
        fontWeight: '600',
    },
});

export default LoginScreen;
