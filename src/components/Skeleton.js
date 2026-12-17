import React, { createContext, useContext, useEffect, useRef } from 'react';
import { Animated, View, StyleSheet, ScrollView } from 'react-native';
import { Colors } from '../theme/Colors';

/**
 * Skeleton placeholders shown while a screen loads. A group shares one pulse animation,
 * so every bone fades in and out together. No extra library needed.
 */
const PulseContext = createContext(null);

const SkeletonGroup = ({ children, style }) => {
    const pulse = useRef(new Animated.Value(0.45)).current;
    useEffect(() => {
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
                Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: true }),
            ])
        );
        loop.start();
        return () => loop.stop();
    }, [pulse]);
    return (
        <PulseContext.Provider value={pulse}>
            <View style={style} accessibilityLabel="Loading" accessible>
                {children}
            </View>
        </PulseContext.Provider>
    );
};

// One grey block. Use inside a SkeletonGroup (it also works alone, without the pulse).
export const Bone = ({ width = '100%', height = 14, radius = 8, style }) => {
    const pulse = useContext(PulseContext);
    return (
        <Animated.View
            style={[
                { width, height, borderRadius: radius, backgroundColor: BONE, opacity: pulse || 0.6 },
                style,
            ]}
        />
    );
};

const BONE = '#E2E8F0';

const Card = ({ children, style }) => <View style={[styles.card, style]}>{children}</View>;
const Row = ({ children, style }) => <View style={[styles.row, style]}>{children}</View>;

// --- Ready-made layouts ---

// Contact card: name, ID, assignee, status badge, buttons
const ContactItem = () => (
    <Card>
        <Row>
            <View style={{ flex: 1 }}>
                <Bone width="60%" height={16} />
                <Bone width="30%" height={11} style={styles.gap6} />
                <Bone width="40%" height={11} style={styles.gap6} />
            </View>
            <View style={{ alignItems: 'flex-end' }}>
                <Bone width={78} height={24} radius={8} />
                <Row style={styles.gap10}>
                    <Bone width={34} height={34} radius={17} />
                    <Bone width={34} height={34} radius={17} style={{ marginLeft: 8 }} />
                </Row>
            </View>
        </Row>
    </Card>
);

// User / company / team row: avatar, two lines, badge
const PersonItem = ({ avatar = true, badge = true }) => (
    <Card>
        <Row>
            {avatar && <Bone width={48} height={48} radius={24} style={{ marginRight: 14 }} />}
            <View style={{ flex: 1 }}>
                <Bone width="55%" height={15} />
                <Bone width="75%" height={11} style={styles.gap6} />
            </View>
            {badge && <Bone width={60} height={22} radius={8} />}
        </Row>
    </Card>
);

// Status row: colour dot, name, switch
const StatusItem = () => (
    <Card>
        <Row>
            <Bone width={14} height={14} radius={7} style={{ marginRight: 12 }} />
            <Bone width="45%" height={15} style={{ flex: 1 }} />
            <Bone width={44} height={24} radius={12} />
        </Row>
    </Card>
);

// Team performance card: name, stacked bar, counts
const TeamItem = () => (
    <Card>
        <Row>
            <Bone width={44} height={44} radius={22} style={{ marginRight: 12 }} />
            <View style={{ flex: 1 }}>
                <Bone width="50%" height={15} />
                <Bone width="30%" height={11} style={styles.gap6} />
            </View>
            <Bone width={40} height={22} radius={8} />
        </Row>
        <Bone height={10} radius={5} style={styles.gap14} />
        <Row style={styles.gap10}>
            <Bone width="28%" height={11} />
            <Bone width="28%" height={11} style={{ marginLeft: 12 }} />
            <Bone width="28%" height={11} style={{ marginLeft: 12 }} />
        </Row>
    </Card>
);

const ITEMS = { contact: ContactItem, person: PersonItem, status: StatusItem, team: TeamItem };

export const SkeletonList = ({ variant = 'person', count = 7, style, header }) => {
    const Item = ITEMS[variant] || PersonItem;
    return (
        <SkeletonGroup style={[styles.list, style]}>
            {header}
            {Array.from({ length: count }).map((_, i) => <Item key={i} />)}
        </SkeletonGroup>
    );
};

// Contact / user detail: avatar + name header, action buttons, info cards
export const SkeletonDetail = ({ actions = true, sections = 3 }) => (
    <SkeletonGroup style={styles.flex}>
        <ScrollView contentContainerStyle={styles.list} scrollEnabled={false}>
            <View style={styles.center}>
                <Bone width={84} height={84} radius={42} />
                <Bone width="50%" height={20} style={styles.gap14} />
                <Bone width="30%" height={12} style={styles.gap10} />
            </View>
            {actions && (
                <Row style={[styles.gap14, { justifyContent: 'space-between' }]}>
                    <Bone width="30%" height={48} radius={14} />
                    <Bone width="30%" height={48} radius={14} />
                    <Bone width="30%" height={48} radius={14} />
                </Row>
            )}
            {Array.from({ length: sections }).map((_, i) => (
                <View key={i} style={styles.gap14}>
                    <Bone width="35%" height={14} style={{ marginBottom: 10 }} />
                    <Card style={{ marginBottom: 0 }}>
                        <Bone width="90%" height={12} />
                        <Bone width="70%" height={12} style={styles.gap10} />
                        <Bone width="80%" height={12} style={styles.gap10} />
                    </Card>
                </View>
            ))}
        </ScrollView>
    </SkeletonGroup>
);

// Dashboard: stat cards, quick actions, recent list
export const SkeletonDashboard = () => (
    <SkeletonGroup style={styles.list}>
        <Row style={{ justifyContent: 'space-between' }}>
            <Card style={styles.stat}><Bone width="60%" height={11} /><Bone width="35%" height={28} style={styles.gap14} /></Card>
            <Card style={styles.stat}><Bone width="60%" height={11} /><Bone width="35%" height={28} style={styles.gap14} /></Card>
        </Row>
        <Card><Bone width="50%" height={11} /><Bone width="20%" height={28} style={styles.gap14} /></Card>
        <Bone width="35%" height={18} style={{ marginTop: 16, marginBottom: 14 }} />
        <Row style={{ justifyContent: 'space-between' }}>
            {[0, 1, 2].map(i => (
                <Card key={i} style={styles.action}>
                    <Bone width={48} height={48} radius={14} />
                    <Bone width="70%" height={11} style={styles.gap10} />
                </Card>
            ))}
        </Row>
        <Bone width="40%" height={18} style={{ marginTop: 16, marginBottom: 14 }} />
        <PersonItem />
        <PersonItem />
    </SkeletonGroup>
);

// Form: label + field pairs
export const SkeletonForm = ({ fields = 5 }) => (
    <SkeletonGroup style={styles.list}>
        {Array.from({ length: fields }).map((_, i) => (
            <View key={i} style={{ marginBottom: 18 }}>
                <Bone width="30%" height={12} style={{ marginBottom: 8 }} />
                <Bone height={52} radius={12} />
            </View>
        ))}
    </SkeletonGroup>
);

const styles = StyleSheet.create({
    flex: { flex: 1 },
    list: { padding: 16 },
    card: {
        backgroundColor: Colors.white,
        borderRadius: 16,
        padding: 16,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: '#F1F5F9',
    },
    row: { flexDirection: 'row', alignItems: 'center' },
    center: { alignItems: 'center', paddingVertical: 12 },
    stat: { width: '48%' },
    action: { width: '31%', alignItems: 'center' },
    gap6: { marginTop: 6 },
    gap10: { marginTop: 10 },
    gap14: { marginTop: 14 },
});

export default SkeletonList;
