import { create } from 'zustand';

export interface UpgradeSummary {
  readonly operationCount: number;
  readonly skipped: number;
}

interface UpgradeNoticeState {
  readonly summary: UpgradeSummary | null;
  show: (summary: UpgradeSummary) => void;
  dismiss: () => void;
}

/** Single message shown after a launch that upgraded the data. */
export const useUpgradeNotice = create<UpgradeNoticeState>((set) => ({
  summary: null,
  show: (summary) => set({ summary }),
  dismiss: () => set({ summary: null }),
}));
