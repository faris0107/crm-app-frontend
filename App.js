import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import LoginScreen from './src/screens/LoginScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import PeopleListScreen from './src/screens/PeopleListScreen';
import PersonDetailScreen from './src/screens/PersonDetailScreen';
import AddUpdatePersonScreen from './src/screens/AddUpdatePersonScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import OfflineBanner from './src/components/OfflineBanner';
import SyncManager from './src/components/SyncManager';
import SyncQueueScreen from './src/screens/SyncQueueScreen';
import CallResultPrompt from './src/components/CallResultPrompt';
import ReminderManager from './src/components/ReminderManager';
import WhatsAppTemplateHost from './src/components/WhatsAppTemplateHost';
import ActivityScreen from './src/screens/ActivityScreen';
import ManageTemplatesScreen from './src/screens/ManageTemplatesScreen';
import ManageCustomFieldsScreen from './src/screens/ManageCustomFieldsScreen';
import { consumeOpeningNotification } from './src/utils/reminders';
import PhoneContactsScreen from './src/screens/PhoneContactsScreen';
import ManageLeadSourcesScreen from './src/screens/ManageLeadSourcesScreen';
import ReportsScreen from './src/screens/ReportsScreen';
import ErrorScreen from './src/screens/ErrorScreen';
import CompanyListScreen from './src/screens/CompanyListScreen';
import AddCompanyScreen from './src/screens/AddCompanyScreen';
import EditCompanyScreen from './src/screens/EditCompanyScreen';
import ForgotPasswordScreen from './src/screens/ForgotPasswordScreen';
import ResetPasswordScreen from './src/screens/ResetPasswordScreen';
import ChangePasswordScreen from './src/screens/ChangePasswordScreen';
import ManageStatusScreen from './src/screens/ManageStatusScreen';
import AddEditStatusScreen from './src/screens/AddEditStatusScreen';
import UserListScreen from './src/screens/UserListScreen';
import AddUserScreen from './src/screens/AddUserScreen';
import UserDetailScreen from './src/screens/UserDetailScreen';

import RestoreUserScreen from './src/screens/RestoreUserScreen';
import TeamPerformanceScreen from './src/screens/TeamPerformanceScreen';
import { AppAlertHost } from './src/components/AppAlert';

const Stack = createStackNavigator();

import { navigationRef } from './src/navigation/RootNavigation';

import BootSplash from "react-native-bootsplash";
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Colors } from './src/theme/Colors';

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { installTranslations, loadLanguage, useLanguage } from './src/i18n';

// Tamil / English: translate texts as they are shown (see src/i18n)
installTranslations();

const App = () => {
    const [initialRoute, setInitialRoute] = React.useState(null);
    // Re-render app-wide parts (banner, messages) when the language changes
    useLanguage();

    React.useEffect(() => {
        const checkAuth = async () => {
            try {
                await loadLanguage();
                // Check Secure Storage for token
                const credentials = await Keychain.getGenericPassword({ service: 'accessToken' });
                const token = credentials ? credentials.password : null;
                const user = await AsyncStorage.getItem('user');

                if (token && user) {
                    setInitialRoute('Dashboard');
                } else {
                    setInitialRoute('Login');
                }
            } catch (error) {
                setInitialRoute('Login');
            }
        };
        checkAuth();
    }, []);

    if (!initialRoute) return null; // Wait for auth check
    return (
        <SafeAreaProvider>
        {/* Keeps every screen clear of notches, curved edges and system bars */}
        <SafeAreaView style={{ flex: 1, backgroundColor: Colors.white }} edges={['top', 'left', 'right', 'bottom']}>
        <NavigationContainer
            ref={navigationRef}
            onReady={() => {
                BootSplash.hide({ fade: true });
                // Opened by pressing a follow-up reminder: go to it
                consumeOpeningNotification();
            }}
        >
            <OfflineBanner />
            <AppAlertHost />
            <SyncManager />
            <CallResultPrompt />
            <ReminderManager />
            <WhatsAppTemplateHost />
            <Stack.Navigator initialRouteName={initialRoute} screenOptions={{ headerShown: false }}>
                <Stack.Screen name="Login" component={LoginScreen} />
                <Stack.Screen name="Dashboard" component={DashboardScreen} />
                <Stack.Screen name="PeopleList" component={PeopleListScreen} />
                <Stack.Screen name="PersonDetail" component={PersonDetailScreen} />
                <Stack.Screen name="AddUpdatePerson" component={AddUpdatePersonScreen} />
                <Stack.Screen name="Profile" component={ProfileScreen} />
                <Stack.Screen name="Error" component={ErrorScreen} />
                <Stack.Screen name="CompanyList" component={CompanyListScreen} />
                <Stack.Screen name="AddCompany" component={AddCompanyScreen} />
                <Stack.Screen name="EditCompany" component={EditCompanyScreen} />
                <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
                <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
                <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} />
                <Stack.Screen name="ManageStatus" component={ManageStatusScreen} />
                <Stack.Screen name="AddEditStatus" component={AddEditStatusScreen} />
                <Stack.Screen name="UserList" component={UserListScreen} />
                <Stack.Screen name="AddUser" component={AddUserScreen} />
                <Stack.Screen name="UserDetail" component={UserDetailScreen} />
                <Stack.Screen name="RestoreUser" component={RestoreUserScreen} />
                <Stack.Screen name="TeamPerformance" component={TeamPerformanceScreen} />
                <Stack.Screen name="SyncQueue" component={SyncQueueScreen} />
                <Stack.Screen name="PhoneContacts" component={PhoneContactsScreen} />
                <Stack.Screen name="ManageLeadSources" component={ManageLeadSourcesScreen} />
                <Stack.Screen name="Reports" component={ReportsScreen} />
                <Stack.Screen name="Activity" component={ActivityScreen} />
                <Stack.Screen name="ManageTemplates" component={ManageTemplatesScreen} />
                <Stack.Screen name="ManageCustomFields" component={ManageCustomFieldsScreen} />
            </Stack.Navigator>
        </NavigationContainer>
        </SafeAreaView>
        </SafeAreaProvider>
    );
};

export default App;
