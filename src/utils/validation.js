/**
 * Shared form validation. Each rule returns an error message, or '' when the value is fine.
 * A form calls validate({ field: [rule, rule] }, values) and gets back { field: message }
 * for every field that failed (empty object = valid).
 */

const text = v => (v === null || v === undefined ? '' : String(v)).trim();

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const rules = {
    required: (label) => v => (text(v) ? '' : `${label} is required`),
    // For pickers/chips: "Please select a role" reads better than "Role is required"
    selected: (label) => v => (text(v) ? '' : `Please select ${label}`),
    email: (label = 'Email') => v =>
        !text(v) || EMAIL_RE.test(text(v)) ? '' : `Enter a valid ${label.toLowerCase()} (e.g. name@company.com)`,
    // Indian-style mobile: optional +/country code, 10 to 15 digits in total
    mobile: (label = 'Mobile number') => v => {
        const t = text(v);
        if (!t) return '';
        if (!/^\+?[\d\s-]+$/.test(t)) return `${label} can contain only digits`;
        const digits = t.replace(/\D/g, '');
        if (digits.length < 10) return `${label} must have at least 10 digits`;
        if (digits.length > 15) return `${label} is too long`;
        return '';
    },
    minLength: (label, n) => v => (!text(v) || text(v).length >= n ? '' : `${label} must be at least ${n} characters`),
    maxLength: (label, n) => v => (text(v).length <= n ? '' : `${label} cannot exceed ${n} characters`),
    pattern: (re, message) => v => (!text(v) || re.test(text(v)) ? '' : message),
    match: (getOther, message) => v => (text(v) === text(getOther()) ? '' : message),
};

export const validate = (schema, values) => {
    const errors = {};
    Object.keys(schema).forEach(field => {
        const fieldRules = schema[field];
        if (!fieldRules) return;
        for (const rule of fieldRules) {
            const msg = rule(values[field]);
            if (msg) { errors[field] = msg; break; }
        }
    });
    return errors;
};

export const hasErrors = errors => Object.keys(errors).length > 0;

// Removes one field's error (call when the user edits that field)
export const clearError = (setErrors, field) =>
    setErrors(prev => {
        if (!prev[field]) return prev;
        const next = { ...prev };
        delete next[field];
        return next;
    });

// Maps a server error message to the field it is about, so it shows under that field
export const serverFieldError = (message = '') => {
    const m = message.toLowerCase();
    if (m.includes('email')) return 'email';
    if (m.includes('mobile')) return 'mobile';
    if (m.includes('code')) return 'code';
    if (m.includes('name')) return 'name';
    return null;
};
