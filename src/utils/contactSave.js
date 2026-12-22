import apiClient from '../api/client';
import { isOfflineError } from './offlineCache';
import { queueUpdate, isLocalId } from './outbox';
import { emitPersonChanged } from './personEvents';

/**
 * Saves changes to a contact now, or on this phone when there is no internet
 * (sent later by the sync). Tells open screens about the change.
 * display: how the change looks until synced (e.g. a status' name and colour).
 * Returns { offline } ; throws the server's error otherwise.
 */
export const saveContactChanges = async (person, changes, display = {}) => {
    if (!isLocalId(person.id)) {
        try {
            await apiClient.put(`/people/${person.id}`, changes, {
                headers: person.entity_id ? { 'X-Company-Context': person.entity_id } : {},
            });
            emitPersonChanged(person.id, changes, display);
            return { offline: false };
        } catch (error) {
            if (!isOfflineError(error)) throw error;
        }
    }
    await queueUpdate(person.id, changes, display);
    emitPersonChanged(person.id, changes, { ...display, _pending: true });
    return { offline: true };
};
