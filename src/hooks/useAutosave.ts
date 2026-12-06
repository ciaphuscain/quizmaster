import { useCallback, useEffect, useRef } from 'react';
import { useEditor } from '@/stores/editor';
import { useSettings } from '@/stores/settings';
import { questionsRepo, ConflictError } from '@/db/repositories/questions';
import { renderSceneToCanvas, canvasToBlob } from '@/engines/rendering/renderScene';

const MAX_RETRIES = 3;

/** Saves currently in flight in this tab (module-level so flushes can chain after them). */
let inflight: Promise<unknown> = Promise.resolve();
/** Version this tab last wrote for each question — lets a flush chain safely after an in-flight save. */
const lastSaved = new Map<string, number>();

const RECOVERY_PREFIX = 'qm-recovery:';
export type RecoverySnapshot = { baseVersion: number; at: number; draft: import('@/types/schema').Question };

/** Synchronous last-resort backup of unsaved changes (JSON only — never media) for tab close / refresh. */
export function writeRecovery() {
  const st = useEditor.getState();
  if (!st.draft || !st.dirty) return;
  try { localStorage.setItem(RECOVERY_PREFIX + st.draft.id, JSON.stringify({ baseVersion: st.baseVersion, at: Date.now(), draft: st.draft } satisfies RecoverySnapshot)); } catch { /* quota: best effort */ }
}
export function clearRecovery(id: string) { try { localStorage.removeItem(RECOVERY_PREFIX + id); } catch { /* ignore */ } }
/** Returns unsaved changes from a previous session if the stored question has not moved on since. */
export function takeRecovery(id: string, storedVersion: number): RecoverySnapshot | null {
  try {
    const raw = localStorage.getItem(RECOVERY_PREFIX + id);
    if (!raw) return null;
    const snap = JSON.parse(raw) as RecoverySnapshot;
    if (snap.draft?.id !== id || snap.baseVersion !== storedVersion) { clearRecovery(id); return null; } // already saved, or superseded
    return snap;
  } catch { clearRecovery(id); return null; }
}

/**
 * Immediately persists unsaved editor changes. The draft is captured synchronously, so this is safe to call
 * right before the editor is unloaded or switched to another question.
 */
export function flushEditorNow(): Promise<void> {
  const st = useEditor.getState();
  if (!st.draft || !st.dirty || st.saveState === 'conflict') return Promise.resolve();
  const snapshot = st.draft, base = st.baseVersion;
  useEditor.setState({ dirty: false });
  const run = inflight.catch(() => {}).then(async () => {
    try {
      const saved = await questionsRepo.save(snapshot, { expectedVersion: lastSaved.get(snapshot.id) ?? base });
      lastSaved.set(snapshot.id, saved.version);
      clearRecovery(snapshot.id);
      const cur = useEditor.getState();
      if (cur.draft?.id === snapshot.id) { cur.markSaved(saved.version); useEditor.setState({ saveState: 'saved', dirty: cur.draft !== snapshot }); }
    } catch (e) {
      const cur = useEditor.getState();
      if (cur.draft?.id === snapshot.id) useEditor.setState({ dirty: true, saveState: e instanceof ConflictError ? 'conflict' : 'error', saveError: (e as Error).message });
      else void import('@/components/ui/overlays').then((m) => m.toast.error('Your last change could not be saved', (e as Error).message));
    }
  });
  inflight = run;
  return run;
}

/** Debounced autosave with retry, conflict detection and thumbnail refresh. Returns a flush function. */
export function useAutosave() {
  const delay = useSettings((s) => s.settings.autosaveDelayMs);
  const draft = useEditor((s) => s.draft);
  const dirty = useEditor((s) => s.dirty);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<void> | null>(null);

  const saveNow = useCallback(async (reason?: string): Promise<void> => {
    if (saving.current) { await saving.current; }
    const st = useEditor.getState();
    if (!st.draft || (!st.dirty && !reason) || st.saveState === 'conflict') return;
    const snapshot = st.draft;
    const run = async () => {
      useEditor.setState({ saveState: 'saving', saveError: null });
      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        try {
          const cur0 = useEditor.getState();
          const expected = cur0.draft?.id === snapshot.id ? cur0.baseVersion : (lastSaved.get(snapshot.id) ?? snapshot.version);
          const saved = await questionsRepo.save(snapshot, { expectedVersion: expected, revisionReason: reason });
          lastSaved.set(snapshot.id, saved.version);
          if (useEditor.getState().draft === snapshot) clearRecovery(snapshot.id);
          const cur = useEditor.getState();
          if (cur.draft?.id !== snapshot.id) return; // user switched question meanwhile — don't touch the new draft
          const changedMeanwhile = cur.draft !== snapshot;
          cur.markSaved(saved.version);
          useEditor.setState({ dirty: changedMeanwhile, saveState: 'saved' });
          scheduleThumb();
          return;
        } catch (e) {
          const same = useEditor.getState().draft?.id === snapshot.id;
          if (e instanceof ConflictError) { if (same) useEditor.setState({ saveState: 'conflict', saveError: e.message }); return; }
          if (attempt === MAX_RETRIES) { if (same) useEditor.setState({ saveState: 'error', saveError: (e as Error).message }); return; }
          await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
        }
      }
    };
    saving.current = run().finally(() => { saving.current = null; });
    inflight = saving.current;
    await saving.current;
    if (useEditor.getState().dirty && useEditor.getState().saveState === 'saved') schedule();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scheduleThumb = () => {
    if (thumbTimer.current) clearTimeout(thumbTimer.current);
    thumbTimer.current = setTimeout(async () => {
      const d = useEditor.getState().draft;
      if (!d) return;
      try {
        const c = await renderSceneToCanvas(d.scene, { revealStep: Infinity, answerRevealed: false }, 384);
        await questionsRepo.setThumbnail(d.id, await canvasToBlob(c, 'image/jpeg', 0.8));
      } catch { /* thumbnails are best effort */ }
    }, 1500);
  };

  const schedule = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveNow(), delay);
  };

  useEffect(() => {
    if (dirty) schedule();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, dirty, delay]);

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (useEditor.getState().dirty) { writeRecovery(); void flushEditorNow(); e.preventDefault(); }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      if (timer.current) clearTimeout(timer.current);
      void flushEditorNow();
    };
  }, [saveNow]);

  return saveNow;
}
