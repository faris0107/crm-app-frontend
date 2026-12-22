// Dates as YYYY-MM-DD in the phone's own timezone (follow-ups are calendar days)
const pad = (n) => String(n).padStart(2, '0');

export const toDateOnly = (date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const todayLocal = () => toDateOnly(new Date());

export const addDaysLocal = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return toDateOnly(d);
};

// Parses YYYY-MM-DD as a local date (new Date('2026-12-16') would be UTC midnight)
const parseDateOnly = (value) => {
    const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
};

export const isValidDateOnly = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
    const d = parseDateOnly(value);
    return toDateOnly(d) === value;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const formatDateOnly = (value) => {
    if (!value) return '';
    const d = parseDateOnly(value);
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

/**
 * How a follow-up date reads in lists: { label, tone } where tone is
 * 'overdue' | 'today' | 'upcoming'. Null when there is no date.
 */
export const followUpInfo = (value) => {
    if (!value) return null;
    const date = String(value).slice(0, 10);
    const today = todayLocal();
    if (date < today) {
        const days = Math.round((parseDateOnly(today) - parseDateOnly(date)) / 86400000);
        return { label: days === 1 ? 'Overdue 1 day' : `Overdue ${days} days`, tone: 'overdue' };
    }
    if (date === today) return { label: 'Follow up today', tone: 'today' };
    if (date === addDaysLocal(1)) return { label: 'Follow up tomorrow', tone: 'upcoming' };
    return { label: `Follow up ${formatDateOnly(date)}`, tone: 'upcoming' };
};

export const FOLLOW_UP_COLORS = {
    overdue: '#DC2626',
    today: '#D97706',
    upcoming: '#2563EB',
};

// Quick choices shown under the follow-up field and on the contact screen
export const FOLLOW_UP_PRESETS = [
    { label: 'Today', days: 0 },
    { label: 'Tomorrow', days: 1 },
    { label: 'In 3 days', days: 3 },
    { label: 'Next week', days: 7 },
    { label: 'In 2 weeks', days: 14 },
];

// ---- Follow-up time ("HH:MM", 24-hour) ----
export const TIME_24H = /^([01]\d|2[0-3]):[0-5]\d$/;

/** '15:30' -> '3:30 PM' */
export const formatTime = (value) => {
    if (!TIME_24H.test(value || '')) return '';
    const [h, m] = value.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/** A local date + time as a Date ('2026-12-24', '10:30') */
export const localDateTime = (date, time) => {
    const [y, mo, d] = String(date).slice(0, 10).split('-').map(Number);
    const [h, mi] = String(time || '00:00').split(':').map(Number);
    return new Date(y, mo - 1, d, h, mi, 0, 0);
};

// Quick follow-up times
export const FOLLOW_UP_TIMES = [
    { label: 'Morning', value: '10:00' },
    { label: 'Afternoon', value: '14:00' },
    { label: 'Evening', value: '18:00' },
];
