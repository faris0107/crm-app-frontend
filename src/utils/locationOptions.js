/**
 * Country / state / city names from the country-state-city package, for the
 * typing suggestions on the contact form. The package data is large, so it is
 * loaded on first use (not at app start) and the lists are cached.
 */
let lib = null;
const load = () => {
    if (!lib) lib = require('country-state-city');
    return lib;
};

const cache = new Map();
const cached = (key, build) => {
    if (!cache.has(key)) cache.set(key, build());
    return cache.get(key);
};

const norm = (s) => String(s || '').trim().toLowerCase();

/** The package's country for a typed name or ISO code ("India", "india", "IN") */
const findCountry = (name) => {
    const n = norm(name);
    if (!n) return null;
    return load().Country.getAllCountries().find(c => norm(c.name) === n || norm(c.isoCode) === n) || null;
};

const findState = (country, name) => {
    const n = norm(name);
    if (!country || !n) return null;
    return load().State.getStatesOfCountry(country.isoCode)
        .find(s => norm(s.name) === n || norm(s.isoCode) === n) || null;
};

/** Country name for an ISO code ('IN' -> 'India') */
export const countryNameOf = (iso) =>
    load().Country.getCountryByCode(String(iso || '').toUpperCase())?.name || iso;

export const countryNames = () =>
    cached('countries', () => load().Country.getAllCountries().map(c => c.name));

/** States of the chosen country (none until a known country is entered) */
export const stateNames = (countryName) => {
    const country = findCountry(countryName);
    if (!country) return [];
    return cached(`s:${country.isoCode}`, () => load().State.getStatesOfCountry(country.isoCode).map(s => s.name));
};

/** Cities of the chosen state, or of the whole country when no known state is entered */
export const cityNames = (countryName, stateName) => {
    const country = findCountry(countryName);
    if (!country) return [];
    const state = findState(country, stateName);
    if (state) {
        return cached(`c:${country.isoCode}:${state.isoCode}`, () =>
            load().City.getCitiesOfState(country.isoCode, state.isoCode).map(c => c.name));
    }
    return cached(`c:${country.isoCode}`, () =>
        [...new Set(load().City.getCitiesOfCountry(country.isoCode).map(c => c.name))]);
};
