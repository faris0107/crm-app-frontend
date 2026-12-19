import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import apiClient from '../api/client';
import { isOfflineError } from './offlineCache';

/**
 * Contact changes made without internet ("outbox").
 *
 * - New contacts and edits are kept on the phone and sent, in order, when the
 *   internet is back (automatically, or with "Sync now").
 * - An edit sends only the fields that were changed, so it does not overwrite
 *   other people's changes to other fields. If the same field was changed online
 *   meanwhile, the later sync wins (both changes stay in the timeline).
 * - A change the server refuses (e.g. the mobile number is already used) moves to
 *   "Needs attention", where it can be retried, saved anyway or discarded.
 *
 * Items belong to one person and one company: they are only sent while that
 * person is signed in to that company, so a change never lands in the wrong one.
 */
const KEY = 'outbox:v1';
const listeners = new Set();
let flushing = null;

const readAll = async () => {
    try {
        return JSON.parse(await AsyncStorage.getItem(KEY)) || [];
    } catch (e) {
        return [];
    }
};

const writeAll = async (items) => {
    await AsyncStorage.setItem(KEY, JSON.stringify(items));
    listeners.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
};

/** Who and which company this phone is working in right now */
const currentScope = async () => {
    const [userStr, company] = await Promise.all([
        AsyncStorage.getItem('user'),
        AsyncStorage.getItem('activeCompanyId'),
    ]);
    const user = userStr ? JSON.parse(userStr) : null;
    const companyId = company && company !== 'null' ? company : null;
    return { userId: user?.id || null, scope: companyId || user?.entity_id || null, isContext: !!companyId };
};

export const isLocalId = (id) => typeof id === 'string' && id.startsWith('local-');

const newLocalId = () => `local-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Changes waiting to be sent (and those needing attention) for the current person and company */
export const getOutbox = async () => {
    const { userId, scope } = await currentScope();
    return (await readAll()).filter(i => i.userId === userId && i.scope === scope);
};

export const subscribeOutbox = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
};

/** Saves a new contact for later; returns a stand-in record to show right away */
export const queueCreate = async (payload, display = {}) => {
    const { userId, scope } = await currentScope();
    const localId = newLocalId();
    const items = await readAll();
    items.push({
        id: localId, kind: 'create', personId: localId, userId, scope,
        payload, display, createdAt: Date.now(), status: 'pending',
    });
    await writeAll(items);
    return { id: localId, ...payload, ...display, _pending: true };
};

/**
 * Saves changed fields of a contact for later. Changes to a contact that is itself
 * still waiting to be created are merged into that new contact.
 */
export const queueUpdate = async (personId, changes, display = {}) => {
    const { userId, scope } = await currentScope();
    const items = await readAll();
    const mine = (i) => i.userId === userId && i.scope === scope && i.personId === personId;
    // A waiting (or refused) change to the same contact is updated, and sent again
    const pendingCreate = items.find(i => mine(i) && i.kind === 'create');
    const pendingUpdate = items.find(i => mine(i) && i.kind === 'update');
    const target = pendingCreate || pendingUpdate;
    if (target) {
        target.payload = { ...target.payload, ...changes };
        target.display = { ...target.display, ...display };
        target.status = 'pending';
        delete target.error;
        delete target.errorCode;
        if (target.kind === 'update') target.createdAt = Date.now();
    } else {
        items.push({
            id: newLocalId(), kind: 'update', personId, userId, scope,
            payload: changes, display, createdAt: Date.now(), status: 'pending',
        });
    }
    await writeAll(items);
};

/** Shows waiting changes on a list of contacts: edits applied, new ones added on top */
export const applyOutbox = (people, outbox) => {
    const pending = outbox.filter(i => i.status === 'pending' || i.status === 'failed');
    const byPerson = new Map();
    pending.filter(i => i.kind === 'update').forEach(i => byPerson.set(i.personId, i));
    const updated = people.map(p => {
        const u = byPerson.get(p.id);
        return u ? { ...p, ...u.payload, ...u.display, _pending: true, _failed: u.status === 'failed' } : p;
    });
    const created = pending
        .filter(i => i.kind === 'create')
        .map(i => ({ id: i.personId, ...i.payload, ...i.display, _pending: true, _failed: i.status === 'failed' }))
        .reverse();
    return [...created, ...updated];
};

/** One contact with its waiting changes (also works for a contact not yet created) */
export const personWithOutbox = (person, personId, outbox) => {
    const create = outbox.find(i => i.kind === 'create' && i.personId === personId);
    if (create) {
        return { id: personId, Timelines: [], ...create.payload, ...create.display, _pending: true, _failed: create.status === 'failed', _error: create.error };
    }
    const update = outbox.find(i => i.kind === 'update' && i.personId === personId);
    if (!person) return null;
    return update ? { ...person, ...update.payload, ...update.display, _pending: true, _failed: update.status === 'failed', _error: update.error } : person;
};

/** The server's answer means the change itself is not accepted (not a network problem) */
const isRefusal = (error) => !!error.response && error.response.status >= 400 && error.response.status < 500 && error.response.status !== 401;

/**
 * Sends waiting changes in order. Stops at the first network problem (the rest
 * waits for the next try). Returns { sent, failed }.
 */
export const flushOutbox = () => {
    if (flushing) return flushing;
    flushing = (async () => {
        let sent = 0;
        let failed = 0;
        const state = await NetInfo.fetch();
        if (!state.isConnected) return { sent, failed };
        const { userId, scope, isContext } = await currentScope();
        if (!userId) return { sent, failed };
        const headers = isContext && scope ? { 'X-Company-Context': scope } : {};

        // eslint-disable-next-line no-constant-condition
        while (true) {
            const items = await readAll();
            const item = items.find(i => i.userId === userId && i.scope === scope && i.status === 'pending');
            if (!item) break;
            try {
                if (item.kind === 'create') {
                    const res = await apiClient.post('/people', item.payload, { headers, skipErrorScreen: true });
                    const serverId = res.data?.id || res.data?.person?.id;
                    const after = (await readAll()).filter(i => i.id !== item.id);
                    // Later edits made to this contact now point at its real id
                    if (serverId) after.forEach(i => { if (i.personId === item.personId) i.personId = serverId; });
                    await writeAll(after);
                } else {
                    await apiClient.put(`/people/${item.personId}`, item.payload, { headers, skipErrorScreen: true });
                    await writeAll((await readAll()).filter(i => i.id !== item.id));
                }
                sent += 1;
            } catch (error) {
                if (isRefusal(error)) {
                    const data = error.response.data || {};
                    const all = await readAll();
                    const target = all.find(i => i.id === item.id);
                    if (target) {
                        target.status = 'failed';
                        target.error = data.message || 'The server did not accept this change';
                        target.errorCode = data.code || null;
                        target.existingId = data.existing?.id || null;
                    }
                    await writeAll(all);
                    failed += 1;
                    continue;
                }
                // Offline again, server asleep, session expired...: try again later
                if (!isOfflineError(error)) console.warn('Outbox sync stopped:', error.message);
                break;
            }
        }
        return { sent, failed };
    })().finally(() => { flushing = null; });
    return flushing;
};

/** Sends a change from "Needs attention" again (optionally with extra fields, e.g. allow_duplicate_name) */
export const retryOutboxItem = async (itemId, extra = {}) => {
    const items = await readAll();
    const item = items.find(i => i.id === itemId);
    if (!item) return;
    item.payload = { ...item.payload, ...extra };
    item.status = 'pending';
    delete item.error;
    delete item.errorCode;
    await writeAll(items);
    return flushOutbox();
};

/** Drops a waiting change (and, for a new contact, its later edits) */
export const discardOutboxItem = async (itemId) => {
    const items = await readAll();
    const item = items.find(i => i.id === itemId);
    if (!item) return;
    await writeAll(items.filter(i => i.id !== itemId && !(item.kind === 'create' && i.personId === item.personId)));
};
