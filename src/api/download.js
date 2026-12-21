import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import ReactNativeBlobUtil from 'react-native-blob-util';
import Share from 'react-native-share';
import apiClient, { refreshTokens } from './client';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Puts a downloaded file in the phone's Downloads folder.
 * Android 10 and newer do not let apps write into Downloads directly (scoped storage),
 * so the file goes through the system's Downloads collection (MediaStore) there.
 */
const saveToDownloads = async (path, fileName, mime) => {
    const { fs, MediaCollection } = ReactNativeBlobUtil;
    if (Platform.Version >= 29) {
        await MediaCollection.copyToMediaStore({ name: fileName, parentFolder: '', mimeType: mime }, 'Download', path);
        return;
    }
    const finalPath = `${fs.dirs.DownloadDir}/${fileName}`;
    await fs.cp(path, finalPath);
    await fs.scanFile([{ path: finalPath, mime }]);
};

const fetchFile = async (apiPath, tempPath, extraHeaders) => {
    const credentials = await Keychain.getGenericPassword({ service: 'accessToken' });
    const token = credentials ? credentials.password : null;
    const activeCompId = await AsyncStorage.getItem('activeCompanyId');
    const headers = {
        Authorization: token ? `Bearer ${token}` : '',
        'ngrok-skip-browser-warning': 'true',
        ...extraHeaders,
    };
    if (!headers['X-Company-Context'] && activeCompId && activeCompId !== 'null') {
        headers['X-Company-Context'] = activeCompId;
    }
    return ReactNativeBlobUtil.config({ fileCache: true, path: tempPath, timeout: 120000 })
        .fetch('GET', `${apiClient.defaults.baseURL}${apiPath}`, headers);
};

/**
 * Downloads an authenticated API file. On Android it is saved to Downloads;
 * on iOS the share sheet opens. Returns a path on this phone that shareFile can open.
 * Throws an Error with the server's message when the request fails.
 */
export const downloadApiFile = async (apiPath, fileName, mime, extraHeaders = {}) => {
    const { fs } = ReactNativeBlobUtil;
    const tempPath = `${fs.dirs.CacheDir}/${fileName}`;

    let res = await fetchFile(apiPath, tempPath, extraHeaders);
    // Expired sign-in: renew it once and try again (the normal API calls do the same)
    if (res.info().status === 401) {
        await fs.unlink(res.path()).catch(() => {});
        try {
            await refreshTokens();
            res = await fetchFile(apiPath, tempPath, extraHeaders);
        } catch (e) { /* keep the 401 */ }
    }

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
        try {
            await saveToDownloads(path, fileName, mime);
        } catch (e) {
            const err = new Error('Downloaded, but could not save it to the Downloads folder. Use Share to open or keep it.');
            err.path = path; // still on this phone, so it can be shared
            throw err;
        }
        // The copy in the app's cache stays for Share / Open
        return path;
    }

    await Share.open({ url: `file://${path}`, type: mime, title: fileName });
    return path;
};

// Opens a downloaded file with the share sheet (send by WhatsApp, email, Drive...)
export const shareFile = (path, mime) =>
    Share.open({ url: `file://${path}`, type: mime, failOnCancel: false });
