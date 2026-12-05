import type { AppView, MasteryBox, StudyFace } from '../types';

export interface ShortcutHandlers {
  getState: () => {
    view: AppView;
    face: StudyFace;
    overlayActive: boolean;
    isZoomed: boolean;
  };
  onFlip: () => void;
  onGrade: (box: MasteryBox) => void;
  onUndo: () => void;
  onResetZoom: () => void;
  onCloseOverlay: () => void;
  onBlockedGrade: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export function attachKeyboardShortcuts(handlers: ShortcutHandlers): () => void {
  const onKeyDown = (e: KeyboardEvent): void => {
    // PRD 4.3 Guard Clause
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat === true) {
      return;
    }
    if (isEditableElement(e.target)) {
      return;
    }

    const state = handlers.getState();

    if (state.overlayActive) {
      if (e.key === 'Escape') {
        e.preventDefault();
        handlers.onCloseOverlay();
      }
      return;
    }

    if (state.view !== 'study') {
      return;
    }

    if (e.key === 'Escape') {
      if (state.isZoomed) {
        e.preventDefault();
        handlers.onResetZoom();
      }
      return;
    }

    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      handlers.onFlip();
      return;
    }

    if (e.key === 'b' || e.key === 'B') {
      e.preventDefault();
      handlers.onUndo();
      return;
    }

    const gradeMap: Record<string, MasteryBox> = {
      ArrowUp: 1,
      '1': 1,
      ArrowLeft: 2,
      ArrowDown: 2,
      '2': 2,
      ArrowRight: 3,
      '3': 3,
    };

    const grade = gradeMap[e.key];
    if (grade) {
      e.preventDefault();
      if (state.face === 'front') {
        handlers.onBlockedGrade();
      } else {
        handlers.onGrade(grade);
      }
    }
  };

  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
