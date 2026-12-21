import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors, Radius, TouchTarget } from '../theme/designSystem';
import {
  CameraReadinessState,
  ReadinessGatePhase,
  type CameraReadinessSnapshot,
} from '../types/readiness';
import { getCameraSetupProfile } from '../camera/cameraProfiles';
import { ExerciseDemonstrationView } from './ExerciseDemonstrationView';

interface ExerciseReadinessOverlayProps {
  visible: boolean;
  snapshot: CameraReadinessSnapshot;
  phase: ReadinessGatePhase;
  countdownRemainingSec: number | null;
  onStartNow: () => void;
  onStartCountdown: () => void;
  onRetry: () => void;
  onCancel: () => void;
}

const STATE_ACCENT: Record<CameraReadinessState, string> = {
  NO_PERSON_DETECTED: Colors.statusWarning,
  REQUIRED_LANDMARKS_MISSING: Colors.statusWarning,
  BODY_FRAMING_INSUFFICIENT: Colors.statusWarning,
  CAMERA_VIEW_UNSUITABLE: Colors.statusError,
  TRACKING_UNSTABLE: Colors.statusWarning,
  STABILIZING: Colors.statusInfo,
  READY: Colors.accentLime,
};

/**
 * Reusable pre-exercise Camera Setup & Readiness overlay (STEP 6.3.4, Section 4).
 * Displays selected exercise, preferred camera view, live framing instructions,
 * landmark visibility indicators, optional countdown, and start/retry/cancel controls.
 */
export const ExerciseReadinessOverlay: React.FC<ExerciseReadinessOverlayProps> = ({
  visible,
  snapshot,
  phase,
  countdownRemainingSec,
  onStartNow,
  onStartCountdown,
  onRetry,
  onCancel,
}) => {
  if (!visible) return null;

  const profile = getCameraSetupProfile(snapshot.exerciseId);
  const accent = STATE_ACCENT[snapshot.state] ?? '#00E5FF';
  const isCountdown = phase === ReadinessGatePhase.COUNTDOWN;

  return (
    <View style={styles.backdrop} pointerEvents="box-none">
      {/* Subtle framing guide border */}
      <View
        style={[styles.framingGuideBox, { borderColor: accent }]}
        pointerEvents="none"
      />

      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>
              {profile?.displayName ?? snapshot.exerciseId} · Camera Setup
            </Text>
            <Text style={styles.subtitle}>
              Preferred View: {snapshot.preferredCameraViews.join(' / ')} · Region:{' '}
              {profile?.requiredBodyRegionLabel ?? 'Required landmarks'}
            </Text>
          </View>
          <View style={[styles.statusBadge, { borderColor: accent }]}>
            <Text style={[styles.statusBadgeText, { color: accent }]}>
              {snapshot.state.replace(/_/g, ' ')}
            </Text>
          </View>
        </View>

        {isCountdown && countdownRemainingSec !== null ? (
          <View style={styles.countdownBox}>
            <Text style={styles.countdownLabel}>STARTING IN</Text>
            <Text style={styles.countdownNumber}>{countdownRemainingSec}</Text>
            <Text style={styles.countdownSub}>
              Hold your starting position · Reps paused during countdown
            </Text>
          </View>
        ) : (
          <>
            <ExerciseDemonstrationView
              exerciseId={snapshot.exerciseId}
              compact
            />
            <Text style={[styles.instructionPrimary, { color: accent }]}>
              {snapshot.instruction}
            </Text>
            {snapshot.secondaryInstruction ? (
              <Text style={styles.instructionSecondary}>
                {snapshot.secondaryInstruction}
              </Text>
            ) : null}

            {/* Stabilization progress bar */}
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.round(snapshot.stabilizationProgress * 100)}%`,
                    backgroundColor: accent,
                  },
                ]}
              />
            </View>

            {/* Landmark visibility pills */}
            <View style={styles.landmarkRow}>
              {snapshot.landmarkIndicators.map((ind) => (
                <View
                  key={ind.landmarkIndex}
                  style={[
                    styles.landmarkPill,
                    ind.isVisible ? styles.landmarkVisible : styles.landmarkMissing,
                  ]}
                >
                  <Text
                    style={[
                      styles.landmarkText,
                      ind.isVisible
                        ? styles.landmarkTextVisible
                        : styles.landmarkTextMissing,
                    ]}
                  >
                    {ind.isVisible ? '✓' : '○'} {ind.label}
                  </Text>
                </View>
              ))}
            </View>
          </>
        )}

        {/* Controls */}
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={[
              styles.primaryBtn,
              !snapshot.isReady && styles.primaryBtnDisabled,
            ]}
            disabled={!snapshot.isReady || isCountdown}
            onPress={onStartCountdown}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Start exercise with 3 second countdown"
          >
            <Text style={styles.primaryBtnText}>Start (3s)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={onStartNow}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Start exercise immediately"
          >
            <Text style={styles.secondaryBtnText}>Start Now</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={onRetry}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Retry camera readiness check"
          >
            <Text style={styles.secondaryBtnText}>Retry</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={onCancel}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Cancel camera setup"
          >
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    padding: 14,
    zIndex: 25,
  },
  framingGuideBox: {
    position: 'absolute',
    top: 80,
    left: 22,
    right: 22,
    bottom: 240,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 18,
    opacity: 0.45,
  },
  card: {
    backgroundColor: Colors.bgOverlayStrong,
    borderRadius: Radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 8,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    color: '#B0BEC5',
    fontSize: 11,
    marginTop: 2,
  },
  statusBadge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  instructionPrimary: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  instructionSecondary: {
    color: '#CFD8DC',
    fontSize: 12,
    marginTop: 3,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
    marginTop: 10,
    marginBottom: 10,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  landmarkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  landmarkPill: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: 1,
  },
  landmarkVisible: {
    backgroundColor: 'rgba(0, 230, 118, 0.14)',
    borderColor: '#00E676',
  },
  landmarkMissing: {
    backgroundColor: 'rgba(255, 167, 38, 0.14)',
    borderColor: '#FFA726',
  },
  landmarkText: {
    fontSize: 10,
    fontWeight: '600',
  },
  landmarkTextVisible: {
    color: '#00E676',
  },
  landmarkTextMissing: {
    color: '#FFA726',
  },
  countdownBox: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  countdownLabel: {
    color: Colors.accentLime,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  countdownNumber: {
    color: Colors.accentLime,
    fontSize: 44,
    fontWeight: '800',
    marginVertical: 2,
  },
  countdownSub: {
    color: Colors.textSecondary,
    fontSize: 11,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    flex: 1.2,
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryBtnDisabled: {
    opacity: 0.45,
  },
  primaryBtnText: {
    color: Colors.textOnLime,
    fontWeight: '800',
    fontSize: 12,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: Colors.textPrimary,
    fontWeight: '600',
    fontSize: 12,
  },
  cancelBtn: {
    minHeight: TouchTarget.minHeight,
    paddingHorizontal: 12,
    backgroundColor: Colors.statusErrorBg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.statusError,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelBtnText: {
    color: Colors.statusError,
    fontWeight: '700',
    fontSize: 12,
  },
});
