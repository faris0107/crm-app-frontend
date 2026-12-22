import React, { createContext, useContext, useEffect, useRef } from 'react';
import { Animated, View, StyleSheet, ScrollView } from 'react-native';
import { Colors } from '../theme/Colors';

/**
 * Skeleton placeholders shown while a screen loads. A group shares one pulse animation,
 * so every bone fades in and out together. No extra library needed.
 */
const PulseContext = createContext(null);

export const SkeletonGroup = ({ children, style }) => {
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

// Contact card: name + status; ID + assignee and small tags, with the round Call button on the right
const ContactItem = () => (
    <Card style={{ paddingVertical: 12, marginBottom: 10 }}>
        <Row style={{ justifyContent: 'space-between' }}>
            <Bone width="45%" height={17} />
            <Bone width={90} height={26} radius={8} />
        </Row>
        <Row style={styles.gap6}>
            <View style={{ flex: 1 }}>
                <Bone width="55%" height={12} />
                <Bone width="35%" height={18} radius={6} style={styles.gap6} />
            </View>
            <Bone width={40} height={40} radius={20} style={{ marginLeft: 10 }} />
        </Row>
    </Card>
);

// Offline change: name and time, changed fields, action chips
const SyncItem = () => (
    <Card>
        <Row style={{ justifyContent: 'space-between' }}>
            <Bone width="50%" height={15} />
            <Bone width={60} height={11} />
        </Row>
        <Bone width="70%" height={12} style={styles.gap10} />
        <Row style={styles.gap10}>
            <Bone width={70} height={28} radius={16} />
            <Bone width={70} height={28} radius={16} style={{ marginLeft: 8 }} />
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

const ITEMS = { contact: ContactItem, person: PersonItem, status: StatusItem, team: TeamItem, sync: SyncItem };

export const SkeletonList = ({ variant = 'person', count = 7, style, header }) => {
    const Item = ITEMS[variant] || PersonItem;
    return (
        <SkeletonGroup style={[styles.list, style]}>
            {header}
            {Array.from({ length: count }).map((_, i) => <Item key={i} />)}
        </SkeletonGroup>
    );
};

// Timeline: title and count, then dots joined by a line
const TimelineBlock = () => (
    <View style={styles.gap24}>
        <Row style={{ justifyContent: 'space-between' }}>
            <Bone width="30%" height={16} />
            <Bone width={60} height={12} />
        </Row>
        {[0, 1, 2].map(i => (
            <Row key={i} style={[styles.gap14, { alignItems: 'flex-start' }]}>
                <View style={{ width: 30, alignItems: 'center' }}>
                    <Bone width={12} height={12} radius={6} />
                    {i < 2 && <Bone width={2} height={34} radius={1} style={{ marginTop: 4 }} />}
                </View>
                <View style={{ flex: 1 }}>
                    <Bone width="75%" height={13} />
                    <Bone width="50%" height={11} style={styles.gap6} />
                </View>
            </Row>
        ))}
    </View>
);

// Contact / user detail: avatar + name header, status, action buttons, optional timeline, info cards
export const SkeletonDetail = ({ actions = true, timeline = false, sections = 3, header }) => (
    <SkeletonGroup style={styles.flex}>
        {header}
        <ScrollView contentContainerStyle={styles.list} scrollEnabled={false}>
            <View style={styles.center}>
                <Bone width={100} height={100} radius={50} />
                <Bone width="50%" height={22} style={styles.gap14} />
                <Bone width={90} height={26} radius={8} style={styles.gap10} />
            </View>
            {actions && (
                <Row style={[styles.gap14, { justifyContent: 'space-around' }]}>
                    <Bone width="30%" height={62} radius={12} />
                    <Bone width="30%" height={62} radius={12} />
                    <Bone width="30%" height={62} radius={12} />
                </Row>
            )}
            {timeline && <TimelineBlock />}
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

// Contact detail: name / ID / mobile card with Call and WhatsApp, timeline, the 3 update tabs, sections
export const SkeletonContactDetail = ({ header }) => (
    <SkeletonGroup style={styles.flex}>
        {header}
        <ScrollView contentContainerStyle={styles.detailList} scrollEnabled={false}>
            <Card>
                <Bone width="55%" height={22} />
                <Row style={styles.gap10}>
                    <Bone width={70} height={13} />
                    <Bone width={130} height={13} style={{ marginLeft: 16 }} />
                </Row>
                <Row style={styles.gap14}>
                    <Bone height={44} radius={12} style={{ flex: 1, marginRight: 10 }} />
                    <Bone height={44} radius={12} style={{ flex: 1, marginRight: 10 }} />
                </Row>
            </Card>
            <TimelineBlock />
            <Card style={[styles.gap24, { padding: 4, flexDirection: 'row' }]}>
                {[0, 1, 2].map(i => (
                    <View key={i} style={{ flex: 1, alignItems: 'center', paddingVertical: 8 }}>
                        <Bone width="60%" height={12} />
                        <Bone width="45%" height={10} style={styles.gap6} />
                    </View>
                ))}
            </Card>
            <Card>
                <Bone width="30%" height={13} />
                <Row style={[styles.gap14, { flexWrap: 'wrap' }]}>
                    {[80, 96, 104, 60].map((w, i) => (
                        <Bone key={i} width={w} height={32} radius={16} style={{ marginRight: 8, marginBottom: 8 }} />
                    ))}
                </Row>
            </Card>
            {[0, 1].map(i => (
                <View key={i} style={styles.gap10}>
                    <Bone width="30%" height={15} style={{ marginBottom: 10 }} />
                    <Card>
                        <Bone width="90%" height={12} />
                        <Bone width="70%" height={12} style={styles.gap10} />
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
    detailList: { paddingHorizontal: 16, paddingTop: 12 },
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
    gap24: { marginTop: 24 },
});

export default SkeletonList;
