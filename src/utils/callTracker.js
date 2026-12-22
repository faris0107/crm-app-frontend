// The call started from the app, so its result can be asked when the person comes back
let pending = null;

export const markCallStarted = (person) => {
    pending = { person, startedAt: Date.now() };
};

/** The call waiting for its result (once), or null */
export const takePendingCall = () => {
    const call = pending;
    pending = null;
    return call;
};
