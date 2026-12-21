import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator, Modal } from 'react-native';
import { Colors } from '../theme/Colors';
import AppInput from '../components/AppInput';
import AppButton from '../components/AppButton';
import apiClient from '../api/client';
import Icon from 'react-native-vector-icons/Feather';
import { normalize } from '../theme/Scaling';
import AppConfirmModal from '../components/AppConfirmModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FieldLabel, FieldError, RequiredNote, FormErrorBanner } from '../components/FormField';
import { Bone } from '../components/Skeleton';
import { useLoginIdField, LoginIdInput } from '../components/LoginIdField';
import { rules, validate, hasErrors, serverFieldError } from '../utils/validation';

const AddUserScreen = ({ navigation, route }) => {
    const editUser = route.params?.user;
    const [loading, setLoading] = useState(false);
    const [currentUser, setCurrentUser] = useState(null);
    const [companies, setCompanies] = useState([]);
    const [roles, setRoles] = useState([]);
    const [admins, setAdmins] = useState([]);
    const [allL1, setAllL1] = useState([]);
    const [selectedAdminId, setSelectedAdminId] = useState(null);
    const [activeCompanyId, setActiveCompanyId] = useState(null);
    // Changing the role of someone with a team (e.g. an L1 made Admin): pick the team's new manager
    const [reassign, setReassign] = useState(null);
    const [formData, setFormData] = useState({
        name: editUser?.name || '',
        email: editUser?.email || '',
        password: '',
        user_code: editUser?.user_code || '',
        role_id: editUser?.role_id || '',
        entity_id: editUser?.entity_id || '',
        parent_id: editUser?.parent_id || ''
    });
    const [modalConfig, setModalConfig] = useState({ visible: false, title: '', message: '', onConfirm: () => { } });
    const [errors, setErrors] = useState({});
    const scrollRef = React.useRef(null);
    // Sign-in User ID. Looking up the email (new user, or email changed) finds people who
    // already have an account in another company: their ID is reused and locked.
    const emailChanged = !editUser || formData.email.trim().toLowerCase() !== (editUser.email || '').toLowerCase();
    const loginField = useLoginIdField({
        initialLoginId: editUser?.login_id || '',
        email: emailChanged ? formData.email : '',
        enabled: true,
    });
    const existingPerson = !!loginField.person; // keeps their own password

    // Updates a field and clears its error as soon as the user changes it
    // alsoClear: other error keys that this change resolves (e.g. picking a role clears the parent errors)
    const setField = (field, value, alsoClear = []) => {
        setFormData(prev => ({ ...prev, [field]: value }));
        setErrors(prev => {
            const next = { ...prev };
            [field, ...alsoClear].forEach(k => delete next[k]);
            return next;
        });
    };

    useEffect(() => {
        const fetchContext = async () => {
            const userDataString = await AsyncStorage.getItem('user');
            if (userDataString) {
                const parsed = JSON.parse(userDataString);
                if (parsed.role) parsed.role = parsed.role.toUpperCase();
                setCurrentUser(parsed);

                // Fetch active context for SuperAdmin
                let activeId = null;
                if (!parsed.entity_id) {
                    activeId = await AsyncStorage.getItem('activeCompanyId');
                    setActiveCompanyId(activeId);
                }

                // If switched to a company or is a tenant user, lock the company
                const effectiveEntityId = activeId || parsed.entity_id;
                if (effectiveEntityId && !editUser) {
                    setFormData(prev => ({ ...prev, entity_id: effectiveEntityId }));
                }

                // Fetch data needed for selection
                try {
                    const [roleRes, compRes] = await Promise.all([
                        apiClient.get('/roles'),
                        !parsed.entity_id ? apiClient.get('/companies') : Promise.resolve({ data: [] })
                    ]);

                    const rolesList = roleRes.data;
                    setRoles(rolesList);
                    if (!parsed.entity_id) setCompanies(compRes.data);

                    // --- Pre-fill logic ---
                    const preFill = route.params?.preFill;
                    if (preFill) {
                        const targetRole = rolesList.find(r => r.name === preFill.roleName);
                        setFormData(prev => ({
                            ...prev,
                            entity_id: preFill.entity_id || prev.entity_id,
                            parent_id: preFill.parent_id || prev.parent_id,
                            role_id: targetRole ? targetRole.id : prev.role_id
                        }));

                        if (preFill.roleName === 'L2') {
                            // Find the L1's parent (the Admin) to set selectedAdminId
                            try {
                                const l1UserRes = await apiClient.get(`/users/${preFill.parent_id}`);
                                const l1User = l1UserRes.data;
                                if (l1User && l1User.parent_id) {
                                    setSelectedAdminId(l1User.parent_id);
                                }
                            } catch (e) {
                                console.log('Failed to fetch L1 parent', e);
                            }
                        }
                    } else if (parsed.role === 'ADMIN') {
                        // If user is Admin, they are the parent for any staff they create
                        setAdmins([parsed]);
                        setFormData(prev => ({ ...prev, parent_id: parsed.id }));
                    }

                    // Default role logic if not pre-filled
                    if (!editUser && !preFill && !formData.role_id) {
                        let defaultRoleName = 'L1';
                        if (parsed.role === 'L1') defaultRoleName = 'L2';
                        if (parsed.role === 'L2') defaultRoleName = 'USER';
                        if (!parsed.entity_id) defaultRoleName = 'ADMIN';

                        const defaultRole = rolesList.find(r => r.name === defaultRoleName);
                        if (defaultRole) setFormData(prev => ({ ...prev, role_id: defaultRole.id }));
                    }
                } catch (error) {
                    console.error('Failed to fetch roles/companies', error);
                }
            }
        };
        fetchContext();
    }, []);

    // Roles belong to a company. A Super Admin sees every company's roles, so keep the chosen
    // role name (ADMIN / L1 / L2) but use that company's own role when the company changes.
    useEffect(() => {
        if (!formData.entity_id || !formData.role_id) return;
        const current = roles.find(r => r.id === formData.role_id);
        if (!current || !current.entity_id || current.entity_id === formData.entity_id) return;
        const same = roles.find(r => r.name === current.name && r.entity_id === formData.entity_id);
        if (same) setFormData(prev => ({ ...prev, role_id: same.id }));
    }, [formData.entity_id, formData.role_id, roles]);

    // Fetch admins when company changes
    useEffect(() => {
        const fetchParents = async () => {
            if (formData.entity_id && currentUser?.role !== 'STAFF') {
                try {
                    const response = await apiClient.get(`/users?entity_id=${formData.entity_id}`);
                    const selectedRoleName = roles.find(r => r.id === formData.role_id)?.name;

                    let filteredParents = [];
                    if (selectedRoleName === 'L1') {
                        // L1 needs an ADMIN parent
                        let adminsList = response.data.filter(u => u.Role?.name === 'ADMIN');
                        if (currentUser.role === 'ADMIN') {
                            adminsList = adminsList.filter(u => u.id === currentUser.id);
                        }
                        setAdmins(adminsList);
                        if (adminsList.length === 1) {
                            setFormData(prev => ({ ...prev, parent_id: adminsList[0].id }));
                        }
                    } else if (selectedRoleName === 'L2') {
                        // L2 needs an L1 parent
                        let adminsList = response.data.filter(u => u.Role?.name === 'ADMIN');
                        let l1List = response.data.filter(u => u.Role?.name === 'L1');

                        if (currentUser.role === 'ADMIN') {
                            adminsList = adminsList.filter(u => u.id === currentUser.id);
                            l1List = l1List.filter(u => u.parent_id === currentUser.id);
                        } else if (currentUser.role === 'L1') {
                            // Find 'Me' in the latest list to get the most accurate parent_id
                            const me = response.data.find(u => String(u.id) === String(currentUser.id));
                            const myParentId = me?.parent_id || currentUser.parent_id;

                            const parentAdmin = adminsList.find(a => String(a.id) === String(myParentId));

                            if (parentAdmin) {
                                // Strictly show only the direct parent
                                adminsList = [parentAdmin];
                                setSelectedAdminId(parentAdmin.id);
                            } else {
                                // If parent not found, show nothing to maintain privacy
                                adminsList = [];
                            }
                            l1List = l1List.filter(u => u.id === currentUser.id);
                        }

                        setAdmins(adminsList);
                        setAllL1(l1List);

                        // Auto-selection logic
                        if (currentUser.role === 'ADMIN') {
                            setSelectedAdminId(currentUser.id);
                        } else if (currentUser.role === 'L1') {
                            const pId = currentUser.parent_id || (adminsList.length === 1 ? adminsList[0].id : null);
                            setSelectedAdminId(pId);
                            setFormData(prev => ({ ...prev, parent_id: currentUser.id }));
                        }
                    }
                } catch (error) {
                    console.error('Failed to fetch parent candidates:', error);
                }
            }
        };
        fetchParents();
    }, [formData.entity_id, formData.role_id, roles, currentUser]);

    const validateForm = () => {
        const selectedRole = roles.find(r => r.id === formData.role_id)?.name;
        const errs = validate({
            name: [rules.required('Full name'), rules.minLength('Full name', 2), rules.maxLength('Full name', 100)],
            email: [rules.required('Email address'), rules.email('Email address')],
            password: (editUser || existingPerson)
                ? [rules.minLength('Password', 6)]
                : [rules.required('Temporary password'), rules.minLength('Password', 6)],
            user_code: [rules.maxLength('User code', 20),
                rules.pattern(/^[A-Z0-9_-]+$/, 'User code can contain only letters, numbers, - and _')],
            role_id: [rules.selected('a role')],
        }, formData);

        const loginIdMsg = loginField.validate(!editUser && loginField.required);
        if (loginIdMsg) errs.login_id = loginIdMsg;
        if (selectedRole === 'L1' && !formData.parent_id) errs.parent_id = 'Please select the reporting Admin';
        if (selectedRole === 'L2') {
            if (!selectedAdminId) errs.admin = 'Please select an Admin';
            else if (!formData.parent_id) errs.parent_id = 'Please select the reporting L1 manager';
        }
        if (['L1', 'L2'].includes(selectedRole) && !formData.entity_id) {
            errs.entity_id = 'Please select a company for this user';
        }
        return errs;
    };

    const handleSubmit = async () => {
        const errs = validateForm();
        setErrors(errs);
        if (hasErrors(errs)) {
            scrollRef.current?.scrollTo({ y: 0, animated: true });
            return;
        }

        setModalConfig({
            visible: true,
            title: editUser ? 'Update User' : 'Add User',
            message: editUser ? 'Save changes for this user account?' : 'Create this new user account?',
            confirmText: editUser ? 'Save' : 'Create',
            type: 'default',
            onCancel: () => setModalConfig(prev => ({ ...prev, visible: false })),
            onConfirm: async () => {
                setModalConfig(prev => ({ ...prev, visible: false }));
                await save();
            }
        });
    };

    // The server asks who takes over this person's team (code REASSIGN_REPORTS)
    const askReassign = async (data) => {
        let candidates = [];
        try {
            const res = await apiClient.get(`/users?entity_id=${data.entity_id}`);
            candidates = (res.data || []).filter(u =>
                u.Role?.name === data.parent_role
                && String(u.id) !== String(editUser?.id)
                && u.active !== false
                // A company Admin hands L2s only to L1s of their own team
                && !(currentUser?.entity_id && currentUser.role === 'ADMIN' && data.parent_role === 'L1'
                    && String(u.parent_id) !== String(currentUser.id)));
        } catch (e) {
            console.error('Failed to load managers', e);
        }
        setReassign({ ...data, candidates });
    };

    const save = async (extra = {}) => {
                setLoading(true);
                try {
                    let res;
                    const payload = { ...formData, login_id: loginField.loginId || undefined, ...extra };
                    if (editUser) {
                        res = await apiClient.put(`/users/${editUser.id}`, payload);
                    } else {
                        res = await apiClient.post('/users', payload);
                    }
                    setModalConfig({
                        visible: true,
                        title: 'Success',
                        // e.g. "already has an account in another company…" (the typed password is not used)
                        message: res.data?.linked_existing_account
                            ? res.data.message
                            : `User ${editUser ? 'updated' : 'created'} successfully`,
                        confirmText: 'OK',
                        type: 'success',
                        onConfirm: () => {
                            setModalConfig(prev => ({ ...prev, visible: false }));
                            navigation.goBack();
                        }
                    });
                } catch (error) {
                    if (error.response?.status === 409 && error.response.data?.code === 'REASSIGN_REPORTS') {
                        await askReassign(error.response.data);
                        return;
                    }
                    const message = error.response?.data?.message || `Failed to ${editUser ? 'update' : 'add'} user`;
                    // "User with this email already exists…" → show it under the email field too
                    const serverField = error.response?.data?.field;
                    const field = serverField || serverFieldError(message);
                    if (field && ['name', 'email', 'login_id'].includes(field)) setErrors({ [field]: message });
                    setModalConfig({
                        visible: true,
                        title: 'Could not save',
                        message,
                        confirmText: 'OK',
                        type: 'danger',
                        onConfirm: () => setModalConfig(prev => ({ ...prev, visible: false }))
                    });
                } finally {
                    setLoading(false);
                }
    };

    const selectedRoleName = roles.find(r => r.id === formData.role_id)?.name;

    const allowedRoles = roles.filter(r => {
        if (!currentUser) return false;

        const isSystem = !currentUser.entity_id;
        const currentRole = currentUser.role;

        // Create L1 for ADMIN, L2 for L1
        if (!['ADMIN', 'L1', 'L2'].includes(r.name)) return false;

        if (isSystem) {
            // SuperAdmin can create ADMIN, L1, L2
            return true;
        }

        if (currentRole === 'ADMIN') {
            // Admin can add a fellow Admin for the company, and L1 / L2 staff
            return ['ADMIN', 'L1', 'L2'].includes(r.name);
        }

        if (currentRole === 'L1') {
            // L1 can create L2
            return r.name === 'L2';
        }

        return false;
    });

    // One chip per role name: the chosen company's own role (a Super Admin gets every company's roles)
    const availableRoles = (formData.entity_id
        ? allowedRoles.filter(r => !r.entity_id || r.entity_id === formData.entity_id)
        : allowedRoles
    ).filter((r, i, list) => list.findIndex(x => x.name === r.name) === i);

    const [showAdminDropdown, setShowAdminDropdown] = useState(false);
    const [showL1Dropdown, setShowL1Dropdown] = useState(false);

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
                    <Icon name="x" size={24} color={Colors.text} />
                </TouchableOpacity>
                <Text style={styles.title}>{editUser ? 'Edit User' : 'Add New User'}</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                <FormErrorBanner count={Object.keys(errors).length} />
                <RequiredNote />
                <AppInput
                    label="Full Name"
                    required
                    placeholder="Enter user's name"
                    value={formData.name}
                    onChangeText={(v) => setField('name', v)}
                    autoCapitalize="words"
                    maxLength={100}
                    error={errors.name}
                />
                <AppInput
                    label="Email Address"
                    required
                    placeholder="user@example.com"
                    value={formData.email}
                    onChangeText={(v) => setField('email', v.trim())}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    error={errors.email}
                />
                <LoginIdInput
                    field={loginField}
                    required={!editUser && loginField.required}
                    error={errors.login_id}
                    onChange={() => setErrors(prev => { const n = { ...prev }; delete n.login_id; return n; })}
                />
                {existingPerson ? (
                    <Text style={styles.passwordNote}>Password: this person keeps their current password.</Text>
                ) : (
                    <AppInput
                        label={editUser ? "Reset Password (optional)" : "Temporary Password"}
                        required={!editUser}
                        placeholder="At least 6 characters"
                        secureTextEntry
                        value={formData.password}
                        onChangeText={(v) => setField('password', v)}
                        error={errors.password}
                    />
                )}
                <AppInput
                    label="User Code"
                    placeholder="e.g. ADM001"
                    value={formData.user_code}
                    onChangeText={(v) => setField('user_code', v.toUpperCase())}
                    maxLength={20}
                    error={errors.user_code}
                />

                <FieldLabel required style={styles.label}>Select Role</FieldLabel>
                <View style={styles.roleGrid}>
                    {availableRoles.length === 0 && [0, 1, 2].map(i => <Bone key={i} width={70} height={34} radius={20} />)}
                    {availableRoles.map((r) => (
                        <TouchableOpacity
                            key={r.id}
                            style={[
                                styles.roleOption,
                                selectedRoleName === r.name && styles.roleOptionSelected
                            ]}
                            onPress={() => setField('role_id', r.id, ['parent_id', 'admin', 'entity_id'])}
                        >
                            <Text style={[
                                styles.roleOptionText,
                                selectedRoleName === r.name && styles.roleOptionTextSelected
                            ]}>{r.name}</Text>
                        </TouchableOpacity>
                    ))}
                </View>
                <FieldError message={errors.role_id} />

                {roles.find(r => r.id === formData.role_id)?.name === 'L1' && (
                    <>
                        <FieldLabel required style={styles.label}>Reporting Admin</FieldLabel>
                        <TouchableOpacity
                            style={[styles.dropdownHeader, errors.parent_id && styles.errorBorder]}
                            onPress={() => setShowAdminDropdown(!showAdminDropdown)}
                        >
                            <Text style={styles.selectedAdminText}>
                                {formData.parent_id
                                    ? admins.find(a => a.id === formData.parent_id)?.name || 'Select an Admin'
                                    : 'Choose Parent Admin'}
                            </Text>
                            <Icon name={showAdminDropdown ? "chevron-up" : "chevron-down"} size={20} color={Colors.textLight} />
                        </TouchableOpacity>

                        {showAdminDropdown && (
                            <View style={styles.dropdownContent}>
                                {admins.length > 0 ? admins.map((a) => (
                                    <TouchableOpacity
                                        key={a.id}
                                        style={[
                                            styles.adminItem,
                                            formData.parent_id === a.id && styles.adminItemSelected
                                        ]}
                                        onPress={() => {
                                            setField('parent_id', a.id);
                                            setShowAdminDropdown(false);
                                        }}
                                    >
                                        <View style={styles.adminItemInfo}>
                                            <Text style={[
                                                styles.adminName,
                                                formData.parent_id === a.id && styles.adminNameSelected
                                            ]}>{a.name}</Text>
                                            <Text style={styles.adminEmail}>{a.email}</Text>
                                        </View>
                                        {formData.parent_id === a.id && (
                                            <Icon name="check" size={16} color={Colors.primary} />
                                        )}
                                    </TouchableOpacity>
                                )) : (
                                    <View style={styles.emptyDropdown}>
                                        <Text style={styles.emptyMsg}>No Admins found.</Text>
                                    </View>
                                )}
                            </View>
                        )}
                        <FieldError message={errors.parent_id} style={styles.fieldErrorGap} />
                    </>
                )}

                {roles.find(r => r.id === formData.role_id)?.name === 'L2' && (
                    <>
                        {/* Step 1: Select Admin */}
                        <FieldLabel required style={styles.label}>Choose Admin</FieldLabel>
                        <TouchableOpacity
                            style={[styles.dropdownHeader, errors.admin && styles.errorBorder]}
                            onPress={() => setShowAdminDropdown(!showAdminDropdown)}
                        >
                            <Text style={styles.selectedAdminText}>
                                {selectedAdminId
                                    ? admins.find(a => a.id === selectedAdminId)?.name || 'Select an Admin'
                                    : 'Choose Parent Admin'}
                            </Text>
                            <Icon name={showAdminDropdown ? "chevron-up" : "chevron-down"} size={20} color={Colors.textLight} />
                        </TouchableOpacity>

                        {showAdminDropdown && (
                            <View style={styles.dropdownContent}>
                                {admins.length > 0 ? admins.map((a) => (
                                    <TouchableOpacity
                                        key={a.id}
                                        style={[
                                            styles.adminItem,
                                            selectedAdminId === a.id && styles.adminItemSelected
                                        ]}
                                        onPress={() => {
                                            setSelectedAdminId(a.id);
                                            setField('parent_id', '', ['admin']);
                                            setShowAdminDropdown(false);
                                        }}
                                    >
                                        <View style={styles.adminItemInfo}>
                                            <Text style={styles.adminName}>{a.name}</Text>
                                            <Text style={styles.adminEmail}>{a.email}</Text>
                                        </View>
                                        {selectedAdminId === a.id && <Icon name="check" size={16} color={Colors.primary} />}
                                    </TouchableOpacity>
                                )) : (
                                    <View style={styles.emptyDropdown}><Text style={styles.emptyMsg}>No Admins found.</Text></View>
                                )}
                            </View>
                        )}
                        <FieldError message={errors.admin} style={styles.fieldErrorGap} />

                        {/* Step 2: Select L1 */}
                        <FieldLabel required style={styles.label}>Reporting L1 Manager</FieldLabel>
                        <TouchableOpacity
                            style={[styles.dropdownHeader, !selectedAdminId && { opacity: 0.5 }, errors.parent_id && styles.errorBorder]}
                            onPress={() => selectedAdminId && setShowL1Dropdown(!showL1Dropdown)}
                            disabled={!selectedAdminId}
                        >
                            <Text style={styles.selectedAdminText}>
                                {formData.parent_id
                                    ? allL1.find(l => l.id === formData.parent_id)?.name || 'Select L1'
                                    : (selectedAdminId ? 'Choose L1' : 'Select Admin First')}
                            </Text>
                            <Icon name={showL1Dropdown ? "chevron-up" : "chevron-down"} size={20} color={Colors.textLight} />
                        </TouchableOpacity>

                        {showL1Dropdown && (
                            <View style={styles.dropdownContent}>
                                {allL1.filter(l => l.parent_id === selectedAdminId).length > 0 ?
                                    allL1.filter(l => l.parent_id === selectedAdminId).map((l) => (
                                        <TouchableOpacity
                                            key={l.id}
                                            style={[
                                                styles.adminItem,
                                                formData.parent_id === l.id && styles.adminItemSelected
                                            ]}
                                            onPress={() => {
                                                setField('parent_id', l.id);
                                                setShowL1Dropdown(false);
                                            }}
                                        >
                                            <View style={styles.adminItemInfo}>
                                                <Text style={styles.adminName}>{l.name}</Text>
                                                <Text style={styles.adminEmail}>{l.email}</Text>
                                            </View>
                                            {formData.parent_id === l.id && <Icon name="check" size={16} color={Colors.primary} />}
                                        </TouchableOpacity>
                                    )) : (
                                        <View style={styles.emptyDropdown}>
                                            <Text style={styles.emptyMsg}>No L1 Managers found under this Admin.</Text>
                                        </View>
                                    )}
                            </View>
                        )}
                        <FieldError message={errors.parent_id} style={styles.fieldErrorGap} />
                    </>
                )}

                {!currentUser?.entity_id && !activeCompanyId && (
                    <>
                        <FieldLabel required style={styles.label}>Select Company</FieldLabel>
                        <View style={styles.companyGrid}>
                            <TouchableOpacity
                                style={[
                                    styles.companyOption,
                                    (formData.entity_id === null || formData.entity_id === '') && styles.companyOptionSelected
                                ]}
                                onPress={() => setField('entity_id', null)}
                            >
                                <Text style={[
                                    styles.companyText,
                                    (formData.entity_id === null || formData.entity_id === '') && styles.companyTextSelected
                                ]}>System (Global)</Text>
                            </TouchableOpacity>
                            {companies.map((c) => (
                                <TouchableOpacity
                                    key={c.id}
                                    style={[
                                        styles.companyOption,
                                        formData.entity_id === c.id && styles.companyOptionSelected
                                    ]}
                                    onPress={() => setField('entity_id', c.id)}
                                >
                                    <Text style={[
                                        styles.companyText,
                                        formData.entity_id === c.id && styles.companyTextSelected
                                    ]}>{c.name}</Text>
                                    <Text style={styles.companyCode}>{c.code}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                        <FieldError message={errors.entity_id} style={styles.fieldErrorGap} />
                    </>
                )}

                <AppButton
                    title={editUser ? "Update User Account" : "Create User Account"}
                    onPress={handleSubmit}
                    loading={loading}
                    style={styles.submitBtn}
                />

                {editUser && (
                    <View style={styles.auditContainer}>
                        <Text style={styles.auditText}>
                            Created: {editUser.createdAt ? new Date(editUser.createdAt).toLocaleString() : 'N/A'} {editUser.Creator ? `by ${editUser.Creator.name}` : ''}
                        </Text>
                        {(editUser.updatedAt && String(editUser.updatedAt) !== String(editUser.createdAt)) && (
                            <Text style={styles.auditText}>
                                Last Updated: {new Date(editUser.updatedAt).toLocaleString()} {editUser.Updater ? `by ${editUser.Updater.name}` : ''}
                            </Text>
                        )}
                    </View>
                )}
            </ScrollView>

            <Modal visible={!!reassign} transparent animationType="fade" onRequestClose={() => setReassign(null)}>
                <View style={styles.reassignBackdrop}>
                    <View style={styles.reassignCard}>
                        <Text style={styles.reassignTitle}>Who will they report to?</Text>
                        <Text style={styles.reassignMessage}>{reassign?.message}</Text>
                        {!!reassign?.reports?.length && (
                            <Text style={styles.reassignNames} numberOfLines={3}>
                                {reassign.reports.map(r => r.name).join(', ')}
                            </Text>
                        )}
                        <ScrollView style={{ maxHeight: 260 }}>
                            {reassign?.candidates?.length ? reassign.candidates.map(u => (
                                <TouchableOpacity
                                    key={u.id}
                                    style={styles.adminItem}
                                    onPress={() => {
                                        setReassign(null);
                                        save({ reassign_reports_to: u.id });
                                    }}
                                >
                                    <View style={styles.adminItemInfo}>
                                        <Text style={styles.adminName}>{u.name}</Text>
                                        <Text style={styles.adminEmail}>{u.email}</Text>
                                    </View>
                                    <Icon name="chevron-right" size={16} color={Colors.textLight} />
                                </TouchableOpacity>
                            )) : (
                                <Text style={styles.emptyMsg}>
                                    {reassign?.parent_role === 'L1'
                                        ? 'There is no other L1 Manager to take them. Add an L1 Manager first, then change this role.'
                                        : 'There is no other Admin to take them. Add another Admin first, then change this role.'}
                                </Text>
                            )}
                        </ScrollView>
                        <TouchableOpacity style={styles.reassignCancel} onPress={() => setReassign(null)}>
                            <Text style={styles.reassignCancelText}>Cancel</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>

            <AppConfirmModal
                visible={modalConfig.visible}
                title={modalConfig.title}
                message={modalConfig.message}
                confirmText={modalConfig.confirmText}
                type={modalConfig.type}
                onConfirm={modalConfig.onConfirm}
                onCancel={modalConfig.onCancel}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    reassignBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 },
    reassignCard: { backgroundColor: Colors.white, borderRadius: 20, padding: 20 },
    reassignTitle: { fontSize: 18, fontWeight: '700', color: Colors.text, marginBottom: 8 },
    reassignMessage: { fontSize: 14, color: Colors.textLight, lineHeight: 20 },
    reassignNames: { fontSize: 13, color: Colors.text, fontWeight: '600', marginTop: 6, marginBottom: 10 },
    reassignCancel: { marginTop: 12, paddingVertical: 12, alignItems: 'center' },
    reassignCancelText: { fontSize: 15, fontWeight: '700', color: Colors.primary },
    container: { flex: 1, backgroundColor: Colors.background },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: 10,
        paddingHorizontal: 20,
        paddingBottom: 10,
        backgroundColor: Colors.white,
    },
    backBtn: { padding: 4 },
    title: { fontSize: normalize(18), fontWeight: '700', color: Colors.text },
    content: { padding: 20 },
    label: {
        fontSize: normalize(14),
        fontWeight: '700',
        color: Colors.textLight,
        marginBottom: 8,
        marginTop: 16,
    },
    roleGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 8,
    },
    roleOption: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 20,
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    roleOptionSelected: {
        backgroundColor: Colors.primary,
        borderColor: Colors.primary,
    },
    roleOptionText: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.text,
    },
    roleOptionTextSelected: {
        color: Colors.white,
    },
    dropdownHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 16,
        backgroundColor: Colors.white,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        marginBottom: 8,
    },
    selectedAdminText: {
        fontSize: 14,
        color: Colors.text,
        fontWeight: '600',
    },
    dropdownContent: {
        backgroundColor: Colors.white,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        overflow: 'hidden',
        marginBottom: 16,
    },
    adminItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 12,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    adminItemSelected: {
        backgroundColor: Colors.primary + '05',
    },
    adminItemInfo: {
        flex: 1,
    },
    adminName: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.text,
    },
    adminNameSelected: {
        color: Colors.primary,
    },
    adminEmail: {
        fontSize: 11,
        color: Colors.textLight,
        marginTop: 2,
    },
    emptyDropdown: {
        padding: 20,
        alignItems: 'center',
    },
    companyGrid: {
        gap: 8,
        marginBottom: 16,
    },
    companyOption: {
        padding: 12,
        borderRadius: 12,
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    companyOptionSelected: {
        borderColor: Colors.primary,
        backgroundColor: Colors.primary + '05',
    },
    companyText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.text,
    },
    companyTextSelected: {
        color: Colors.primary,
    },
    companyCode: {
        fontSize: 10,
        color: Colors.textLight,
    },
    submitBtn: { marginTop: 32, marginBottom: 20 },
    errorBorder: { borderColor: Colors.danger, borderWidth: 1.5 },
    passwordNote: { fontSize: 13, color: Colors.textLight, marginLeft: 4, marginVertical: 8 },
    fieldErrorGap: { marginTop: -4, marginBottom: 8 },
    auditContainer: {
        marginTop: 10,
        padding: 15,
        backgroundColor: Colors.white,
        borderRadius: 12,
        marginBottom: 40,
        borderWidth: 1,
        borderColor: Colors.border,
        borderStyle: 'dashed',
    },
    auditText: {
        fontSize: 10,
        color: Colors.textLight,
        textAlign: 'center',
        lineHeight: 16,
    },
    emptyMsg: { color: Colors.danger, fontSize: 11, fontStyle: 'italic', textAlign: 'center' },
    roleBadge: {
        fontSize: 10,
        fontWeight: '700',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        overflow: 'hidden'
    }
});

export default AddUserScreen;
