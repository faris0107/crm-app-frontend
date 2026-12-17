// Fixed choices for the outcome of a call / message. Anything else is saved as typed ("Other").
export const CALL_STATUSES = [
    'Answered',
    'Not answered',
    'Busy',
    'Switched off',
    'Not reachable',
    'Wrong number',
    'Call back later',
    'Interested',
    'Not interested',
];

export const MESSAGE_STATUSES = [
    'Sent',
    'Delivered',
    'Read',
    'Replied',
    'No reply',
    'Not delivered',
    'Interested',
    'Not interested',
];

export const OUTCOME_MAX_LENGTH = 100;

// Colour hint for a status (custom "Other" values are neutral)
const GOOD = ['Answered', 'Replied', 'Interested', 'Read', 'Delivered', 'Sent'];
const BAD = ['Wrong number', 'Not interested', 'Not delivered'];
export const outcomeColor = (value) => {
    if (!value) return '#94A3B8';
    if (GOOD.includes(value)) return '#10B981';
    if (BAD.includes(value)) return '#EF4444';
    return '#F59E0B';
};
