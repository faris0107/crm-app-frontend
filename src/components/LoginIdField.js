import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/Feather';
import AppInput from './AppInput';
import apiClient from '../api/client';
import { Colors } from '../theme/Colors';
import { EMAIL_RE } from '../utils/validation';

/**
 * Sign-in User ID rules (same as the server): 4-20 letters and numbers,
 * at least one letter and one number. Stored lowercase.
 */
export const loginIdError = (value) => {
    const v = (value || '').trim().toLowerCase();
    if (!v) return 'User ID is required';
    if (v.length < 4) return 'User ID must be at least 4 characters';
    if (v.length > 20) return 'User ID cannot exceed 20 characters';
    if (!/^[a-z0-9]+$/.test(v)) return 'User ID can contain only letters and numbers (no spaces or symbols)';
    if (!/[a-z]/.test(v) || !/\d/.test(v)) return 'User ID must contain at least one letter and one number (e.g. ravi01)';
    return '';
};

/**
 * State for a User ID input tied to an email.
 * - When the email belongs to someone who already has an account (another company),
 *   their User ID is filled in and locked: one person has one User ID everywhere.
 * - Otherwise the typed ID is checked live (available / taken).
 *
 * required(): whether the form must have a User ID (new person) - existing people
 * who never had one may stay on email login.
 */
export const useLoginIdField = ({ initialLoginId = '', email, enabled = true }) => {
    const [loginId, setLoginIdState] = useState(initialLoginId || '');
    const [person, setPerson] = useState(null);   // { name, login_id } of an existing account
    const [check, setCheck] = useState(null);     // { status, message } from the server
    const [checking, setChecking] = useState(false);
    const timer = useRef(null);
    const lastEmail = useRef('');

    // Look the email up once it looks complete
    const lookupEmail = useCallback(async (value) => {
        const e = (value || '').trim().toLowerCase();
        if (!enabled || e === lastEmail.current) return;
        lastEmail.current = e;
        if (!EMAIL_RE.test(e)) { setPerson(null); return; }
        try {
            const res = await apiClient.get(`/users/person-lookup?email=${encodeURIComponent(e)}`, { skipErrorScreen: true });
            if (lastEmail.current !== e) return;
            if (res.data?.exists) {
                setPerson({ name: res.data.name, login_id: res.data.login_id });
                if (res.data.login_id) {
                    setLoginIdState(res.data.login_id);
                    setCheck({ status: 'own', message: '' });
                }
            } else {
                setPerson(null);
            }
        } catch (err) {
            setPerson(null);
        }
    }, [enabled]);

    useEffect(() => {
        if (!enabled) return undefined;
        const t = setTimeout(() => lookupEmail(email), 600);
        return () => clearTimeout(t);
    }, [email, enabled, lookupEmail]);

    const locked = !!person?.login_id;

    // Live availability check while typing
    useEffect(() => {
        if (!enabled || locked) return undefined;
        clearTimeout(timer.current);
        const v = loginId.trim().toLowerCase();
        // Unchanged (e.g. editing a user's own ID): nothing to check
        if (!v || loginIdError(v) || v === (initialLoginId || '').toLowerCase()) {
            setCheck(null); setChecking(false); return undefined;
        }
        setChecking(true);
        timer.current = setTimeout(async () => {
            try {
                const e = (email || '').trim().toLowerCase();
                const res = await apiClient.get(
                    `/users/login-id-check?login_id=${encodeURIComponent(v)}&email=${encodeURIComponent(e)}`,
                    { skipErrorScreen: true }
                );
                setCheck(res.data);
            } catch (err) {
                setCheck(null);
            } finally {
                setChecking(false);
            }
        }, 450);
        return () => clearTimeout(timer.current);
    }, [loginId, email, enabled, locked, initialLoginId]);

    const setLoginId = (v) => setLoginIdState((v || '').replace(/\s/g, '').toLowerCase());

    return {
        loginId,
        setLoginId,
        person,
        locked,
        check,
        checking,
        // New people must have one; an existing person without one may keep email login
        required: !person,
        // Error for the submit-time validation ('' = fine)
        validate: (isRequired) => {
            if (locked) return '';
            if (!loginId) return isRequired ? 'User ID is required' : '';
            const fmt = loginIdError(loginId);
            if (fmt) return fmt;
            if (check?.status === 'taken') return check.message || 'This User ID is already taken';
            return '';
        },
    };
};

/** The input with its live status line and the "existing account" note */
export const LoginIdInput = ({ field, label = 'User ID', error, onChange, editable = true, required }) => {
    const { loginId, locked, person, check, checking } = field;
    const formatErr = loginId ? loginIdError(loginId) : '';

    let status = null;
    if (!error && !locked && loginId && !formatErr) {
        if (checking) status = { icon: null, color: Colors.textLight, text: 'Checking…' };
        else if (check?.status === 'available') status = { icon: 'check-circle', color: Colors.success, text: 'Available' };
        else if (check?.status === 'own') status = { icon: 'user-check', color: Colors.primary, text: 'This person\'s current User ID' };
        else if (check?.status === 'taken') status = { icon: 'x-circle', color: Colors.danger, text: check.message || 'Already taken' };
    }

    return (
        <View>
            <AppInput
                label={label}
                required={required}
                placeholder="e.g. ravi01"
                value={loginId}
                onChangeText={(v) => { field.setLoginId(v); onChange && onChange(); }}
                autoCapitalize="none"
                maxLength={20}
                editable={editable && !locked}
                error={error || (check?.status === 'taken' && !locked ? check.message : undefined)}
            />
            {!!status && !(check?.status === 'taken') && (
                <View style={styles.statusRow}>
                    {checking ? <ActivityIndicator size="small" color={Colors.textLight} /> :
                        <Icon name={status.icon} size={13} color={status.color} />}
                    <Text style={[styles.statusText, { color: status.color }]}>{status.text}</Text>
                </View>
            )}
            {!error && !locked && !loginId && (
                <Text style={styles.hint}>4-20 letters and numbers, with at least one of each. Used to sign in.</Text>
            )}
            {!!person && (
                <View style={styles.note}>
                    <Icon name="info" size={14} color={Colors.primary} />
                    <Text style={styles.noteText}>
                        {person.login_id
                            ? `${person.name} already has an account (User ID "${person.login_id}"). They will be added here and keep their User ID and password.`
                            : `${person.name} already has an account and signs in with email. You can give them a User ID now; it will work in all their companies.`}
                    </Text>
                </View>
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 4, marginTop: -2, marginBottom: 4 },
    statusText: { fontSize: 12, fontWeight: '600' },
    hint: { fontSize: 12, color: Colors.textLight, marginLeft: 4, marginTop: -2, marginBottom: 4 },
    note: {
        flexDirection: 'row',
        gap: 8,
        backgroundColor: Colors.primary + '10',
        borderRadius: 10,
        padding: 10,
        marginTop: 2,
        marginBottom: 6,
    },
    noteText: { flex: 1, fontSize: 12, color: Colors.text, lineHeight: 17 },
});
