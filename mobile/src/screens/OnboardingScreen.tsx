import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Colors,
  Radius,
  Spacing,
  TouchTarget,
  Typography,
} from '../theme/designSystem';
import {
  DEFAULT_USER_PREFERENCES,
  ExperienceLevel,
  FitnessGoal,
  PREFERRED_DURATION_OPTIONS,
  UserEquipmentOption,
  type PreferredWorkoutDurationMin,
  type UserPreferences,
  type UserProfile,
} from '../types/profile';

interface OnboardingScreenProps {
  initialProfile: UserProfile | null;
  onSaveStep: (
    stepIndex: number,
    preferencesPatch?: Partial<UserPreferences>,
    displayName?: string | null,
  ) => Promise<void>;
  onFinish: (
    preferences: UserPreferences,
    displayName?: string | null,
  ) => Promise<void>;
  onSkip: () => Promise<void>;
}

const TOTAL_STEPS = 6;

const GOAL_OPTIONS: readonly { id: FitnessGoal; label: string; desc: string }[] = [
  { id: FitnessGoal.GENERAL_FITNESS, label: 'General Fitness', desc: 'Balanced daily movement and consistency.' },
  { id: FitnessGoal.BUILD_MUSCLE, label: 'Build Muscle', desc: 'Controlled strength & hypertrophy reps.' },
  { id: FitnessGoal.IMPROVE_STRENGTH, label: 'Improve Strength', desc: 'Progressive bodyweight & dumbbell sets.' },
  { id: FitnessGoal.IMPROVE_ENDURANCE, label: 'Improve Endurance', desc: 'Higher-tempo circuits and timed holds.' },
];

const LEVEL_OPTIONS: readonly { id: ExperienceLevel; label: string; desc: string }[] = [
  { id: ExperienceLevel.BEGINNER, label: 'Beginner', desc: 'New to structured home workouts.' },
  { id: ExperienceLevel.INTERMEDIATE, label: 'Intermediate', desc: 'Comfortable with multi-set routines.' },
  { id: ExperienceLevel.ADVANCED, label: 'Advanced', desc: 'Experienced with consistent training.' },
];

const EQUIPMENT_OPTIONS: readonly { id: UserEquipmentOption; label: string; desc: string }[] = [
  { id: UserEquipmentOption.NO_EQUIPMENT, label: 'No Equipment', desc: 'Bodyweight-only exercises at home.' },
  { id: UserEquipmentOption.DUMBBELLS, label: 'Dumbbells', desc: 'Bodyweight + dumbbell upper-body exercises.' },
  {
    id: UserEquipmentOption.DUMBBELLS_AND_BANDS,
    label: 'Dumbbells & Resistance Bands',
    desc: 'Note: resistance-band-specific AI tracking is not currently supported.',
  },
];

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  initialProfile,
  onSaveStep,
  onFinish,
  onSkip,
}) => {
  const [step, setStep] = useState<number>(
    initialProfile?.onboardingStepIndex ?? 0,
  );
  const [displayName, setDisplayName] = useState<string>(
    initialProfile?.displayName ?? '',
  );
  const [prefs, setPrefs] = useState<UserPreferences>(
    initialProfile?.preferences ?? { ...DEFAULT_USER_PREFERENCES, preferredTrainingDays: [] },
  );

  // Android hardware back button moves back one onboarding step
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step > 0) {
        setStep((s) => s - 1);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [step]);

  const handleNext = () => {
    const nextStep = Math.min(TOTAL_STEPS - 1, step + 1);
    setStep(nextStep);
    void onSaveStep(nextStep, prefs, displayName.trim() || null);
  };

  const handleBack = () => {
    if (step > 0) {
      setStep(step - 1);
    }
  };

  const handleComplete = () => {
    void onFinish(prefs, displayName.trim() || null);
  };

  const progressPct = Math.round(((step + 1) / TOTAL_STEPS) * 100);

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Progress Header */}
        <View style={styles.topBar}>
          <Text style={styles.stepLabel}>
            STEP {step + 1} OF {TOTAL_STEPS}
          </Text>
          <TouchableOpacity
            onPress={() => void onSkip()}
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
          >
            <Text style={styles.skipText}>Skip</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {step === 0 ? (
            <View style={styles.stepBlock}>
              <Text style={styles.brand}>
                Welcome to fitness<Text style={styles.accent}>Vision</Text>
              </Text>
              <Text style={styles.lead}>
                On-device AI home workout coaching for 10 bodyweight and dumbbell
                exercises.
              </Text>
              <View style={styles.infoCard}>
                <Text style={styles.infoTitle}>How Tracking Works</Text>
                <Text style={styles.infoBody}>
                  • Uses your phone camera on-device only when you open AI Trainer.
                  Raw camera video is never uploaded or stored.
                </Text>
                <Text style={styles.infoBody}>
                  • 2D pose tracking has lighting and viewpoint limitations and does
                  not replace medical or qualified trainer advice.
                </Text>
                <Text style={styles.infoBody}>
                  • Profile preferences are saved locally on this device (cloud sync
                  is not yet enabled).
                </Text>
              </View>
              <Text style={styles.fieldLabel}>Display Name (Optional)</Text>
              <TextInput
                style={styles.input}
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="e.g. Alex"
                placeholderTextColor={Colors.textMuted}
                maxLength={40}
              />
            </View>
          ) : step === 1 ? (
            <View style={styles.stepBlock}>
              <Text style={styles.heading}>What is your fitness goal?</Text>
              {GOAL_OPTIONS.map((opt) => {
                const selected = prefs.fitnessGoal === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.optionCard, selected && styles.optionSelected]}
                    onPress={() => setPrefs((p) => ({ ...p, fitnessGoal: opt.id }))}
                  >
                    <Text style={styles.optionTitle}>{opt.label}</Text>
                    <Text style={styles.optionDesc}>{opt.desc}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : step === 2 ? (
            <View style={styles.stepBlock}>
              <Text style={styles.heading}>Select your experience level</Text>
              {LEVEL_OPTIONS.map((opt) => {
                const selected = prefs.experienceLevel === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.optionCard, selected && styles.optionSelected]}
                    onPress={() =>
                      setPrefs((p) => ({ ...p, experienceLevel: opt.id }))
                    }
                  >
                    <Text style={styles.optionTitle}>{opt.label}</Text>
                    <Text style={styles.optionDesc}>{opt.desc}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : step === 3 ? (
            <View style={styles.stepBlock}>
              <Text style={styles.heading}>Available equipment at home</Text>
              {EQUIPMENT_OPTIONS.map((opt) => {
                const selected = prefs.availableEquipment === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.optionCard, selected && styles.optionSelected]}
                    onPress={() =>
                      setPrefs((p) => ({ ...p, availableEquipment: opt.id }))
                    }
                  >
                    <Text style={styles.optionTitle}>{opt.label}</Text>
                    <Text style={styles.optionDesc}>{opt.desc}</Text>
                  </TouchableOpacity>
                );
              })}
              {prefs.availableEquipment ===
              UserEquipmentOption.DUMBBELLS_AND_BANDS ? (
                <View style={styles.warningCard}>
                  <Text style={styles.warningText}>
                    Notice: Resistance-band-specific exercise tracking is not
                    currently supported. You will receive compatible bodyweight and
                    dumbbell workout suggestions.
                  </Text>
                </View>
              ) : null}
            </View>
          ) : step === 4 ? (
            <View style={styles.stepBlock}>
              <Text style={styles.heading}>Preferred workout duration</Text>
              <View style={styles.durationGrid}>
                {PREFERRED_DURATION_OPTIONS.map(
                  (mins: PreferredWorkoutDurationMin) => {
                    const selected = prefs.preferredDurationMin === mins;
                    return (
                      <TouchableOpacity
                        key={mins}
                        style={[
                          styles.durationCard,
                          selected && styles.optionSelected,
                        ]}
                        onPress={() =>
                          setPrefs((p) => ({ ...p, preferredDurationMin: mins }))
                        }
                      >
                        <Text style={styles.durationValue}>{mins}</Text>
                        <Text style={styles.optionDesc}>minutes</Text>
                      </TouchableOpacity>
                    );
                  },
                )}
              </View>
            </View>
          ) : (
            <View style={styles.stepBlock}>
              <Text style={styles.heading}>Your Local Profile Summary</Text>
              <View style={styles.summaryCard}>
                <SummaryRow
                  label="Display Name"
                  value={displayName.trim() || 'Not set'}
                  onEdit={() => setStep(0)}
                />
                <SummaryRow
                  label="Fitness Goal"
                  value={prefs.fitnessGoal.replace(/_/g, ' ')}
                  onEdit={() => setStep(1)}
                />
                <SummaryRow
                  label="Experience"
                  value={prefs.experienceLevel}
                  onEdit={() => setStep(2)}
                />
                <SummaryRow
                  label="Equipment"
                  value={prefs.availableEquipment.replace(/_/g, ' ')}
                  onEdit={() => setStep(3)}
                />
                <SummaryRow
                  label="Duration"
                  value={`${prefs.preferredDurationMin} minutes`}
                  onEdit={() => setStep(4)}
                />
              </View>
              <Text style={styles.optionDesc}>
                Saved locally on your device. You can edit or reset these
                preferences anytime from the Profile tab.
              </Text>
            </View>
          )}
        </ScrollView>

        {/* Footer Controls */}
        <View style={styles.footer}>
          {step > 0 ? (
            <TouchableOpacity style={styles.backBtn} onPress={handleBack}>
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
          ) : null}
          {step < TOTAL_STEPS - 1 ? (
            <TouchableOpacity style={styles.primaryBtn} onPress={handleNext}>
              <Text style={styles.primaryBtnText}>Continue</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.primaryBtn} onPress={handleComplete}>
              <Text style={styles.primaryBtnText}>Finish & Go to Home</Text>
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const SummaryRow: React.FC<{
  label: string;
  value: string;
  onEdit: () => void;
}> = ({ label, value, onEdit }) => (
  <View style={styles.summaryRow}>
    <View>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{value}</Text>
    </View>
    <TouchableOpacity onPress={onEdit}>
      <Text style={styles.editLink}>Edit</Text>
    </TouchableOpacity>
  </View>
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.bgPrimary,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  stepLabel: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
    fontWeight: '800',
    letterSpacing: 1,
  },
  skipText: {
    color: Colors.accentLime,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  progressTrack: {
    height: 4,
    backgroundColor: Colors.bgCard,
    marginHorizontal: Spacing.lg,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: Colors.accentLime,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  stepBlock: {
    gap: Spacing.md,
  },
  brand: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  accent: {
    color: Colors.accentLime,
  },
  heading: {
    fontSize: Typography.h1Size,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  lead: {
    color: Colors.textSecondary,
    fontSize: Typography.bodySize,
    lineHeight: 21,
  },
  infoCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.sm,
  },
  infoTitle: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  infoBody: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  fieldLabel: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  input: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    color: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    fontSize: Typography.bodySize,
  },
  optionCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 4,
  },
  optionSelected: {
    borderColor: Colors.accentLime,
    backgroundColor: Colors.accentLimeSoft,
  },
  optionTitle: {
    color: Colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  optionDesc: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  warningCard: {
    backgroundColor: Colors.statusWarningBg,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.statusWarning,
  },
  warningText: {
    color: Colors.statusWarning,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  durationGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  durationCard: {
    width: '47%',
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.xl,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    alignItems: 'center',
  },
  durationValue: {
    color: Colors.accentLime,
    fontSize: 28,
    fontWeight: '800',
  },
  summaryCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.md,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    fontWeight: '700',
  },
  summaryValue: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
    marginTop: 2,
  },
  editLink: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    padding: Spacing.lg,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
  },
  backBtn: {
    minHeight: TouchTarget.minHeight,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: {
    color: Colors.textPrimary,
    fontWeight: '700',
  },
  primaryBtn: {
    flex: 1,
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: Colors.textOnLime,
    fontWeight: '800',
    fontSize: Typography.bodySize,
  },
});
