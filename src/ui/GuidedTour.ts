import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';

const TOUR_STORAGE_KEY = 'ja_tour_seen_v1';

let tourStylesInjected = false;

function ensureTourStyles(): void {
  if (tourStylesInjected) return;
  tourStylesInjected = true;
  const style = document.createElement('style');
  style.id = 'ja-driver-theme';
  style.textContent = `
    .driver-popover.ja-tour-popover {
      background: var(--cream-bright, #FFFDF7);
      color: var(--ink, #1D191A);
      border: 1.5px solid var(--border-strong, rgba(29, 25, 26, 0.25));
      border-radius: 12px;
      box-shadow: 0 18px 42px -10px rgba(18, 4, 8, 0.42);
      padding: 16px 18px;
      max-width: min(340px, calc(100vw - 24px));
      font-family: var(--font-sans, inherit);
    }
    .driver-popover.ja-tour-popover .driver-popover-title {
      font-size: 15px;
      font-weight: 700;
      color: var(--crimson, #B40023);
      margin-bottom: 6px;
      line-height: 1.3;
    }
    .driver-popover.ja-tour-popover .driver-popover-description {
      font-size: 13px;
      line-height: 1.5;
      color: var(--ink, #1D191A);
    }
    .driver-popover.ja-tour-popover .driver-popover-progress-text {
      font-size: 11px;
      font-weight: 700;
      color: var(--ink-muted, #6E5F61);
    }
    .driver-popover.ja-tour-popover .driver-popover-footer {
      margin-top: 14px;
      gap: 6px;
    }
    .driver-popover.ja-tour-popover button {
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      padding: 6px 13px;
      text-shadow: none;
      border: 1px solid var(--border-strong, rgba(29, 25, 26, 0.22));
      background: var(--cream, #FCF0D6);
      color: var(--ink, #1D191A);
      cursor: pointer;
    }
    .driver-popover.ja-tour-popover button.driver-popover-next-btn {
      background: var(--crimson, #B40023);
      color: #FFFFFF;
      border-color: var(--crimson, #B40023);
    }
    .driver-popover.ja-tour-popover .driver-popover-close-btn {
      border: none;
      background: transparent;
      color: var(--ink-muted, #6E5F61);
      padding: 2px 6px;
      font-size: 16px;
    }
  `;
  document.head.appendChild(style);
}

function isElementVisible(selector: string): boolean {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function hasSeenGuidedTour(): boolean {
  try {
    return localStorage.getItem(TOUR_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markGuidedTourSeen(): void {
  try {
    localStorage.setItem(TOUR_STORAGE_KEY, '1');
  } catch {
    // ignore storage quota errors
  }
}

export function startGuidedTour(opts?: { force?: boolean }): void {
  if (!opts?.force && hasSeenGuidedTour()) return;
  ensureTourStyles();

  const candidateSteps: Array<{ selector?: string; step: DriveStep }> = [
    {
      step: {
        popover: {
          title: "Welcome to James's Anatomy",
          description:
            'A fast, spaced-repetition anatomy atlas combining Netter 4th Ed, TA2 2019, and FK Unsoed Dafstruk. Let us walk you through the key features.',
          align: 'center',
        },
      },
    },
    {
      selector: '.axis-switcher',
      step: {
        element: '.axis-switcher',
        popover: {
          title: 'Two Curriculum Axes',
          description:
            'Switch between Netter Topography (7 anatomical regions) and FK Unsoed Bloks (Blok 1.2 to 3.1) anytime.',
          side: 'bottom',
          align: 'center',
        },
      },
    },
    {
      selector: '#catalog-search',
      step: {
        element: '#catalog-search',
        popover: {
          title: 'Instant Realtime Search',
          description:
            'Type any TA2 Latin term, English name, or Dafstruk structure to see live matches and jump straight into study.',
          side: 'bottom',
          align: 'center',
        },
      },
    },
    {
      selector: '#btn-toggle-compact',
      step: {
        element: '#btn-toggle-compact',
        popover: {
          title: 'Book Shelf & 1:1 Grid View',
          description:
            'Toggle between flat architectural book spines and 1:1 topic-tinted specimen tiles.',
          side: 'bottom',
          align: 'end',
        },
      },
    },
    {
      selector: '#bookshelf-list',
      step: {
        element: '#bookshelf-list',
        popover: {
          title: 'Interactive Deck Selection',
          description:
            'Tap any book or tile to focus on that deck, or use the checkboxes / Shift+Click to combine multiple decks.',
          side: 'top',
          align: 'center',
        },
      },
    },
    {
      selector: '#btn-start-study',
      step: {
        element: '#btn-start-study',
        popover: {
          title: 'Start Studying (Leitner Box 1–3)',
          description:
            'Tap Start Study to review cards. Tap a card to flip, then swipe or grade: Again (Box 1), Partial (Box 2), or Mastered (Box 3).',
          side: 'top',
          align: 'center',
        },
      },
    },
    {
      selector: '#btn-account',
      step: {
        element: '#btn-account',
        popover: {
          title: 'Account & Live QR Sync',
          description:
            'Create a unique credential code to save private cards, track daily study hours, and sync live across devices via QR code.',
          side: 'bottom',
          align: 'end',
        },
      },
    },
    {
      selector: '#btn-prefs',
      step: {
        element: '#btn-prefs',
        popover: {
          title: 'Themes, Fonts & Flip Mode',
          description:
            'Customize color palettes, font family, text size, and choose between Side-by-Side split view or Single-Side flashcard flip.',
          side: 'bottom',
          align: 'end',
        },
      },
    },
    {
      selector: '#btn-open-dafstruk',
      step: {
        element: '#btn-open-dafstruk',
        popover: {
          title: 'Dafstruk x TA2 Glossary',
          description:
            'Browse the complete FK Unsoed Dafstruk structure list mapped to TA2 2019 and linked flashcards.',
          side: 'bottom',
          align: 'end',
        },
      },
    },
    {
      selector: '#btn-export',
      step: {
        element: '#btn-export',
        popover: {
          title: 'Anki (.apkg) & TSV Export',
          description:
            'Export any section, Blok, or mastery box as a native Anki .apkg deck with WebP plates, or copy/download TSV.',
          side: 'bottom',
          align: 'end',
        },
      },
    },
    {
      selector: '#btn-more-menu',
      step: {
        element: '#btn-more-menu',
        popover: {
          title: 'More Tools & Replay Tour',
          description:
            'Open this menu anytime for Dafstruk, Add Card, Export, Not Mastered filter, QR Backup, or to replay this tour.',
          side: 'bottom',
          align: 'end',
        },
      },
    },
  ];

  const steps = candidateSteps
    .filter((item) => !item.selector || isElementVisible(item.selector))
    .map((item) => item.step);

  const d = driver({
    showProgress: true,
    animate: true,
    allowClose: true,
    overlayOpacity: 0.58,
    stagePadding: 6,
    stageRadius: 10,
    popoverClass: 'ja-tour-popover',
    nextBtnText: 'Next →',
    prevBtnText: '← Back',
    doneBtnText: 'Done',
    steps,
    onDestroyed: () => {
      markGuidedTourSeen();
    },
  });

  d.drive();
}
