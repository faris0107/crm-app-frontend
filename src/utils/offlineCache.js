import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Keeps the last copy of a screen's data so it can still be shown without internet.
 * Keys include the user and company, so switching account never shows another's data.
 * Entries are removed on logout together with the rest of AsyncStorage.
 */
const PREFIX = 'offline:';

const scopeKey = async (name) => {
    const [userStr, company] = await Promise.all([
        AsyncStorage.getItem('user'),
        AsyncStorage.getItem('activeCompanyId'),
    ]);
    const user = userStr ? JSON.parse(userStr) : null;
    return `${PREFIX}${user?.id || 'anon'}:${company || user?.entity_id || 'global'}:${name}`;
};

export const saveOffline = async (name, data) => {
    try {
        await AsyncStorage.setItem(await scopeKey(name), JSON.stringify({ savedAt: Date.now(), data }));
    } catch (e) {
        // Cache is best effort (storage may be full)
    }
};

export const loadOffline = async (name) => {
    try {
        const raw = await AsyncStorage.getItem(await scopeKey(name));
        return raw ? JSON.parse(raw) : null;
    } catch (e) {
        return null;
    }
};

export const isOfflineError = (error) =>
    error?.code === 'OFFLINE' || error?.code === 'OFFLINE_REFRESH' || error?.message === 'Network Error' || (!error?.response && !!error?.request);

export const savedAgo = (savedAt) => {
    const minutes = Math.round((Date.now() - savedAt) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    return `${Math.round(hours / 24)} days ago`;
};
