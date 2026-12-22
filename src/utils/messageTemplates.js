import AsyncStorage from '@react-native-async-storage/async-storage';

export const PLACEHOLDERS = [
    { key: '{name}', label: 'Contact name' },
    { key: '{my_name}', label: 'My name' },
    { key: '{company}', label: 'Company' },
];

/** Puts the real values into a template: {name}, {my_name}, {company} (any letter case) */
export const fillTemplate = (body, values) =>
    String(body || '').replace(/\{(name|my_name|company)\}/gi, (_, key) => values[key.toLowerCase()] ?? '');

/** The values for a contact, from the signed-in person and their company */
export const templateValues = async (person) => {
    const [[, userJson], [, activeName]] = await AsyncStorage.multiGet(['user', 'activeCompanyName']);
    const user = userJson ? JSON.parse(userJson) : {};
    const workspace = user.workspace && user.workspace !== 'System' && user.workspace !== 'Workspace' ? user.workspace : '';
    return {
        name: String(person?.name || '').trim(),
        my_name: String(user.name || '').trim(),
        company: (activeName && activeName !== 'null' ? activeName : '') || workspace,
    };
};
