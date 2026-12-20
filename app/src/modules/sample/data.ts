import { liveRows, type SyncState } from '../../data/sync';

/** 範例模組的資料（只讀；寫入在 mutations.ts） */
export interface SampleNoteRow { id: string; text: string; createdAt: string; isDeleted?: boolean }

export const SAMPLE_NOTE_MAX = 60;

/** 筆記（新的在前） */
export function sampleNotes(s: SyncState): SampleNoteRow[] {
  return liveRows<SampleNoteRow>(s, 'sampleNote').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
