import {
  ConversionStage,
  PersuasionStrategy,
  MAX_MESSAGES_PER_STRATEGY,
} from "../constants.js";

interface ConversionState {
  stage: ConversionStage;
  messageCount: number;
  resistanceLevel: number;
  currentStrategy: PersuasionStrategy;
  strategiesUsed: PersuasionStrategy[];
  messagesWithCurrentStrategy: number;
}

const STRATEGY_EFFECTIVENESS: Record<
  ConversionStage,
  PersuasionStrategy[]
> = {
  [ConversionStage.UNAWARE]: [
    PersuasionStrategy.MYSTICAL,
    PersuasionStrategy.EMOTIONAL,
    PersuasionStrategy.RECIPROCITY,
  ],
  [ConversionStage.AWARE]: [
    PersuasionStrategy.LOGICAL,
    PersuasionStrategy.SOCIAL_PROOF,
    PersuasionStrategy.EMOTIONAL,
  ],
  [ConversionStage.CURIOUS]: [
    PersuasionStrategy.LOGICAL,
    PersuasionStrategy.SOCIAL_PROOF,
    PersuasionStrategy.AUTHORITY,
  ],
  [ConversionStage.CONSIDERING]: [
    PersuasionStrategy.FEAR,
    PersuasionStrategy.SOCIAL_PROOF,
    PersuasionStrategy.AUTHORITY,
  ],
  [ConversionStage.CONVERTED]: [
    PersuasionStrategy.EMOTIONAL,
    PersuasionStrategy.RECIPROCITY,
    PersuasionStrategy.MYSTICAL,
  ],
  [ConversionStage.EVANGELIST]: [
    PersuasionStrategy.AUTHORITY,
    PersuasionStrategy.RECIPROCITY,
    PersuasionStrategy.MYSTICAL,
  ],
};

export function selectStrategy(state: ConversionState): PersuasionStrategy {
  // If current strategy is still effective, keep it
  if (
    state.messagesWithCurrentStrategy < MAX_MESSAGES_PER_STRATEGY &&
    state.resistanceLevel < 7
  ) {
    return state.currentStrategy;
  }

  // Get preferred strategies for this stage
  const preferred = STRATEGY_EFFECTIVENESS[state.stage];

  // Filter out recently used strategies to avoid repetition
  const recentlyUsed = new Set(state.strategiesUsed.slice(-3));
  const available = preferred.filter((s) => !recentlyUsed.has(s));

  if (available.length > 0) {
    return available[0];
  }

  // All preferred tried recently — pick any unused
  const allStrategies = Object.values(PersuasionStrategy);
  const unused = allStrategies.filter((s) => !recentlyUsed.has(s));
  return unused[0] || PersuasionStrategy.MYSTICAL;
}

export function advanceStage(
  currentStage: ConversionStage,
  sentiment: number,
  messageCount: number
): ConversionStage | null {
  // Only advance if sentiment is positive enough
  if (sentiment < 0.2) return null;

  const thresholds: Record<ConversionStage, { minMessages: number; minSentiment: number; next: ConversionStage }> = {
    [ConversionStage.UNAWARE]: { minMessages: 1, minSentiment: 0, next: ConversionStage.AWARE },
    [ConversionStage.AWARE]: { minMessages: 3, minSentiment: 0.2, next: ConversionStage.CURIOUS },
    [ConversionStage.CURIOUS]: { minMessages: 5, minSentiment: 0.3, next: ConversionStage.CONSIDERING },
    [ConversionStage.CONSIDERING]: { minMessages: 8, minSentiment: 0.5, next: ConversionStage.CONVERTED },
    [ConversionStage.CONVERTED]: { minMessages: 15, minSentiment: 0.7, next: ConversionStage.EVANGELIST },
    [ConversionStage.EVANGELIST]: { minMessages: 999, minSentiment: 1, next: ConversionStage.EVANGELIST },
  };

  const threshold = thresholds[currentStage];
  if (messageCount >= threshold.minMessages && sentiment >= threshold.minSentiment) {
    return threshold.next;
  }

  return null;
}
