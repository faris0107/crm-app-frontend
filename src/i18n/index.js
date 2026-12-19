import React from 'react';
import { Text, TextInput, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import TA from './ta';

/**
 * App language (English / Tamil).
 *
 * The app's texts are written in English. When Tamil is chosen, every text shown
 * by <Text>, placeholders of <TextInput> and Alert texts are looked up in the
 * Tamil dictionary (src/i18n/ta.js) and replaced when a translation exists:
 *   - exact texts:            'Save'           -> 'சேமி'
 *   - texts with values:      '{x} is required' -> '{x} தேவை'
 *     (the value itself is translated too: 'Full name is required' -> 'முழுப் பெயர் தேவை')
 * Anything not in the dictionary (names, notes, statuses created by admins) is shown
 * as typed.
 */
export const LANGUAGES = [
    { code: 'en', label: 'English' },
    { code: 'ta', label: 'தமிழ்' },
];
const STORAGE_KEY = 'appLanguage';

let current = 'en';
const listeners = new Set();

export const getLanguage = () => current;

export const loadLanguage = async () => {
    try {
        const saved = await AsyncStorage.getItem(STORAGE_KEY);
        if (saved === 'ta' || saved === 'en') current = saved;
    } catch (e) { /* default English */ }
    return current;
};

export const setLanguage = async (code) => {
    if (code !== 'ta' && code !== 'en') return;
    current = code;
    cache.clear();
    await AsyncStorage.setItem(STORAGE_KEY, code);
    listeners.forEach(fn => fn(code));
};

export const subscribeLanguage = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
};

// ---- Dictionary lookup ----
const exact = new Map();
const exactLower = new Map();
Object.entries(TA.exact).forEach(([en, ta]) => {
    exact.set(en, ta);
    exactLower.set(en.toLowerCase(), ta);
});

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Longer fixed text first, so the most specific pattern wins
const patterns = TA.patterns
    .map(([en, ta]) => ({
        re: new RegExp(`^${en.split('{x}').map(escapeRe).join('([\\s\\S]+?)')}$`),
        ta,
        weight: en.replace(/\{x\}/g, '').length,
    }))
    .sort((a, b) => b.weight - a.weight);

const cache = new Map();

const lookup = (text, depth) => {
    if (exact.has(text)) return exact.get(text);
    const low = text.toLowerCase();
    if (exactLower.has(low)) return exactLower.get(low);
    if (depth > 3) return null;
    for (const p of patterns) {
        const m = p.re.exec(text);
        if (m) {
            // {x} takes the values in order; {1}, {2}... pick a value when Tamil needs another order
            let i = 0;
            return p.ta.replace(/\{(x|\d)\}/g, (_, which) => {
                const index = which === 'x' ? (i += 1) : Number(which);
                return translateText(m[index] ?? '', depth + 1);
            });
        }
    }
    return null;
};

/** Tamil for an English text, or the text itself when there is no translation */
const translateText = (text, depth = 0) => {
    if (typeof text !== 'string' || !text.trim()) return text;
    // Keep the surrounding spaces / line breaks
    const lead = text.match(/^\s*/)[0];
    const trail = text.match(/\s*$/)[0];
    const core = text.slice(lead.length, text.length - trail.length);
    // Multi-line messages: translate line by line when the whole has no entry
    const found = lookup(core, depth);
    if (found !== null) return lead + found + trail;
    if (core.includes('\n')) {
        return lead + core.split('\n').map(line => translateText(line, depth + 1)).join('\n') + trail;
    }
    return text;
};

/** Translates a text for the current language (English returns it unchanged) */
export const t = (text) => {
    if (current === 'en' || typeof text !== 'string') return text;
    if (cache.has(text)) return cache.get(text);
    const out = translateText(text);
    if (cache.size > 3000) cache.clear();
    cache.set(text, out);
    return out;
};

/** Children of a <Text>: plain texts, or texts mixed with numbers/values */
const translateChildren = (children) => {
    if (current === 'en' || children == null) return children;
    if (typeof children === 'string') return t(children);
    if (Array.isArray(children)) {
        if (children.every(c => typeof c === 'string' || typeof c === 'number')) {
            const joined = children.join('');
            const out = t(joined);
            if (out !== joined) return out;
        }
        return children.map(c => (typeof c === 'string' ? t(c) : c));
    }
    return children;
};

// ---- Hook into the components that show text ----
let installed = false;
export const installTranslations = () => {
    if (installed) return;
    installed = true;

    const patchRender = (Component, transformProps) => {
        if (Component && typeof Component.render === 'function') {
            const original = Component.render;
            Component.render = function render(props, ref) {
                return original.call(this, current === 'en' ? props : transformProps(props), ref);
            };
        }
    };

    patchRender(Text, (props) => (props.children == null ? props : { ...props, children: translateChildren(props.children) }));
    patchRender(TextInput, (props) => (props.placeholder ? { ...props, placeholder: t(props.placeholder) } : props));

    const originalAlert = Alert.alert;
    Alert.alert = (title, message, buttons, options) => originalAlert(
        t(title),
        t(message),
        Array.isArray(buttons) ? buttons.map(b => ({ ...b, text: t(b.text) })) : buttons,
        options
    );
};

/** Re-renders a component when the language changes */
export const useLanguage = () => {
    const [lang, setLang] = React.useState(current);
    React.useEffect(() => subscribeLanguage(setLang), []);
    return lang;
};
