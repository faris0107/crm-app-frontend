import { Linking } from 'react-native';
import { appAlert } from '../components/AppAlert';
import { markCallStarted } from './callTracker';
import apiClient from '../api/client';
import { isLocalId } from './outbox';

// Templates: the picker registers itself here (see WhatsAppTemplateHost)
let templatePicker = null;
export const setTemplatePicker = (fn) => { templatePicker = fn; };

/**
 * Phone number in international form without "+", as WhatsApp needs it.
 * A 10-digit local number gets the contact's country code (default +91).
 */
export const internationalNumber = (mobile, countryCode = '+91') => {
    let digits = String(mobile || '').replace(/\D/g, '');
    if (!digits) return '';
    const code = String(countryCode || '+91').replace(/\D/g, '') || '91';
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1); // 0 trunk prefix
    if (digits.length <= 10) return code + digits;
    return digits;
};

const noNumber = () => appAlert('No mobile number', 'This contact has no mobile number saved.');

/**
 * Opens the phone's dialer. With askResult, the app asks "how did the call go?"
 * when the person comes back (only for someone allowed to update this contact).
 */
export const callContact = (person, { askResult = false } = {}) => {
    if (!person?.mobile) return noNumber();
    Linking.openURL(`tel:${String(person.mobile).replace(/[^\d+]/g, '')}`)
        .then(() => {
            if (askResult) markCallStarted(person);
            // Counted in the activity report (best effort: skipped without internet)
            if (person.id && !isLocalId(person.id)) {
                apiClient.post(`/people/${person.id}/call`, null, {
                    headers: person.entity_id ? { 'X-Company-Context': person.entity_id } : {},
                    skipErrorScreen: true,
                }).catch(() => {});
            }
        })
        .catch(() => appAlert('Cannot call', 'This phone cannot make calls.'));
};

export const smsContact = (person) => {
    if (!person?.mobile) return noNumber();
    Linking.openURL(`sms:${String(person.mobile).replace(/[^\d+]/g, '')}`)
        .catch(() => appAlert('Cannot send SMS', 'No messaging app found.'));
};

/**
 * Opens WhatsApp for the contact. Without a text, the company's message templates
 * are offered first (when there are any).
 */
export const whatsappContact = (person, text) => {
    if (!person?.mobile) return noNumber();
    if (text === undefined && templatePicker) {
        templatePicker(person, (chosen) => openWhatsApp(person, chosen || ''));
        return;
    }
    openWhatsApp(person, text || '');
};

const openWhatsApp = (person, text) => {
    const number = internationalNumber(person.mobile, person.country_code);
    const query = text ? `&text=${encodeURIComponent(text)}` : '';
    // The app link opens WhatsApp directly; the web link works when the app is missing
    Linking.openURL(`whatsapp://send?phone=${number}${query}`)
        .catch(() => Linking.openURL(`https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`))
        .catch(() => appAlert('WhatsApp not available', 'Install WhatsApp to message this contact.'));
};
