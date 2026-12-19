import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Colors } from '../theme/Colors';
import { moderateScale, normalize } from '../theme/Scaling';

// The banner scales with screen width (~105 on wide phones), so hide it by its
// real height; a fixed -100 left a red strip visible at the top of every screen
const BANNER_HEIGHT = moderateScale(100);
const HIDDEN_OFFSET = -(BANNER_HEIGHT + 20);

const OfflineBanner = () => {
    const [isConnected, setIsConnected] = useState(true);
    const animation = useState(new Animated.Value(HIDDEN_OFFSET))[0];

    useEffect(() => {
        const unsubscribe = NetInfo.addEventListener(state => {
            setIsConnected(state.isConnected);

            Animated.timing(animation, {
                toValue: state.isConnected ? HIDDEN_OFFSET : 0,
                duration: 300,
                useNativeDriver: true,
            }).start();
        });

        return () => unsubscribe();
    }, []);

    return (
        <Animated.View style={[styles.container, { transform: [{ translateY: animation }] }]}>
            <View style={styles.banner}>
                <Text style={styles.text}>No internet · changes are saved on this phone</Text>
            </View>
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    container: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 9999,
    },
    banner: {
        backgroundColor: Colors.danger,
        height: BANNER_HEIGHT,
        justifyContent: 'flex-end',
        paddingBottom: moderateScale(10),
        alignItems: 'center',
    },
    text: {
        color: Colors.white,
        fontSize: normalize(14),
        fontWeight: 'bold',
    },
});

export default OfflineBanner;
