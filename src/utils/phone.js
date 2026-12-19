import { PhoneNumberUtil, PhoneNumberType, PhoneNumberFormat } from 'google-libphonenumber';

const util = PhoneNumberUtil.getInstance();
const MOBILE_TYPES = [PhoneNumberType.MOBILE, PhoneNumberType.FIXED_LINE_OR_MOBILE];

/** An example mobile number of a country, e.g. IN -> { digits: 10, sample: '8123456789' } */
export const mobileExample = (iso) => {
    try {
        const ex = util.getExampleNumberForType(iso, PhoneNumberType.MOBILE);
        if (!ex) return null;
        return {
            digits: String(ex.getNationalNumber()).length,
            sample: String(ex.getNationalNumber()),
        };
    } catch (e) {
        return null;
    }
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

/** Splits a saved number ('+919876543210') into its country and national digits */
export const splitStoredMobile = (stored, fallbackIso = 'IN') => {
    const value = String(stored || '').trim();
    if (!value) return { iso: fallbackIso, national: '' };
    try {
        const number = value.startsWith('+') ? util.parse(value) : util.parse(value, fallbackIso);
        return {
            iso: util.getRegionCodeForNumber(number) || fallbackIso,
            national: String(number.getNationalNumber()),
        };
    } catch (e) {
        return { iso: fallbackIso, national: value.replace(/\D/g, '') };
    }
};
