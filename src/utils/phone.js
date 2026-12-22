import { PhoneNumberUtil, PhoneNumberType, PhoneNumberFormat } from 'google-libphonenumber';

const util = PhoneNumberUtil.getInstance();
const MOBILE_TYPES = [PhoneNumberType.MOBILE, PhoneNumberType.FIXED_LINE_OR_MOBILE];

/** An example mobile number of a country, e.g. IN -> { digits: 10, sample: '8123456789' } */
export const mobileExample = (iso) => {
    try {
        const ex = util.getExampleNumberForType(iso, PhoneNumberType.MOBILE);
        if (!ex) return null;
        // Some countries (e.g. Côte d'Ivoire) keep a leading 0 as part of the number
        const sample = (ex.getItalianLeadingZero() ? '0' : '') + String(ex.getNationalNumber());
        return { digits: sample.length, sample };
    } catch (e) {
        return null;
    }
};

/** Most digits a mobile number of this country can have (national part, without the country code) */
export const mobileMaxDigits = (iso) => {
    try {
        const meta = util.getMetadataForRegion(iso);
        const lengths = meta?.getMobile()?.possibleLengthArray() || [];
        const all = lengths.length ? lengths : (meta?.getGeneralDesc()?.possibleLengthArray() || []);
        return all.length ? Math.max(...all) : 15;
    } catch (e) {
        return 15;
    }
};

/**
 * Keeps what can be part of this country's mobile number: digits only, no leading 0
 * (a trunk prefix, unless that country's numbers really start with 0), at most its length.
 */
export const cleanMobileInput = (text, iso) => {
    let digits = String(text || '').replace(/\D/g, '');
    if (!String(mobileExample(iso)?.sample || '').startsWith('0')) digits = digits.replace(/^0+/, '');
    return digits.slice(0, mobileMaxDigits(iso));
};

/**
 * Checks a mobile number typed for the selected country (ISO code such as 'IN').
 * Returns { ok: true, e164: '+919876543210' } or { ok: false, message }.
 * An empty number is fine (mobile is optional).
 */
export const checkMobile = (typed, iso, countryName = 'the selected country') => {
    const digits = String(typed || '').replace(/\D/g, '');
    if (!digits) return { ok: true, e164: '' };
    const ex = mobileExample(iso);
    const expected = ex ? ` (${ex.digits} digits, e.g. ${ex.sample})` : '';
    let number;
    try {
        number = util.parse(digits, iso);
    } catch (e) {
        return { ok: false, message: `Enter a valid mobile number for ${countryName}${expected}` };
    }
    if (!util.isValidNumberForRegion(number, iso)) {
        return { ok: false, message: `Enter a valid mobile number for ${countryName}${expected}` };
    }
    if (!MOBILE_TYPES.includes(util.getNumberType(number))) {
        return { ok: false, message: `This is not a valid mobile number for ${countryName}${expected}` };
    }
    return {
        ok: true,
        e164: util.format(number, PhoneNumberFormat.E164),
        callingCode: `+${number.getCountryCode()}`,
    };
};

/** A saved number shown readably, e.g. '+919876543210' -> '+91 98765 43210' */
export const displayMobile = (stored) => {
    const value = String(stored || '').trim();
    if (!value) return '';
    try {
        return util.format(value.startsWith('+') ? util.parse(value) : util.parse(value, 'IN'), PhoneNumberFormat.INTERNATIONAL);
    } catch (e) {
        return value;
    }
};

/** Splits a saved number ('+919876543210') into its country and national digits */
export const splitStoredMobile = (stored, fallbackIso = 'IN') => {
    const value = String(stored || '').trim();
    if (!value) return { iso: fallbackIso, national: '' };
    try {
        const number = value.startsWith('+') ? util.parse(value) : util.parse(value, fallbackIso);
        return {
            iso: util.getRegionCodeForNumber(number) || fallbackIso,
            national: (number.getItalianLeadingZero() ? '0' : '') + String(number.getNationalNumber()),
        };
    } catch (e) {
        return { iso: fallbackIso, national: value.replace(/\D/g, '') };
    }
};

/**
 * A number from the phone's contacts ('098765 43210', '+91 98765-43210') in the saved form.
 * Numbers without a country code are read as numbers of defaultIso.
 * Returns { e164, callingCode, mobile } or null when it isn't a valid number.
 */
export const phoneBookNumber = (raw, defaultIso = 'IN') => {
    const text = String(raw || '').trim().replace(/^00/, '+');
    if (!text.replace(/\D/g, '')) return null;
    try {
        const number = text.startsWith('+') ? util.parse(text) : util.parse(text, defaultIso);
        if (!util.isValidNumber(number)) return null;
        return {
            e164: util.format(number, PhoneNumberFormat.E164),
            callingCode: `+${number.getCountryCode()}`,
            mobile: MOBILE_TYPES.includes(util.getNumberType(number)),
        };
    } catch (e) {
        return null;
    }
};
