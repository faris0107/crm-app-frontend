import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import ReactNativeBlobUtil from 'react-native-blob-util';
import Share from 'react-native-share';
import apiClient from './client';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Downloads an authenticated API file. On Android it is saved to Downloads;
 * on iOS the share sheet opens. Returns the saved path.
 * Throws an Error with the server's message when the request fails.
 */
export const downloadApiFile = async (apiPath, fileName, mime, extraHeaders = {}) => {
    const credentials = await Keychain.getGenericPassword({ service: 'accessToken' });
    const token = credentials ? credentials.password : null;
    const activeCompId = await AsyncStorage.getItem('activeCompanyId');

    const { config, fs } = ReactNativeBlobUtil;
    const tempPath = `${fs.dirs.CacheDir}/${fileName}`;
    const headers = {
        Authorization: token ? `Bearer ${token}` : '',
        'ngrok-skip-browser-warning': 'true',
        ...extraHeaders,
    };
    if (!headers['X-Company-Context'] && activeCompId && activeCompId !== 'null') {
        headers['X-Company-Context'] = activeCompId;
    }

    const res = await config({ fileCache: true, path: tempPath })
        .fetch('GET', `${apiClient.defaults.baseURL}${apiPath}`, headers);

    const status = res.info().status;
    const path = res.path();
    if (status !== 200) {
        let message = `Download failed (${status})`;
        try {
            const body = JSON.parse(await fs.readFile(path, 'utf8'));
            if (body?.message) message = body.message;
        } catch (e) { /* not JSON */ }
        await fs.unlink(path).catch(() => {});
        if (status === 401) message = 'Your session expired. Please open the screen again and retry.';
        throw new Error(message);
    }

    if (Platform.OS === 'android') {
        const finalPath = `${fs.dirs.DownloadDir}/${fileName}`;
        await fs.cp(path, finalPath);
        await fs.unlink(path).catch(() => {});
        await fs.scanFile([{ path: finalPath, mime }]);
        return finalPath;
    }

    await Share.open({ url: `file://${path}`, type: mime, title: fileName });
    return path;
};

// Opens a downloaded file with the share sheet (send by WhatsApp, email, Drive...)
export const shareFile = (path, mime) =>
    Share.open({ url: `file://${path}`, type: mime, failOnCancel: false });
