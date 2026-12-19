import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import apiClient from './client';

/**
 * Stores a signed-in session (from login, Google login or a company switch).
 * Tokens go to the secure Keychain/KeyStore; profile data to AsyncStorage.
 */
export const saveSession = async ({ accessToken, refreshToken, user, companies }) => {
    await Keychain.setGenericPassword('session', accessToken, { service: 'accessToken' });
    await Keychain.setGenericPassword('session', refreshToken, { service: 'refreshToken' });

    await AsyncStorage.setItem('user', JSON.stringify(user));
    await AsyncStorage.setItem('companies', JSON.stringify(companies || []));

    // A super admin's "view as company" context belongs to the previous session...
    await AsyncStorage.multiRemove(['activeCompanyId', 'activeCompanyName']);
    // ...unless the session only expired: the same super admin signing back in
    // returns to the company they were viewing
    try {
        const resume = JSON.parse(await AsyncStorage.getItem('resumeCompany') || 'null');
        await AsyncStorage.removeItem('resumeCompany');
        if (resume && user && !user.entity_id && resume.userId === user.id && resume.companyId) {
            await AsyncStorage.setItem('activeCompanyId', String(resume.companyId));
            if (resume.companyName) await AsyncStorage.setItem('activeCompanyName', resume.companyName);
        }
    } catch (e) { /* nothing to resume */ }
};

/** Companies the signed-in person belongs to (cached from the last login/switch) */
export const getCachedCompanies = async () => {
    try {
        return JSON.parse(await AsyncStorage.getItem('companies')) || [];
    } catch (e) {
        return [];
    }
};

/** Fresh list from the server; falls back to the cache when offline */
export const fetchMyCompanies = async () => {
    try {
        const res = await apiClient.get('/auth/companies');
        await AsyncStorage.setItem('companies', JSON.stringify(res.data || []));
        return res.data || [];
    } catch (e) {
        return getCachedCompanies();
    }
};

/** Switches the session to the person's account in another company */
export const switchCompany = async (entityId) => {
    const res = await apiClient.post('/auth/switch-company', { entity_id: entityId });
    await saveSession(res.data);
    return res.data.user;
};
