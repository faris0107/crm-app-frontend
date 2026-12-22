// "This contact changed" signal, so screens that show it (list, detail) update at once
const listeners = new Set();

export const subscribePersonChanges = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
};

export const emitPersonChanged = (personId, changes = {}, display = {}) => {
    listeners.forEach(fn => {
        try { fn(personId, changes, display); } catch (e) { /* a screen's handler failing must not stop others */ }
    });
};
