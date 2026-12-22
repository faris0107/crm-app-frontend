import notifee from '@notifee/react-native';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import * as Keychain from 'react-native-keychain';
import * as RootNavigation from '../navigation/RootNavigation';

const API_BASE_URL = 'https://crm-app-backend-jcts.onrender.com/api';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true',
  },
});

apiClient.interceptors.request.use(async (config) => {
  const state = await NetInfo.fetch();
  if (!state.isConnected) {
    return Promise.reject({ message: 'No internet connection', code: 'OFFLINE' });
  }

  // Get token from Secure Storage (Keychain/KeyStore)
  const credentials = await Keychain.getGenericPassword({ service: 'accessToken' });
  const token = credentials ? credentials.password : null;

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  const activeCompanyId = await AsyncStorage.getItem('activeCompanyId');
  if (activeCompanyId && activeCompanyId !== 'null') {
    if (!config.headers['X-Company-Context']) {
      config.headers['X-Company-Context'] = activeCompanyId;
    }
  } else if (!config.headers['X-Company-Context']) {
    // Only delete if it wasn't explicitly provided in the request
    delete config.headers['X-Company-Context'];
  }

  return config;
});

// One token refresh at a time: when several requests expire together, they all wait
// for the same refresh. (The server accepts each refresh token once, so parallel
// refreshes would fail and sign the person out.)
let refreshInFlight = null;
const refreshTokens = () => {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const credentials = await Keychain.getGenericPassword({ service: 'refreshToken' });
      const refreshToken = credentials ? credentials.password : null;
      if (!refreshToken) {
        const e = new Error('No refresh token');
        e.rejected = true;
        throw e;
      }
      try {
        const res = await axios.post(`${API_BASE_URL}/auth/refresh-token`, { refreshToken }, { timeout: 60000 });
        const { accessToken, refreshToken: newRefreshToken } = res.data || {};
        if (!accessToken) {
          const e = new Error('No access token returned');
          e.rejected = true;
          throw e;
        }
        await Keychain.setGenericPassword('session', accessToken, { service: 'accessToken' });
        await Keychain.setGenericPassword('session', newRefreshToken, { service: 'refreshToken' });
        return accessToken;
      } catch (err) {
        // Only a real answer from the server means the session is over;
        // a timeout or no connection (e.g. the server waking up) does not
        if (err.response && err.response.status < 500) err.rejected = true;
        throw err;
      }
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
};

/**
 * Signs out after the server refused the session. A super admin's open company is
 * remembered, so signing in again as the same person returns to it.
 */
const endSession = async () => {
  try {
    const [[, companyId], [, companyName], [, userJson]] =
      await AsyncStorage.multiGet(['activeCompanyId', 'activeCompanyName', 'user']);
    const userId = userJson ? JSON.parse(userJson)?.id : null;
    // Changes made offline are kept: they are sent after signing in again
    const [[, outbox], [, language], [, reminderTime]] = await AsyncStorage.multiGet(['outbox:v1', 'appLanguage', 'reminderTime']);
    await AsyncStorage.clear();
    if (outbox) await AsyncStorage.setItem('outbox:v1', outbox);
    if (language) await AsyncStorage.setItem('appLanguage', language);
    if (reminderTime) await AsyncStorage.setItem('reminderTime', reminderTime);
    // No follow-up reminders for a signed-out account
    notifee.cancelAllNotifications().catch(() => {});
    if (companyId && userId) {
      await AsyncStorage.setItem('resumeCompany', JSON.stringify({ userId, companyId, companyName }));
    }
  } catch (e) {
    await AsyncStorage.clear();
  }
  await Keychain.resetGenericPassword({ service: 'accessToken' });
  await Keychain.resetGenericPassword({ service: 'refreshToken' });
  RootNavigation.navigate('Login');
};

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Handle 401 Unauthorized (Token expired)
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      try {
        const accessToken = await refreshTokens();
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        if (refreshError.rejected) {
          // The server no longer accepts this session: sign in again
          await endSession();
          return Promise.reject(error);
        }
        // Network trouble while refreshing: keep the session, the next try can succeed
        return Promise.reject(refreshError.code === 'ECONNABORTED' || !refreshError.response
          ? Object.assign(error, { code: 'OFFLINE_REFRESH' })
          : error);
      }
    }

    // Determine if we should show the full-screen error. Not when offline: the offline
    // banner already says so, and screens fall back to their saved copy.
    if (error.code !== 'OFFLINE' && !originalRequest?.skipErrorScreen &&
        (!error.response || error.response.status >= 500)) {
      RootNavigation.navigate('Error', {
        message: error.message
      });
    }
    return Promise.reject(error);
  }
);

/**
 * Tells the server this phone signed out, so its session can't be used again.
 * Best effort: signing out on the phone goes ahead even without internet.
 * The user's other phones stay signed in.
 */
const revokeSession = async () => {
  try {
    const credentials = await Keychain.getGenericPassword({ service: 'refreshToken' });
    if (!credentials?.password) return;
    await axios.post(`${API_BASE_URL}/auth/logout`, { refreshToken: credentials.password }, { timeout: 5000 });
  } catch (e) {
    // Offline or server busy: the session still expires on its own
  }
};

export { refreshTokens, revokeSession };
export default apiClient;
