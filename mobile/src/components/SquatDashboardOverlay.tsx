import React, { useState } from 'react';
import { StyleSheet, Text, View, TouchableOpacity } from 'react-native';
import { SquatStage, SquatStageResult } from '../utils/squatStage';
import { SquatCounterResult } from '../utils/squatCounter';
import { TorsoInclinationResult, CameraView } from '../utils/torsoInclination';

interface SquatDashboardOverlayProps {
  stageResult: SquatStageResult;
  counterResult: SquatCounterResult;
  torsoResult?: TorsoInclinationResult;
  bottomTorsoAngle?: number | null;
  cameraPosition?: 'front' | 'back';
  showTorsoDebug?: boolean;
  onToggleTorsoDebug?: () => void;
  onResetReps: () => void;
  // Opt-in Observation Recording (STEP 5.3)
  isRecording?: boolean;
  recordedFrameCount?: number;
  onStartRecording?: () => void;
  onStopRecording?: () => void;
  onExportCSV?: () => void;
  onExportJSON?: () => void;
}

const STAGE_COLORS: Record<SquatStage, string> = {
  [SquatStage.STANDING]: '#00E676', // Green
  [SquatStage.DESCENDING]: '#00E5FF', // Cyan / Light Blue
  [SquatStage.BOTTOM]: '#FFD600', // Yellow / Amber
  [SquatStage.ASCENDING]: '#76FF03', // Lime Green
  [SquatStage.UNKNOWN]: '#9E9E9E', // Gray
};

export const SquatDashboardOverlay: React.FC<SquatDashboardOverlayProps> = ({
  stageResult,
  counterResult,
  torsoResult,
  bottomTorsoAngle,
  cameraPosition,
  showTorsoDebug,
  onToggleTorsoDebug,
  onResetReps,
  isRecording = false,
  recordedFrameCount = 0,
  onStartRecording,
  onStopRecording,
  onExportCSV,
  onExportJSON,
}) => {
  const [internalDebug, setInternalDebug] = useState(false);
  const isDebugActive = showTorsoDebug !== undefined ? showTorsoDebug : internalDebug;
  const toggleDebug = onToggleTorsoDebug ?? (() => setInternalDebug((prev) => !prev));

  const stage = stageResult.stage;
  const stageColor = STAGE_COLORS[stage] || '#FFFFFF';

  // Torso display logic
  let torsoAngleText = '--';
  let isFrontView = false;
  let viewBadgeText = 'VIEW: --';
  let viewBadgeStyle = styles.viewBadgeNeutral;
  let viewTextStyle = styles.viewTextNeutral;

  if (torsoResult) {
    if (torsoResult.cameraView === CameraView.SIDE) {
      viewBadgeText = 'SIDE VIEW';
      viewBadgeStyle = styles.viewBadgeSide;
      viewTextStyle = styles.viewTextSide;
    } else if (torsoResult.cameraView === CameraView.THREE_QUARTER) {
      viewBadgeText = '45° VIEW';
      viewBadgeStyle = styles.viewBadgeThreeQuarter;
      viewTextStyle = styles.viewTextThreeQuarter;
    } else if (torsoResult.cameraView === CameraView.FRONT) {
      isFrontView = true;
      viewBadgeText = 'FRONT VIEW';
      viewBadgeStyle = styles.viewBadgeFront;
      viewTextStyle = styles.viewTextFront;
    } else {
      viewBadgeText = 'UNKNOWN VIEW';
    }

    if (torsoResult.isReliable) {
      const angle = torsoResult.smoothedAngle ?? torsoResult.rawAngle;
      if (angle !== null) {
        torsoAngleText = `${Math.round(angle)}°`;
      }
    } else if (isFrontView) {
      torsoAngleText = 'N/A (Front)';
    }
  }

  return (
    <View style={styles.container} pointerEvents="box-none">
      <View style={styles.card}>
        {/* Top Row: Squat Stage and Rep Count */}
        <View style={styles.mainRow}>
          {/* Stage Column */}
          <View style={styles.stageColumn}>
            <Text style={styles.label}>SQUAT STAGE</Text>
            <View style={styles.stageValueRow}>
              <View style={[styles.stageDot, { backgroundColor: stageColor }]} />
              <Text style={[styles.stageText, { color: stageColor }]}>
                {stage}
              </Text>
            </View>
          </View>

          {/* Divider */}
          <View style={styles.divider} />

          {/* Reps Column */}
          <View style={styles.repsColumn}>
            <Text style={styles.label}>REPETITIONS</Text>
            <Text style={styles.repsNumber}>{counterResult.reps}</Text>
          </View>

          {/* Reset Button */}
          <TouchableOpacity
            style={styles.resetButton}
            onPress={onResetReps}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.resetButtonText}>RESET</Text>
          </TouchableOpacity>
        </View>

        {/* Middle Row: Torso Inclination & View Perspective */}
        {torsoResult && (
          <View style={styles.torsoSection}>
            <View style={styles.torsoRow}>
              <View style={styles.torsoLeft}>
                <View style={styles.torsoLabelRow}>
                  <Text style={styles.label}>TORSO INCLINATION</Text>
                  <TouchableOpacity
                    style={[
                      styles.debugTogglePill,
                      isDebugActive && styles.debugTogglePillActive,
                    ]}
                    onPress={toggleDebug}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.debugToggleText,
                        isDebugActive && styles.debugToggleTextActive,
                      ]}
                    >
                      {isDebugActive ? 'DEBUG ON' : 'DEBUG'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.torsoValueRow}>
                  <Text
                    style={[
                      styles.torsoAngleText,
                      isFrontView && styles.torsoAngleFrontText,
                    ]}
                  >
                    {torsoAngleText}
                  </Text>
                  {bottomTorsoAngle !== null && (
                    <Text style={styles.depthTorsoText}>
                      (Depth: {bottomTorsoAngle}°)
                    </Text>
                  )}
                </View>
              </View>

              <View style={[styles.viewBadge, viewBadgeStyle]}>
                <Text style={[styles.viewBadgeText, viewTextStyle]}>
                  {viewBadgeText}
                </Text>
              </View>
            </View>

            {/* Expanded Real-World Torso Diagnostics (STEP 5.2) */}
            {isDebugActive && (
              <View style={styles.torsoDebugCard}>
                <View style={styles.debugRow}>
                  <Text style={styles.debugLabel}>ANGLES:</Text>
                  <Text style={styles.debugValue}>
                    Raw: {torsoResult.rawAngle !== null ? `${torsoResult.rawAngle.toFixed(1)}°` : '--'} | Smooth: {torsoResult.smoothedAngle !== null ? `${torsoResult.smoothedAngle.toFixed(1)}°` : '--'}
                  </Text>
                </View>

                <View style={styles.debugRow}>
                  <Text style={styles.debugLabel}>VIEW & RATIO:</Text>
                  <Text style={styles.debugValue}>
                    {torsoResult.cameraView} (R={torsoResult.ratio !== null && torsoResult.ratio !== undefined ? torsoResult.ratio.toFixed(2) : '--'}, src: {torsoResult.source})
                  </Text>
                </View>

                {torsoResult.confidences && (
                  <View style={styles.debugRow}>
                    <Text style={styles.debugLabel}>CONFIDENCE:</Text>
                    <Text style={styles.debugValue}>
                      Sh: {Math.round(torsoResult.confidences.lShVis * 100)}%/{Math.round(torsoResult.confidences.rShVis * 100)}% | Hip: {Math.round(torsoResult.confidences.lHipVis * 100)}%/{Math.round(torsoResult.confidences.rHipVis * 100)}%
                    </Text>
                  </View>
                )}

                <View style={styles.debugRow}>
                  <Text style={styles.debugLabel}>DIMENSIONS:</Text>
                  <Text style={styles.debugValue}>
                    W: {torsoResult.shoulderWidthPx ?? '--'}px | L: {torsoResult.torsoLengthPx ?? '--'}px
                  </Text>
                </View>

                {torsoResult.reasons.length > 0 && (
                  <View style={styles.debugRow}>
                    <Text style={styles.debugLabel}>DIAGNOSTIC:</Text>
                    <Text style={styles.debugWarnValue} numberOfLines={1}>
                      ⚠️ {torsoResult.reasons[0]}
                    </Text>
                  </View>
                )}

                {/* Real-World Observation Telemetry Recorder (STEP 5.3) */}
                <View style={styles.recorderSection}>
                  <View style={styles.recorderHeaderRow}>
                    <Text style={styles.recorderTitle}>TELEMETRY RECORDING</Text>
                    {isRecording ? (
                      <Text style={styles.recordingLiveIndicator}>● LIVE</Text>
                    ) : null}
                  </View>

                  <View style={styles.recorderBtnRow}>
                    {!isRecording ? (
                      <TouchableOpacity
                        style={styles.recordStartBtn}
                        onPress={onStartRecording}
                        activeOpacity={0.7}
                      >
                        <View style={styles.recordDotRed} />
                        <Text style={styles.recordBtnText}>START REC</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={styles.recordStopBtn}
                        onPress={onStopRecording}
                        activeOpacity={0.7}
                      >
                        <View style={styles.recordSquareWhite} />
                        <Text style={styles.recordStopBtnText}>
                          STOP REC ({recordedFrameCount} frames)
                        </Text>
                      </TouchableOpacity>
                    )}

                    {recordedFrameCount > 0 && !isRecording ? (
                      <View style={styles.exportGroup}>
                        <TouchableOpacity
                          style={styles.exportBtn}
                          onPress={onExportCSV}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.exportBtnText}>EXPORT CSV</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.exportBtn}
                          onPress={onExportJSON}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.exportBtnText}>EXPORT JSON</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>
            )}
          </View>
        )}

        {/* Bottom Sub-info: Active counting pill & source */}
        <View style={styles.subInfoRow}>
          <View
            style={[
              styles.cyclePill,
              counterResult.isCounting
                ? styles.cyclePillActive
                : styles.cyclePillIdle,
            ]}
          >
            <Text
              style={[
                styles.cyclePillText,
                counterResult.isCounting
                  ? styles.cyclePillTextActive
                  : styles.cyclePillTextIdle,
              ]}
            >
              {counterResult.isCounting ? 'REP IN PROGRESS' : 'READY TO SQUAT'}
            </Text>
          </View>

          {stageResult.kneeAngle !== null && stageResult.hipAngle !== null ? (
            <Text style={styles.angleMetricsText}>
              Knee: {Math.round(stageResult.kneeAngle)}° | Hip: {Math.round(stageResult.hipAngle)}° ({stageResult.source})
            </Text>
          ) : (
            <Text style={styles.angleMetricsText}>Waiting for reliable tracking...</Text>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    marginVertical: 6,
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
    letterSpacing: 0.8,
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
    letterSpacing: 0.5,
  },
  resetButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    marginLeft: 10,
  },
  resetButtonText: {
    color: '#E0E0E0',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  torsoSection: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  torsoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  torsoLeft: {
    flex: 1,
  },
  torsoLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  debugTogglePill: {
    marginLeft: 8,
    paddingVertical: 1,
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
    fontSize: 8,
    fontWeight: '700',
    color: '#8E8E8E',
    letterSpacing: 0.5,
  },
  debugToggleTextActive: {
    color: '#00E5FF',
  },
  torsoValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  torsoAngleText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  torsoAngleFrontText: {
    fontSize: 13,
    color: '#FFA726',
    fontWeight: '700',
  },
  depthTorsoText: {
    fontSize: 12,
    color: '#81D4FA',
    fontWeight: '600',
    marginLeft: 6,
  },
  torsoDebugCard: {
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
  },
  debugWarnValue: {
    fontSize: 9,
    fontWeight: '600',
    color: '#FFA726',
    flexShrink: 1,
    marginLeft: 6,
  },
  recorderSection: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
  },
  recorderHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  recorderTitle: {
    fontSize: 8.5,
    fontWeight: '700',
    color: '#8E8E8E',
    letterSpacing: 0.5,
  },
  recordingLiveIndicator: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#FF4444',
    letterSpacing: 0.5,
  },
  recorderBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  recordStartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 68, 68, 0.15)',
    borderWidth: 1,
    borderColor: '#FF4444',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 5,
  },
  recordStopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#D32F2F',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 5,
  },
  recordDotRed: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FF4444',
    marginRight: 5,
  },
  recordSquareWhite: {
    width: 6,
    height: 6,
    backgroundColor: '#FFFFFF',
    marginRight: 5,
  },
  recordBtnText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#FF4444',
    letterSpacing: 0.4,
  },
  recordStopBtnText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.4,
  },
  exportGroup: {
    flexDirection: 'row',
    marginLeft: 6,
  },
  exportBtn: {
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    borderWidth: 1,
    borderColor: '#00E5FF',
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 5,
    marginRight: 4,
  },
  exportBtnText: {
    fontSize: 8.5,
    fontWeight: '700',
    color: '#00E5FF',
    letterSpacing: 0.3,
  },
  viewBadge: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
  },
  viewBadgeSide: {
    backgroundColor: 'rgba(0, 230, 118, 0.12)',
    borderColor: '#00E676',
  },
  viewBadgeThreeQuarter: {
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    borderColor: '#00E5FF',
  },
  viewBadgeFront: {
    backgroundColor: 'rgba(255, 167, 38, 0.15)',
    borderColor: '#FFA726',
  },
  viewBadgeNeutral: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  viewBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  viewTextSide: {
    color: '#00E676',
  },
  viewTextThreeQuarter: {
    color: '#00E5FF',
  },
  viewTextFront: {
    color: '#FFA726',
  },
  viewTextNeutral: {
    color: '#9E9E9E',
  },
  subInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  cyclePill: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 6,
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
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  cyclePillTextActive: {
    color: '#00E5FF',
  },
  cyclePillTextIdle: {
    color: '#8E8E8E',
  },
  angleMetricsText: {
    fontSize: 10,
    color: '#A0A0A0',
    fontWeight: '500',
    letterSpacing: 0.2,
  },
});
