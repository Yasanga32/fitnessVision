import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  AppState,
  AppStateStatus,
} from 'react-native';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  CameraPosition,
} from 'react-native-vision-camera';

export default function App() {
  const { hasPermission, requestPermission } = useCameraPermission();
  const [cameraPosition, setCameraPosition] = useState<CameraPosition>('front');
  const [isActive, setIsActive] = useState<boolean>(true);

  // Select camera device based on selected position ('front' | 'back')
  const device = useCameraDevice(cameraPosition);

  // Pause camera preview when app moves to background
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
      setIsActive(status === 'active');
    });
    return () => subscription.remove();
  }, []);

  // Request camera permission on mount if not granted yet
  useEffect(() => {
    if (!hasPermission) {
      requestPermission();
    }
  }, [hasPermission, requestPermission]);

  // Switch between front and back camera
  const toggleCameraPosition = useCallback(() => {
    setCameraPosition((prev) => (prev === 'front' ? 'back' : 'front'));
  }, []);

  // 1. Permission Denied / Not Granted State
  if (!hasPermission) {
    return (
      <SafeAreaView style={styles.fallbackContainer}>
        <StatusBar barStyle="light-content" backgroundColor="#121212" />
        <View style={styles.fallbackCard}>
          <Text style={styles.fallbackIcon}>📷</Text>
          <Text style={styles.fallbackTitle}>Camera Permission Required</Text>
          <Text style={styles.fallbackDescription}>
            fitnessVision requires camera access to preview your video and track workout movements in real time.
          </Text>

          <TouchableOpacity
            style={styles.actionButton}
            onPress={requestPermission}
            activeOpacity={0.8}
          >
            <Text style={styles.actionButtonText}>Grant Camera Permission</Text>
          </TouchableOpacity>

          <Text style={styles.hintText}>
            If previously denied with "Don't ask again", please enable camera access in:
            {'\n'}Settings &gt; Apps &gt; fitnessVision &gt; Permissions
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // 2. Camera Device Unavailable State (e.g. emulator without camera or hardware error)
  if (device == null) {
    return (
      <SafeAreaView style={styles.fallbackContainer}>
        <StatusBar barStyle="light-content" backgroundColor="#121212" />
        <View style={styles.fallbackCard}>
          <Text style={styles.fallbackIcon}>⚠️</Text>
          <Text style={styles.fallbackTitle}>Camera Unavailable</Text>
          <Text style={styles.fallbackDescription}>
            No {cameraPosition} camera was detected on this device.
            {'\n\n'}
            If running on an Android Emulator, make sure a Virtual Camera or WebCam is configured in the AVD settings.
          </Text>

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={toggleCameraPosition}
            activeOpacity={0.8}
          >
            <Text style={styles.secondaryButtonText}>
              Try {cameraPosition === 'front' ? 'Back' : 'Front'} Camera
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // 3. Active Camera Preview State
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* Fullscreen Camera Preview */}
      <Camera
        style={StyleSheet.absoluteFill}
        device={device}
        isActive={isActive}
      />

      {/* Floating HUD & Controls Overlay */}
      <SafeAreaView style={styles.overlayContainer} pointerEvents="box-none">
        {/* Top Header */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>fitnessVision</Text>
          <View style={styles.badge}>
            <View style={styles.activeDot} />
            <Text style={styles.badgeText}>
              {cameraPosition.toUpperCase()} CAMERA
            </Text>
          </View>
        </View>

        {/* Bottom Switch Button */}
        <View style={styles.bottomControls} pointerEvents="box-none">
          <TouchableOpacity
            style={styles.switchButton}
            onPress={toggleCameraPosition}
            activeOpacity={0.8}
          >
            <Text style={styles.switchButtonText}>
              🔄 Switch to {cameraPosition === 'front' ? 'Back' : 'Front'} Camera
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  overlayContainer: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: StatusBar.currentHeight ? StatusBar.currentHeight + 8 : 16,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(18, 18, 18, 0.75)',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  activeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#00E676',
    marginRight: 6,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#00E676',
    letterSpacing: 0.5,
  },
  bottomControls: {
    alignItems: 'center',
    marginBottom: 12,
  },
  switchButton: {
    backgroundColor: 'rgba(18, 18, 18, 0.85)',
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 30,
    borderWidth: 1.5,
    borderColor: '#00E676',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 6,
  },
  switchButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  fallbackContainer: {
    flex: 1,
    backgroundColor: '#121212',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  fallbackCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#1E1E1E',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  fallbackIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  fallbackTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 12,
    textAlign: 'center',
  },
  fallbackDescription: {
    fontSize: 14,
    color: '#B0B0B0',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  actionButton: {
    backgroundColor: '#00E676',
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 10,
    width: '100%',
    alignItems: 'center',
    marginBottom: 16,
  },
  actionButtonText: {
    color: '#121212',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    backgroundColor: 'transparent',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#00E676',
    width: '100%',
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#00E676',
    fontSize: 14,
    fontWeight: '600',
  },
  hintText: {
    fontSize: 12,
    color: '#757575',
    textAlign: 'center',
    lineHeight: 18,
  },
});
