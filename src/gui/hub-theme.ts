/**
 * Theme bridge for the vendored Jet Hub panel.
 *
 * The upstream stylesheet is written against DSH design tokens
 * (`--dsw-alias-*`). OpenCode does not define those, so every fallback in the
 * bundle resolves to its light-mode preset — white cards with white text in a
 * dark window.
 *
 * This maps each token the bundle actually reads onto OpenCode's own CSS
 * variables, with dark-friendly fallbacks. Values are copied from the bundle's
 * own fallbacks, only flipped for a dark surface, so the panel keeps upstream's
 * intent (borders, layers, accents) instead of inventing a design.
 */

export const hubTheme = `
.ph-jethub {
  --dsw-alias-bg-layer-1: var(--surface, #1c1f24);
  --dsw-alias-bg-layer-2: var(--surface-raised, #22262c);
  --dsw-alias-bg-layer-3: var(--surface-overlay, #272b32);
  --dsw-alias-bg-secondary: var(--surface-subtle, #23272e);
  --dsw-alias-bg-input: var(--surface-input, #16191d);
  --dsw-alias-bg-module-platform: var(--surface, #1c1f24);
  --dsw-alias-bg-danger: var(--danger-bg, #3a1d1d);
  --dsw-alias-bg-error: var(--danger-bg, #3a1d1d);
  --dsw-alias-bg-warn: var(--warn-bg, #3a2e18);

  --dsw-alias-border-default: var(--border, #30343b);
  --dsw-alias-border-l1: var(--border-weak, #2a2d33);
  --dsw-alias-border-l2: var(--border, #30343b);
  --dsw-alias-border-l3: var(--border-weak, #2a2d33);
  --dsw-alias-border-secondary: var(--border-weak, #2a2d33);
  --dsw-alias-border-tertiary: var(--border-weak, #2a2d33);
  --dsw-alias-border-danger: var(--danger-border, #6d2a2a);

  --dsw-alias-label-primary: var(--text, #e6e8eb);
  --dsw-alias-label-secondary: var(--text-secondary, #b7bcc4);
  --dsw-alias-label-tertiary: var(--text-weak, #8a8f98);
  --dsw-alias-label-dimmed: var(--text-weak, #8a8f98);
  --dsw-alias-label-danger: var(--danger, #ff8a8a);
  --dsw-alias-label-error: var(--danger, #ff8a8a);
  --dsw-alias-label-primary-foreground: var(--text-on-accent, #ffffff);
  --dsw-alias-text-secondary: var(--text-secondary, #b7bcc4);

  --dsw-alias-brand-primary: var(--accent, #4f8cff);
  --dsw-alias-button-primary-fill: var(--accent, #4f8cff);
  --dsw-alias-button-primary-hover: var(--accent-hover, #3f7aea);
  --dsw-alias-primary: var(--accent, #4f8cff);
  --dsw-alias-primary-tint: var(--accent-tint, rgba(79, 140, 255, 0.16));
  --dsw-alias-link: var(--link, #7db0ff);
  --dsw-alias-interactive-bg-hover: var(--hover, rgba(255, 255, 255, 0.06));

  --dsw-alias-color-success: var(--success, #6fd48a);
  --dsw-alias-color-success-light: var(--success-bg, #14301d);
  --dsw-alias-state-success-primary: var(--success, #6fd48a);
  --dsw-alias-state-error-primary: var(--danger, #ff8a8a);
  --dsw-alias-state-warn-primary: var(--warning, #f0a56b);
  --dsw-alias-status-success: var(--success, #6fd48a);
  --dsw-alias-status-info: var(--accent, #4f8cff);
  --dsw-alias-status-warning: var(--warning, #f0a56b);
  --dsw-alias-warning: var(--warning, #f0a56b);

  /* Native form controls inherit the window's colour scheme; force the panel's
     own dark surfaces so inputs, selects and buttons stop rendering as white. */
  color-scheme: dark;
  color: var(--text, #e6e8eb);
}

/* The upstream sheet sets light backgrounds on a few components directly rather
   than through tokens. Those selectors are scoped under the panel host. */
.ph-jethub button,
.ph-jethub select,
.ph-jethub input,
.ph-jethub textarea {
  color: var(--text, #e6e8eb);
}

.ph-jethub button:not([data-variant="primary"]):not(.dim-jh-primaryBtn) {
  background-color: var(--surface, #1c1f24);
  border-color: var(--border, #30343b);
}

.ph-jethub [class*="Btn"]:hover,
.ph-jethub button:hover:not(:disabled) {
  background-color: var(--surface-raised, #22262c);
}

.ph-jethub .dim-jh-accountCard,
.ph-jethub .dim-jh-railScroll,
.ph-jethub .dim-jh-page,
.ph-jethub .dim-jh-layout {
  background-color: transparent;
}
`
