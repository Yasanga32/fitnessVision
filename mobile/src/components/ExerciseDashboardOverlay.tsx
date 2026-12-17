import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type {
  AnatomicalSide,
  ExerciseDefinition,
  ExerciseFrameOutput,
} from '../types/exercise';
import {
  buildDashboardMeasurementVisibility,
  buildExerciseDashboardViewModel,
  type StatusTone,
} from '../utils/exerciseDashboardPresentation';
import { SquatDashboardOverlay } from './SquatDashboardOverlay';
import { SideSelectorControl } from './SideSelectorControl';

interface ExerciseDashboardOverlayProps {
  output: ExerciseFrameOutput<any, any>;
  activeDefinition: ExerciseDefinition<any, any, any> | null;
  isPersonDetected: boolean;
  isStale: boolean;
  cameraPosition: 'front' | 'back';
  disableSideSelection?: boolean;
  onSelectSide: (side: AnatomicalSide) => void;
  onResetReps: () => void;
  // Squat-specific opt-in telemetry props (STEP 5.3 preserved verbatim)
  isRecording: boolean;
  recordedFrameCount: number;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onExportCSV: () => void;
  onExportJSON: () => void;
}

const STAGE_COLOR_MAP: Record<string, string> = {
  STANDING: '#00E676',
  EXTENDED: '#00E676',
  TOP: '#00E676',
  READY: '#00E5FF',
  HOLDING: '#00E676',
  INTERRUPTED: '#FFA726',
  LOWERED: '#00E676',
  RISING: '#00E5FF',
  RAISED: '#FFD600',
  CLOSED: '#00E676',
  OPENING: '#00E5FF',
  OPEN: '#FFD600',
  CLOSING: '#76FF03',
  PRESSING: '#00E5FF',
  RAISING: '#00E5FF',
  DESCENDING: '#00E5FF',
  CURLING: '#00E5FF',
  BOTTOM: '#FFD600',
  CONTRACTED: '#FFD600',
  ASCENDING: '#76FF03',
  LOWERING: '#76FF03',
  UNKNOWN: '#9E9E9E',
  UNSUPPORTED: '#FF5252',
};

const TONE_COLORS: Record<StatusTone, { bg: string; border: string; text: string }> = {
  success: {
    bg: 'rgba(0, 230, 118, 0.12)',
    border: '#00E676',
    text: '#00E676',
  },
  info: {
    bg: 'rgba(0, 229, 255, 0.12)',
    border: '#00E5FF',
    text: '#00E5FF',
  },
  warning: {
    bg: 'rgba(255, 167, 38, 0.15)',
    border: '#FFA726',
    text: '#FFA726',
  },
  error: {
    bg: 'rgba(255, 82, 82, 0.15)',
    border: '#FF5252',
    text: '#FF5252',
  },
  neutral: {
    bg: 'rgba(255, 255, 255, 0.06)',
    border: 'rgba(255, 255, 255, 0.18)',
    text: '#BDBDBD',
  },
};

/**
 * Dynamic exercise dashboard driven by strongly typed discriminated exercise
 * outputs. Delegates Squat to `SquatDashboardOverlay` (preserving all torso
 * inclination & telemetry features) and renders a unified reusable dark
 * dashboard card for Bicep Curl, Push-Up, and unsupported exercise states.
 */
export const ExerciseDashboardOverlay: React.FC<ExerciseDashboardOverlayProps> = ({
  output,
  activeDefinition,
  isPersonDetected,
  isStale,
  cameraPosition,
  disableSideSelection = false,
  onSelectSide,
  onResetReps,
  isRecording,
  recordedFrameCount,
  onStartRecording,
  onStopRecording,
  onExportCSV,
  onExportJSON,
}) => {
  const [showDebug, setShowDebug] = useState(false);

  const viewModel = buildExerciseDashboardViewModel(output, {
    isPersonDetected,
    isStale,
    activeDefinition,
  });
  const measurementVisibility = buildDashboardMeasurementVisibility(output, {
    isPersonDetected,
    isStale,
  });

  // 1. Squat: reuse existing SquatDashboardOverlay verbatim
  if (viewModel.kind === 'squat') {
    const { stageResult, counterResult, torsoResult, bottomTorsoAngle } =
      viewModel.measurements;

    return (
      <SquatDashboardOverlay
        stageResult={stageResult}
        counterResult={counterResult}
        torsoResult={torsoResult}
        bottomTorsoAngle={bottomTorsoAngle}
        cameraPosition={cameraPosition}
        isRecording={isRecording}
        recordedFrameCount={recordedFrameCount}
        onStartRecording={onStartRecording}
        onStopRecording={onStopRecording}
        onExportCSV={onExportCSV}
        onExportJSON={onExportJSON}
        onResetReps={onResetReps}
      />
    );
  }

  // 2. Unsupported exercise fallback card
  if (viewModel.kind === 'unsupported') {
    const toneStyle = TONE_COLORS[viewModel.trackingStatus.tone];
    return (
      <View style={styles.container} pointerEvents="box-none">
        <View style={styles.card}>
          <Text style={styles.label}>
            {viewModel.exerciseName.toUpperCase()}
          </Text>
          <View
            style={[
              styles.statusBanner,
              { backgroundColor: toneStyle.bg, borderColor: toneStyle.border },
            ]}
          >
            <Text style={[styles.statusBannerTitle, { color: toneStyle.text }]}>
              {viewModel.trackingStatus.label}
            </Text>
            <Text style={styles.statusBannerDetail}>{viewModel.reason}</Text>
          </View>
        </View>
      </View>
    );
  }

  // 3. Shared dashboard card for Bicep Curl, Push-Up, Plank, Glute Bridge & Lunge
  const stageColor = STAGE_COLOR_MAP[viewModel.stage] ?? '#FFFFFF';
  const statusPalette = TONE_COLORS[viewModel.trackingStatus.tone];
  const isPlank = viewModel.kind === 'plank';

  const sideConfig =
    viewModel.kind === 'jumping_jack'
      ? null
      : viewModel.kind === 'bicep_curl' ||
          viewModel.kind === 'shoulder_press' ||
          viewModel.kind === 'lateral_raise'
        ? {
            selected: viewModel.selectedArm,
            leftLabel: 'Left Arm',
            rightLabel: 'Right Arm',
            badge: 'SINGLE-ARM',
          }
        : viewModel.kind === 'lunge'
          ? {
              selected: viewModel.selectedLeadLeg,
              leftLabel: 'Left Lead',
              rightLabel: 'Right Lead',
              badge: 'SPLIT-STANCE',
            }
          : viewModel.kind === 'plank'
            ? {
                selected: viewModel.selectedSide,
                leftLabel: 'Left Side',
                rightLabel: 'Right Side',
                badge: 'HOLD',
              }
            : viewModel.kind === 'glute_bridge'
              ? {
                  selected: viewModel.selectedSide,
                  leftLabel: 'Left Side',
                  rightLabel: 'Right Side',
                  badge: 'SUPINE',
                }
              : viewModel.kind === 'calf_raise'
                ? {
                    selected: viewModel.selectedSide,
                    leftLabel: 'Left Side',
                    rightLabel: 'Right Side',
                    badge: 'STANDING',
                  }
                : {
                    selected: viewModel.selectedSide,
                    leftLabel: 'Left Side',
                    rightLabel: 'Right Side',
                    badge: 'FLOOR',
                  };

  const primaryMetricLabel =
    viewModel.kind === 'bicep_curl' || viewModel.kind === 'shoulder_press'
      ? `ACTIVE ELBOW (${viewModel.selectedArm})`
      : viewModel.kind === 'lateral_raise'
        ? `ARM ELEVATION (${viewModel.selectedArm})`
        : viewModel.kind === 'push_up'
          ? `ACTIVE ELBOW (${viewModel.selectedSide})`
          : viewModel.kind === 'plank'
            ? `BODY LINE (${viewModel.selectedSide})`
            : viewModel.kind === 'glute_bridge'
              ? `ACTIVE HIP (${viewModel.selectedSide})`
              : viewModel.kind === 'lunge'
                ? `LEAD KNEE (${viewModel.selectedLeadLeg})`
                : viewModel.kind === 'calf_raise'
                  ? `HEEL LIFT (${viewModel.selectedSide})`
                  : 'STANCE WIDTH';

  const primaryMetricValue =
    viewModel.kind === 'bicep_curl' ||
    viewModel.kind === 'push_up' ||
    viewModel.kind === 'shoulder_press'
      ? viewModel.activeElbowText
      : viewModel.kind === 'lateral_raise'
        ? viewModel.upperArmText
        : viewModel.kind === 'plank'
          ? viewModel.bodyLineText
          : viewModel.kind === 'glute_bridge'
            ? viewModel.activeHipText
            : viewModel.kind === 'lunge'
              ? viewModel.leadKneeText
              : viewModel.kind === 'calf_raise'
                ? viewModel.heelElevationText
                : viewModel.stanceWidthText;

  const badgePresentation =
    viewModel.kind === 'push_up' ||
    viewModel.kind === 'plank' ||
    viewModel.kind === 'glute_bridge' ||
    viewModel.kind === 'calf_raise' ||
    viewModel.kind === 'jumping_jack' ||
    viewModel.kind === 'shoulder_press' ||
    viewModel.kind === 'lateral_raise'
      ? viewModel.eligibilityBadge
      : viewModel.kind === 'lunge'
        ? viewModel.stanceBadge
        : null;

  return (
    <View style={styles.container} pointerEvents="box-none">
      <View style={styles.card}>
        {/* Top Row: Stage, Reps or Hold Duration, Reset */}
        <View style={styles.mainRow}>
          <View style={styles.stageColumn}>
            <Text style={styles.label}>
              {viewModel.exerciseName.toUpperCase()} STAGE
            </Text>
            <View style={styles.stageValueRow}>
              <View style={[styles.stageDot, { backgroundColor: stageColor }]} />
              <Text style={[styles.stageText, { color: stageColor }]}>
                {viewModel.stage}
              </Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.repsColumn}>
            <Text style={styles.label}>{isPlank ? 'HOLD TIME' : 'REPETITIONS'}</Text>
            <Text style={styles.repsNumber}>
              {isPlank ? viewModel.holdDurationText : viewModel.reps}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.resetButton}
            onPress={onResetReps}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Reset ${viewModel.exerciseName} ${isPlank ? 'hold timer' : 'repetitions'}`}
          >
            <Text style={styles.resetButtonText}>RESET</Text>
          </TouchableOpacity>
        </View>

        {/* Arm / Body Side / Lead Leg Configuration Control (omitted for bilateral exercises) */}
        {sideConfig ? (
          <SideSelectorControl
            selectedSide={sideConfig.selected}
            leftLabel={sideConfig.leftLabel}
            rightLabel={sideConfig.rightLabel}
            modeBadge={sideConfig.badge}
            disabled={disableSideSelection}
            onSelectSide={onSelectSide}
          />
        ) : null}

        {/* Middle Section: Exercise-Specific Measurements */}
        <View style={styles.metricsSection}>
          <View style={styles.metricsHeaderRow}>
            <View style={styles.metricTitleRow}>
              <Text style={styles.label}>{primaryMetricLabel}</Text>
              <TouchableOpacity
                style={[
                  styles.debugTogglePill,
                  showDebug && styles.debugTogglePillActive,
                ]}
                onPress={() => setShowDebug((prev) => !prev)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Toggle exercise diagnostics"
              >
                <Text
                  style={[
                    styles.debugToggleText,
                    showDebug && styles.debugToggleTextActive,
                  ]}
                >
                  {showDebug ? 'DEBUG ON' : 'DEBUG'}
                </Text>
              </TouchableOpacity>
            </View>

            {badgePresentation ? (
              <View
                style={[
                  styles.pillBadge,
                  {
                    backgroundColor: TONE_COLORS[badgePresentation.tone].bg,
                    borderColor: TONE_COLORS[badgePresentation.tone].border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.pillBadgeText,
                    { color: TONE_COLORS[badgePresentation.tone].text },
                  ]}
                >
                  {badgePresentation.label}
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.pillBadge,
                  {
                    backgroundColor: TONE_COLORS.info.bg,
                    borderColor: TONE_COLORS.info.border,
                  },
                ]}
              >
                <Text
                  style={[styles.pillBadgeText, { color: TONE_COLORS.info.text }]}
                >
                  SIDE VIEW
                </Text>
              </View>
            )}
          </View>

          <View style={styles.metricValuesRow}>
            <Text style={styles.primaryAngleText}>{primaryMetricValue}</Text>
            {viewModel.kind === 'push_up' ? (
              <Text style={styles.secondaryMetricText}>
                Hip: {viewModel.hipAngleText} | Knee: {viewModel.kneeAngleText}
              </Text>
            ) : viewModel.kind === 'plank' ? (
              <Text style={styles.secondaryMetricText}>
                Elbow: {viewModel.elbowAngleText} | Hip: {viewModel.hipAngleText}
              </Text>
            ) : viewModel.kind === 'glute_bridge' ? (
              <Text style={styles.secondaryMetricText}>
                Knee: {viewModel.activeKneeText}
              </Text>
            ) : viewModel.kind === 'lunge' ? (
              <Text style={styles.secondaryMetricText}>
                Split: {viewModel.trailKneeText} | Hip: {viewModel.leadHipText}
              </Text>
            ) : viewModel.kind === 'calf_raise' ? (
              <Text style={styles.secondaryMetricText}>
                Foot Pitch: {viewModel.footPitchText}
              </Text>
            ) : viewModel.kind === 'jumping_jack' ? (
              <Text style={styles.secondaryMetricText}>
                Arms (L/R): {viewModel.armsElevationText}
              </Text>
            ) : viewModel.kind === 'shoulder_press' ? (
              <Text style={styles.secondaryMetricText}>
                Arm: {viewModel.upperArmText} | Wrist: {viewModel.wristHeightText}
              </Text>
            ) : viewModel.kind === 'lateral_raise' ? (
              <Text style={styles.secondaryMetricText}>
                Elbow: {viewModel.activeElbowText}
              </Text>
            ) : (
              <Text style={styles.secondaryMetricText}>
                {viewModel.cameraGuidance}
              </Text>
            )}
          </View>

          {viewModel.kind !== 'bicep_curl' ? (
            <Text style={styles.guidanceText}>{viewModel.cameraGuidance}</Text>
          ) : null}

          {/* Expandable Diagnostics Card */}
          {showDebug ? (
            <View style={styles.debugCard}>
              {viewModel.diagnosticRows.map((row) => (
                <View key={row.label} style={styles.debugRow}>
                  <Text style={styles.debugLabel}>{row.label}:</Text>
                  <Text
                    style={[
                      styles.debugValue,
                      row.isWarning && styles.debugWarnValue,
                    ]}
                    numberOfLines={1}
                  >
                    {row.value}
                  </Text>
                </View>
              ))}
              <View style={styles.debugRow}>
                <Text style={styles.debugLabel}>METRICS:</Text>
                <Text style={styles.debugValue} numberOfLines={1}>
                  {measurementVisibility.availableMeasurements.length} available ·{' '}
                  {measurementVisibility.unavailableMeasurements.length} unavailable
                </Text>
              </View>
              {measurementVisibility.limitations.length > 0 ? (
                <View style={styles.debugRow}>
                  <Text style={styles.debugLabel}>LIMITATION:</Text>
                  <Text style={styles.debugWarnValue} numberOfLines={2}>
                    {measurementVisibility.limitations[0]}
                  </Text>
                </View>
              ) : null}
              <View style={styles.debugRow}>
                <Text style={styles.debugLabel}>FEEDBACK:</Text>
                <Text style={styles.debugValue} numberOfLines={1}>
                  Operational only (corrective rules disabled)
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        {/* Tracking Status & Cycle Pill */}
        <View style={styles.footerSection}>
          <View
            style={[
              styles.statusBanner,
              {
                backgroundColor: statusPalette.bg,
                borderColor: statusPalette.border,
              },
            ]}
          >
            <View style={styles.statusHeaderRow}>
              <Text
                style={[styles.statusBannerTitle, { color: statusPalette.text }]}
              >
                {viewModel.trackingStatus.label}
              </Text>
              <View
                style={[
                  styles.cyclePill,
                  viewModel.isInProgress
                    ? styles.cyclePillActive
                    : styles.cyclePillIdle,
                ]}
              >
                <Text
                  style={[
                    styles.cyclePillText,
                    viewModel.isInProgress
                      ? styles.cyclePillTextActive
                      : styles.cyclePillTextIdle,
                  ]}
                >
                  {viewModel.isInProgress ? 'REP IN PROGRESS' : 'READY'}
                </Text>
              </View>
            </View>
            <Text style={styles.statusBannerDetail}>
              {viewModel.trackingStatus.detail}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    marginVertical: 4,
  },
  card: {
    backgroundColor: 'rgba(18, 18, 18, 0.90)',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    width: '100%',
    maxWidth: 380,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 6,
    elevation: 5,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stageColumn: {
    flex: 1.4,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9E9E9E',
    letterSpacing: 0.7,
    marginBottom: 4,
  },
  stageValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stageDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  stageText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  divider: {
    width: 1,
    height: 36,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    marginHorizontal: 12,
  },
  repsColumn: {
    flex: 1,
    alignItems: 'center',
  },
  repsNumber: {
    fontSize: 24,
    fontWeight: '900',
    color: '#00E5FF',
    fontVariant: ['tabular-nums'],
  },
  resetButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    marginLeft: 10,
    minHeight: 34,
    justifyContent: 'center',
  },
  resetButtonText: {
    color: '#E0E0E0',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  metricsSection: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  metricsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metricTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  debugTogglePill: {
    marginLeft: 8,
    marginBottom: 4,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 0.8,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  debugTogglePillActive: {
    borderColor: '#00E5FF',
    backgroundColor: 'rgba(0, 229, 255, 0.15)',
  },
  debugToggleText: {
    fontSize: 8.5,
    fontWeight: '700',
    color: '#8E8E8E',
    letterSpacing: 0.5,
  },
  debugToggleTextActive: {
    color: '#00E5FF',
  },
  pillBadge: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
  },
  pillBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  metricValuesRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  primaryAngleText: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  secondaryMetricText: {
    fontSize: 10.5,
    color: '#B0B0B0',
    fontWeight: '600',
    flexShrink: 1,
    marginLeft: 8,
  },
  guidanceText: {
    fontSize: 9.5,
    color: '#9E9E9E',
    marginTop: 3,
  },
  debugCard: {
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
  },
  debugRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 1.5,
  },
  debugLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#9E9E9E',
    letterSpacing: 0.4,
  },
  debugValue: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#00E5FF',
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
    marginLeft: 8,
  },
  debugWarnValue: {
    color: '#FFA726',
  },
  footerSection: {
    marginTop: 8,
  },
  statusBanner: {
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  statusHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  statusBannerTitle: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  statusBannerDetail: {
    fontSize: 9.5,
    color: '#D0D0D0',
    lineHeight: 13,
  },
  cyclePill: {
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: 5,
  },
  cyclePillActive: {
    backgroundColor: 'rgba(0, 229, 255, 0.15)',
    borderWidth: 1,
    borderColor: '#00E5FF',
  },
  cyclePillIdle: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  cyclePillText: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  cyclePillTextActive: {
    color: '#00E5FF',
  },
  cyclePillTextIdle: {
    color: '#9E9E9E',
  },
});
