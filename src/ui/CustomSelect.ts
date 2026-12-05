import { UI_ICONS } from './icons';

export interface CustomSelectOption {
  value: string;
  label: string;
  badge?: string;
  disabled?: boolean;
}

export interface CustomSelectHandle {
  root: HTMLElement;
  getValue: () => string;
  setValue: (v: string) => void;
  setOptions: (opts: CustomSelectOption[], nextVal?: string) => void;
  destroy: () => void;
}

const STYLE_ELEMENT_ID = 'ja-custom-select-styles';
let selectIdSeq = 0;

function ensureCustomSelectStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
    .ja-select {
      position: relative;
      display: inline-flex;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      vertical-align: middle;
    }

    .ja-select--compact {
      width: auto;
      max-width: 100%;
    }

    .catalog-toolbar .ja-select {
      width: auto;
      max-width: min(240px, 100%);
      flex-shrink: 0;
    }

    .ja-select-trigger {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      height: 40px;
      padding: 0 14px;
      border-radius: var(--radius-pill, 999px);
      border: 1px solid var(--border-strong, rgba(28, 10, 14, 0.18));
      background: var(--cream-bright, #FFFDF7);
      color: var(--ink, #1C0A0E);
      font-family: var(--font-primary, inherit);
      font-size: 13px;
      font-weight: 600;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      white-space: nowrap;
      overflow: hidden;
      text-align: left;
      cursor: pointer;
      transition:
        border-color 160ms var(--ease-fashion, cubic-bezier(0.22, 1, 0.36, 1)),
        background-color 160ms ease,
        box-shadow 160ms ease,
        color 160ms ease;
    }

    .ja-select--compact .ja-select-trigger {
      height: 34px;
      padding: 0 12px;
      font-size: 12px;
      gap: 6px;
    }

    .ja-select-trigger:hover:not(:disabled) {
      border-color: var(--crimson, #B40023);
    }

    .ja-select-trigger:focus-visible {
      outline: none;
      border-color: var(--crimson, #B40023);
      box-shadow: 0 0 0 3px rgba(180, 0, 35, 0.14);
    }

    .ja-select-trigger:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .catalog-toolbar .ja-select-trigger {
      height: 42px;
      padding: 0 15px;
      border-color: var(--hairline-light-strong, rgba(252, 240, 214, 0.46));
      background: rgba(28, 10, 14, 0.22);
      color: var(--cream, #FCF0D6);
    }

    .catalog-toolbar .ja-select-trigger:hover:not(:disabled),
    .catalog-toolbar .ja-select-trigger[aria-expanded="true"] {
      border-color: var(--cream, #FCF0D6);
      background: rgba(28, 10, 14, 0.34);
    }

    .catalog-toolbar .ja-select-trigger:focus-visible {
      border-color: var(--cream, #FCF0D6);
      box-shadow: 0 0 0 3px rgba(252, 240, 214, 0.18);
    }

    .ja-select-label {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .ja-select-badge {
      flex-shrink: 0;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      padding: 2px 7px;
      border-radius: var(--radius-pill, 999px);
      background: rgba(180, 0, 35, 0.10);
      color: var(--crimson, #B40023);
      line-height: 1.25;
    }

    .catalog-toolbar .ja-select-badge {
      background: rgba(252, 240, 214, 0.16);
      color: var(--cream, #FCF0D6);
    }

    .ja-select-chevron {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      opacity: 0.78;
      transition: transform 220ms var(--ease-fashion, cubic-bezier(0.22, 1, 0.36, 1)), opacity 160ms ease;
    }

    .ja-select-trigger[aria-expanded="true"] .ja-select-chevron {
      transform: rotate(180deg);
      opacity: 1;
    }

    .ja-select-menu {
      position: fixed;
      z-index: 400;
      box-sizing: border-box;
      margin: 0;
      padding: 6px;
      background: var(--cream-bright, #FFFDF7);
      color: var(--ink, #1C0A0E);
      border: 1px solid var(--border-strong, rgba(28, 10, 14, 0.18));
      border-radius: var(--radius-md, 18px);
      box-shadow: var(--shadow-card, 0 24px 60px -16px rgba(45, 0, 9, 0.42));
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow-y: auto;
      overflow-x: hidden;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
      opacity: 0;
      transform: translateY(-6px) scale(0.97);
      transform-origin: top center;
      transition:
        opacity 170ms var(--ease-fashion, cubic-bezier(0.22, 1, 0.36, 1)),
        transform 190ms var(--ease-fashion, cubic-bezier(0.22, 1, 0.36, 1));
    }

    .ja-select-menu.ja-select-menu--up {
      transform: translateY(6px) scale(0.97);
      transform-origin: bottom center;
    }

    .ja-select-menu.open {
      opacity: 1;
      transform: translateY(0) scale(1);
    }

    .ja-select-menu:focus {
      outline: none;
    }

    .ja-select-option {
      width: 100%;
      border: none;
      background: transparent;
      color: var(--ink, #1C0A0E);
      font-family: var(--font-primary, inherit);
      font-size: 13px;
      font-weight: 500;
      line-height: 1.3;
      padding: 8px 12px;
      border-radius: 12px;
      text-align: left;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .ja-select-option:hover:not(:disabled),
    .ja-select-option.is-active:not(:disabled) {
      background: var(--cream, #FCF0D6);
      color: var(--ink, #1C0A0E);
    }

    .ja-select-option[aria-selected="true"] {
      background: rgba(180, 0, 35, 0.10);
      color: var(--crimson, #B40023);
      font-weight: 700;
    }

    .ja-select-option:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }

    .ja-select-option-text {
      flex: 1 1 auto;
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .ja-select-option-right {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .ja-select-check {
      display: inline-flex;
      align-items: center;
      color: var(--crimson, #B40023);
    }

    @media (max-width: 639px) {
      .catalog-toolbar .ja-select-trigger {
        height: 36px;
        padding: 0 12px;
        font-size: 12px;
      }
    }
  `;

  if (document.head.firstChild) {
    document.head.insertBefore(style, document.head.firstChild);
  } else {
    document.head.appendChild(style);
  }
}

export function createCustomSelect(opts: {
  id?: string;
  value: string;
  options: CustomSelectOption[];
  ariaLabel?: string;
  compact?: boolean;
  className?: string;
  onChange: (val: string) => void;
}): CustomSelectHandle {
  ensureCustomSelectStyles();

  let options = opts.options.map((o) => ({ ...o }));
  let currentValue = opts.value;
  let isOpen = false;
  let activeIndex = -1;
  let menuEl: HTMLDivElement | null = null;
  let detachOpenListeners: (() => void) | null = null;
  let destroyed = false;

  const instanceUid = ++selectIdSeq;
  const menuId = `ja-select-menu-${instanceUid}`;

  const root = document.createElement('div');
  root.className = [
    'ja-select',
    opts.compact ? 'ja-select--compact' : '',
    opts.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'ja-select-trigger';
  if (opts.id) trigger.id = opts.id;
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', menuId);
  if (opts.ariaLabel) {
    trigger.setAttribute('aria-label', opts.ariaLabel);
  }

  const labelSpan = document.createElement('span');
  labelSpan.className = 'ja-select-label';

  const badgeSpan = document.createElement('span');
  badgeSpan.className = 'ja-select-badge';
  badgeSpan.hidden = true;

  const chevronSpan = document.createElement('span');
  chevronSpan.className = 'ja-select-chevron';
  chevronSpan.setAttribute('aria-hidden', 'true');
  chevronSpan.innerHTML = UI_ICONS.chevronDown;

  trigger.appendChild(labelSpan);
  trigger.appendChild(badgeSpan);
  trigger.appendChild(chevronSpan);
  root.appendChild(trigger);

  const resolveSelectedOption = (): CustomSelectOption | undefined => {
    const exact = options.find((o) => o.value === currentValue);
    if (exact) return exact;
    const firstEnabled = options.find((o) => !o.disabled) ?? options[0];
    if (firstEnabled) {
      currentValue = firstEnabled.value;
    }
    return firstEnabled;
  };

  const renderTrigger = (): void => {
    const selected = resolveSelectedOption();
    labelSpan.textContent = selected ? selected.label : 'Select...';
    if (selected?.badge) {
      badgeSpan.textContent = selected.badge;
      badgeSpan.hidden = false;
    } else {
      badgeSpan.textContent = '';
      badgeSpan.hidden = true;
    }
    const allDisabled = options.length === 0 || options.every((o) => o.disabled);
    trigger.disabled = allDisabled;
  };

  const findNextEnabledIndex = (start: number, step: 1 | -1): number => {
    if (options.length === 0) return -1;
    let idx = start;
    for (let i = 0; i < options.length; i++) {
      idx = (idx + step + options.length) % options.length;
      if (!options[idx].disabled) return idx;
    }
    return -1;
  };

  const getFirstEnabledIndex = (): number => options.findIndex((o) => !o.disabled);

  const getLastEnabledIndex = (): number => {
    for (let i = options.length - 1; i >= 0; i--) {
      if (!options[i].disabled) return i;
    }
    return -1;
  };

  const updateActiveOptionDom = (): void => {
    if (!menuEl) return;
    const items = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.ja-select-option'));
    items.forEach((btn, idx) => {
      const active = idx === activeIndex;
      btn.classList.toggle('is-active', active);
      if (active) {
        menuEl?.setAttribute('aria-activedescendant', btn.id);
        btn.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  const closeMenu = (restoreFocus = false): void => {
    if (!isOpen) return;
    isOpen = false;
    trigger.setAttribute('aria-expanded', 'false');
    detachOpenListeners?.();
    detachOpenListeners = null;

    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
    activeIndex = -1;
    if (restoreFocus && root.isConnected) {
      trigger.focus();
    }
  };

  const selectByIndex = (idx: number): void => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    const changed = opt.value !== currentValue;
    currentValue = opt.value;
    renderTrigger();
    closeMenu(true);
    if (changed) {
      opts.onChange(currentValue);
    }
  };

  const populateMenu = (menu: HTMLDivElement): void => {
    menu.innerHTML = '';
    options.forEach((opt, idx) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.id = `${menuId}-opt-${idx}`;
      item.className = 'ja-select-option';
      item.dataset.value = opt.value;
      item.setAttribute('role', 'option');
      const selected = opt.value === currentValue;
      item.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (opt.disabled) {
        item.disabled = true;
        item.setAttribute('aria-disabled', 'true');
      }

      const textSpan = document.createElement('span');
      textSpan.className = 'ja-select-option-text';
      textSpan.textContent = opt.label;
      item.appendChild(textSpan);

      if (opt.badge || selected) {
        const rightSpan = document.createElement('span');
        rightSpan.className = 'ja-select-option-right';
        if (opt.badge) {
          const b = document.createElement('span');
          b.className = 'ja-select-badge';
          b.textContent = opt.badge;
          rightSpan.appendChild(b);
        }
        if (selected) {
          const chk = document.createElement('span');
          chk.className = 'ja-select-check';
          chk.setAttribute('aria-hidden', 'true');
          chk.innerHTML = UI_ICONS.check;
          rightSpan.appendChild(chk);
        }
        item.appendChild(rightSpan);
      }

      item.addEventListener('pointerenter', () => {
        if (!opt.disabled) {
          activeIndex = idx;
          updateActiveOptionDom();
        }
      });

      item.addEventListener('click', (e) => {
        e.stopPropagation();
        selectByIndex(idx);
      });

      menu.appendChild(item);
    });
  };

  const positionMenu = (menu: HTMLDivElement): void => {
    const rect = trigger.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight;
    const edgePad = 8;
    const gap = 6;

    const maxViewportWidth = Math.max(140, vw - edgePad * 2);
    const desiredWidth = Math.min(maxViewportWidth, Math.max(rect.width, 180));
    const left = Math.max(edgePad, Math.min(rect.left, vw - edgePad - desiredWidth));

    menu.style.width = `${Math.round(desiredWidth)}px`;
    menu.style.left = `${Math.round(left)}px`;

    const spaceBelow = Math.max(0, vh - rect.bottom - edgePad - gap);
    const spaceAbove = Math.max(0, rect.top - edgePad - gap);
    const flipUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(100, Math.min(280, flipUp ? spaceAbove : spaceBelow));

    menu.style.maxHeight = `${Math.round(maxHeight)}px`;
    menu.classList.toggle('ja-select-menu--up', flipUp);

    if (flipUp) {
      const measuredHeight = Math.min(maxHeight, menu.scrollHeight + 2);
      const top = Math.max(edgePad, rect.top - gap - measuredHeight);
      menu.style.top = `${Math.round(top)}px`;
    } else {
      const top = Math.min(vh - edgePad - 44, rect.bottom + gap);
      menu.style.top = `${Math.round(top)}px`;
    }
  };

  const openMenu = (): void => {
    if (destroyed || isOpen || trigger.disabled || !root.isConnected) return;

    isOpen = true;
    trigger.setAttribute('aria-expanded', 'true');

    const menu = document.createElement('div');
    menu.id = menuId;
    menu.className = 'ja-select-menu';
    menu.setAttribute('role', 'listbox');
    if (opts.ariaLabel) {
      menu.setAttribute('aria-label', opts.ariaLabel);
    }
    menu.tabIndex = -1;

    populateMenu(menu);

    menu.style.visibility = 'hidden';
    document.body.appendChild(menu);
    positionMenu(menu);
    menu.style.visibility = '';
    menuEl = menu;

    const selectedIdx = options.findIndex((o) => o.value === currentValue && !o.disabled);
    activeIndex = selectedIdx >= 0 ? selectedIdx : getFirstEnabledIndex();
    updateActiveOptionDom();

    requestAnimationFrame(() => {
      if (isOpen && menuEl === menu) {
        menu.classList.add('open');
      }
    });

    const onPointerDownOutside = (e: Event): void => {
      if (!root.isConnected) {
        closeMenu(false);
        return;
      }
      const target = e.target as Node | null;
      if (target && (root.contains(target) || menu.contains(target))) return;
      closeMenu(false);
    };

    const onWindowScroll = (e: Event): void => {
      if (!root.isConnected) {
        closeMenu(false);
        return;
      }
      const target = e.target as Node | null;
      if (target && (target === menu || menu.contains(target))) return;
      closeMenu(false);
    };

    const onWindowResize = (): void => closeMenu(false);

    const onDocumentKeyDown = (e: KeyboardEvent): void => {
      if (!isOpen) return;
      if (!root.isConnected) {
        closeMenu(false);
        return;
      }
      switch (e.key) {
        case 'Escape':
          e.preventDefault();
          e.stopPropagation();
          closeMenu(true);
          break;
        case 'Tab':
          closeMenu(false);
          break;
        case 'ArrowDown':
          e.preventDefault();
          activeIndex = findNextEnabledIndex(activeIndex < 0 ? -1 : activeIndex, 1);
          updateActiveOptionDom();
          break;
        case 'ArrowUp':
          e.preventDefault();
          activeIndex = findNextEnabledIndex(activeIndex < 0 ? 0 : activeIndex, -1);
          updateActiveOptionDom();
          break;
        case 'Home': {
          e.preventDefault();
          const first = getFirstEnabledIndex();
          if (first >= 0) {
            activeIndex = first;
            updateActiveOptionDom();
          }
          break;
        }
        case 'End': {
          e.preventDefault();
          const last = getLastEnabledIndex();
          if (last >= 0) {
            activeIndex = last;
            updateActiveOptionDom();
          }
          break;
        }
        case 'Enter':
        case ' ':
          e.preventDefault();
          if (activeIndex >= 0) {
            selectByIndex(activeIndex);
          } else {
            closeMenu(true);
          }
          break;
      }
    };

    document.addEventListener('pointerdown', onPointerDownOutside, true);
    document.addEventListener('keydown', onDocumentKeyDown, true);
    window.addEventListener('scroll', onWindowScroll, { capture: true, passive: true });
    window.addEventListener('resize', onWindowResize, { passive: true });

    detachOpenListeners = () => {
      document.removeEventListener('pointerdown', onPointerDownOutside, true);
      document.removeEventListener('keydown', onDocumentKeyDown, true);
      window.removeEventListener('scroll', onWindowScroll, true);
      window.removeEventListener('resize', onWindowResize);
    };
  };

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isOpen) {
      closeMenu(true);
    } else {
      openMenu();
    }
  });

  trigger.addEventListener('keydown', (e) => {
    if (isOpen) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openMenu();
    }
  });

  renderTrigger();

  return {
    root,
    getValue: () => currentValue,
    setValue: (v: string) => {
      currentValue = v;
      renderTrigger();
      if (isOpen && menuEl) {
        populateMenu(menuEl);
      }
    },
    setOptions: (nextOpts: CustomSelectOption[], nextVal?: string) => {
      options = nextOpts.map((o) => ({ ...o }));
      if (nextVal !== undefined) {
        currentValue = nextVal;
      }
      renderTrigger();
      if (isOpen && menuEl) {
        populateMenu(menuEl);
        positionMenu(menuEl);
      }
    },
    destroy: () => {
      destroyed = true;
      closeMenu(false);
      root.remove();
    },
  };
}

const upgradedSelectMap = new WeakMap<HTMLSelectElement, CustomSelectHandle>();

function readSelectOptions(selectEl: HTMLSelectElement): CustomSelectOption[] {
  return Array.from(selectEl.options).map((opt) => ({
    value: opt.value,
    label: (opt.textContent ?? opt.label ?? opt.value).trim(),
    badge: opt.dataset.badge || undefined,
    disabled: opt.disabled,
  }));
}

export function upgradeSelectElement(
  selectEl: HTMLSelectElement,
  opts?: { compact?: boolean; className?: string; ariaLabel?: string },
): CustomSelectHandle {
  const existing = upgradedSelectMap.get(selectEl);
  if (existing) {
    existing.destroy();
  }

  const ariaLabel =
    opts?.ariaLabel ??
    selectEl.getAttribute('aria-label') ??
    selectEl.getAttribute('title') ??
    undefined;

  const customHandle = createCustomSelect({
    value: selectEl.value,
    options: readSelectOptions(selectEl),
    ariaLabel,
    compact: opts?.compact ?? selectEl.dataset.compact === 'true',
    className: opts?.className ?? (selectEl.className || undefined),
    onChange: (val) => {
      selectEl.value = val;
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    },
  });

  const prevDisplay = selectEl.style.display;
  const prevAriaHidden = selectEl.getAttribute('aria-hidden');
  const prevTabIndex = selectEl.getAttribute('tabindex');

  selectEl.style.display = 'none';
  selectEl.setAttribute('aria-hidden', 'true');
  selectEl.tabIndex = -1;
  selectEl.after(customHandle.root);

  const triggerBtn = customHandle.root.querySelector<HTMLButtonElement>('.ja-select-trigger');
  if (triggerBtn && selectEl.disabled) {
    triggerBtn.disabled = true;
  }

  const scopeContainer = selectEl.closest('.form-field, form, .modal-body') ?? document;
  const escapedId = selectEl.id
    ? typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(selectEl.id)
      : selectEl.id.replace(/["\\]/g, '\\$&')
    : '';
  const associatedLabel = escapedId
    ? scopeContainer.querySelector<HTMLLabelElement>(`label[for="${escapedId}"]`)
    : null;

  const onLabelClick = (e: MouseEvent): void => {
    e.preventDefault();
    triggerBtn?.focus();
    triggerBtn?.click();
  };
  associatedLabel?.addEventListener('click', onLabelClick);

  const onNativeChange = (): void => {
    if (customHandle.getValue() !== selectEl.value) {
      customHandle.setValue(selectEl.value);
    }
  };
  selectEl.addEventListener('change', onNativeChange);

  const wrappedHandle: CustomSelectHandle = {
    root: customHandle.root,
    getValue: () => customHandle.getValue(),
    setValue: (v: string) => {
      selectEl.value = v;
      customHandle.setValue(v);
    },
    setOptions: (nextOpts: CustomSelectOption[], nextVal?: string) => {
      customHandle.setOptions(nextOpts, nextVal);
    },
    destroy: () => {
      upgradedSelectMap.delete(selectEl);
      associatedLabel?.removeEventListener('click', onLabelClick);
      selectEl.removeEventListener('change', onNativeChange);
      selectEl.style.display = prevDisplay;
      if (prevAriaHidden === null) {
        selectEl.removeAttribute('aria-hidden');
      } else {
        selectEl.setAttribute('aria-hidden', prevAriaHidden);
      }
      if (prevTabIndex === null) {
        selectEl.removeAttribute('tabindex');
      } else {
        selectEl.setAttribute('tabindex', prevTabIndex);
      }
      customHandle.destroy();
    },
  };

  upgradedSelectMap.set(selectEl, wrappedHandle);
  return wrappedHandle;
}

export function upgradeSelectsInContainer(
  container: HTMLElement,
  opts?: { compact?: boolean },
): CustomSelectHandle[] {
  const selects = Array.from(container.querySelectorAll<HTMLSelectElement>('select'));
  return selects.map((el) => upgradeSelectElement(el, opts));
}
