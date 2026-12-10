const INLINE_SCOPE = `html:not([data-ocd-side-panel="open"]):not([data-timeline-width="focused"]) [data-component="session-composer-dock"]:not(:has([data-component="session-activity-chips"])):not(:has([data-component="session-todo-pill"])):not(:has([data-action="composer-alternate-delivery"])):not(:has([data-action="composer-exit-shell"]))`
const INLINE_LANE = `${INLINE_SCOPE} [data-component="session-composer-lane"]`

export const STYLE = `
@media (min-width: 1024px) and (hover: hover) {
  ${INLINE_LANE} {
    bottom: 8px !important;
    z-index: 80;
    align-items: center !important;
    justify-content: flex-end !important;
    padding: 0 !important;
    padding-inline-end: 51px !important;
  }

  ${INLINE_LANE} [data-component="session-plugin-pills"] {
    gap: 1px !important;
  }

  ${INLINE_LANE} [data-slot="session-plugin-pill"] {
    height: 28px !important;
    padding-inline: 5px !important;
    border-color: transparent !important;
    border-radius: 7px !important;
    background: transparent !important;
    box-shadow: none !important;
    color: var(--v2-text-text-muted) !important;
    font-size: 12px !important;
    font-weight: 440 !important;
    font-variant-numeric: tabular-nums;
    line-height: var(--line-height-compact, 16px) !important;
    letter-spacing: -0.01em !important;
  }

  ${INLINE_LANE} [data-slot="session-plugin-pill"] [data-composer-pill-icon] {
    display: none !important;
  }

  ${INLINE_LANE} [data-slot="session-plugin-pill"]:hover:not(:active, [data-expanded]) {
    color: var(--v2-text-text-base) !important;
    background-image: linear-gradient(var(--v2-overlay-simple-overlay-hover), var(--v2-overlay-simple-overlay-hover)) !important;
  }

  ${INLINE_LANE} [data-slot="session-plugin-pill"]:active:not([data-expanded]) {
    background-image: linear-gradient(var(--v2-overlay-simple-overlay-pressed), var(--v2-overlay-simple-overlay-pressed)) !important;
  }

  ${INLINE_LANE} [data-slot="session-plugin-pill"][data-expanded] {
    color: var(--v2-text-text-base) !important;
    background-image: linear-gradient(var(--v2-overlay-simple-overlay-hover), var(--v2-overlay-simple-overlay-hover)) !important;
  }

  ${INLINE_SCOPE} [data-slot="composer-controls"] {
    margin-inline-end: 280px !important;
  }
}

.ocd-popover,
.ocd-panel {
  --ocd-text: var(--v2-text-text-base, #ececec);
  --ocd-muted: var(--v2-text-text-muted, rgba(236, 236, 236, 0.68));
  --ocd-faint: var(--v2-text-text-faint, rgba(236, 236, 236, 0.46));
  --ocd-border: var(--v2-border-border-base, rgba(255, 255, 255, 0.12));
  --ocd-track: color-mix(in srgb, var(--ocd-text) 10%, transparent);
  --ocd-success: var(--v2-state-fg-success, #69c793);
  --ocd-warning: var(--v2-state-fg-warning, #e8b45f);
  --ocd-danger: var(--v2-state-fg-danger, #e36f75);
  color: var(--ocd-text);
  font-size: 12px;
  line-height: var(--line-height-compact, 16px);
}

.ocd-popover {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  min-width: 0;
  max-width: 360px;
  padding: 4px 4px 8px;
}

.ocd-panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  min-height: 100%;
  padding: 12px;
  overflow-x: hidden;
}

.ocd-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.ocd-dashboard-nav {
  display: flex;
  flex: 0 0 auto;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--ocd-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--ocd-text) 4%, transparent);
}

.ocd-dashboard-nav button,
.ocd-segmented button,
.ocd-link-button {
  border: 0;
  border-radius: 6px;
  color: var(--ocd-muted);
  background: transparent;
  font: inherit;
  cursor: pointer;
}

.ocd-dashboard-nav button {
  flex: 1 1 0;
  min-width: 0;
  padding: 5px 6px;
  font-size: 11px;
}

.ocd-dashboard-nav button.active,
.ocd-segmented button.active {
  color: var(--ocd-text);
  background: color-mix(in srgb, var(--ocd-text) 10%, transparent);
}

.ocd-dashboard-heading,
.ocd-heading,
.ocd-section-head,
.ocd-window-head,
.ocd-window-meta,
.ocd-meta-row,
.ocd-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.ocd-dashboard-heading h2,
.ocd-view-title {
  margin: 0;
  overflow: hidden;
  font-size: 14px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-dashboard-heading p {
  margin: 2px 0 0;
  overflow: hidden;
  color: var(--ocd-muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-heading-copy {
  min-width: 0;
}

.ocd-title {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
}

.ocd-plan,
.ocd-updated,
.ocd-window-meta,
.ocd-meta-value,
.ocd-empty-inline,
.ocd-status-detail,
.ocd-stat-detail,
.ocd-bucket-items,
.ocd-request-row span,
.ocd-model-row span {
  color: var(--ocd-muted);
}

.ocd-plan,
.ocd-updated,
.ocd-status-detail {
  margin: 2px 0 0;
  font-size: 11px;
}

.ocd-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--ocd-border);
}

.ocd-popover .ocd-section:first-of-type,
.ocd-panel .ocd-section:first-of-type,
.ocd-view > .ocd-section:first-child {
  padding-top: 0;
  border-top: 0;
}

.ocd-section-title {
  margin: 0;
  color: var(--ocd-muted);
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.ocd-section-value {
  flex: 0 0 auto;
  color: var(--ocd-text);
  font-size: 11px;
  font-weight: 650;
}

.ocd-windows {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.ocd-window {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.ocd-window-head span,
.ocd-window-head strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-window-head strong {
  font-size: 12px;
  font-weight: 650;
}

.ocd-meter {
  position: relative;
  overflow: hidden;
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: var(--ocd-track);
}

.ocd-meter-fill {
  height: 100%;
  min-width: 2px;
  border-radius: inherit;
  transition: width 180ms ease;
}

.ocd-meter-fill.success { background: var(--ocd-success); }
.ocd-meter-fill.warning { background: var(--ocd-warning); }
.ocd-meter-fill.danger { background: var(--ocd-danger); }

.ocd-window-meta,
.ocd-meta-row {
  font-size: 11px;
}

.ocd-meta-label {
  color: var(--ocd-faint);
}

.ocd-meta-value {
  min-width: 0;
  overflow: hidden;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-error {
  padding: 8px 9px;
  border: 1px solid color-mix(in srgb, var(--ocd-danger) 42%, transparent);
  border-radius: 7px;
  color: var(--ocd-danger);
  background: color-mix(in srgb, var(--ocd-danger) 10%, transparent);
  overflow-wrap: anywhere;
}

.ocd-empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px dashed var(--ocd-border);
  border-radius: 8px;
}

.ocd-empty-title {
  margin: 0;
  font-size: 12px;
  font-weight: 650;
}

.ocd-empty-inline {
  font-size: 11px;
}

.ocd-actions {
  justify-content: flex-end;
  margin-top: 2px;
}

.ocd-stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.ocd-stat-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--ocd-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--ocd-text) 3%, transparent);
}

.ocd-stat-label {
  overflow: hidden;
  color: var(--ocd-faint);
  font-size: 10px;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}

.ocd-stat-card strong {
  overflow: hidden;
  font-size: 13px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-stat-detail {
  overflow: hidden;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-context-total {
  display: flex;
  align-items: baseline;
  gap: 5px;
}

.ocd-context-total strong {
  font-size: 18px;
  font-weight: 680;
}

.ocd-context-total span {
  color: var(--ocd-muted);
  font-size: 11px;
}

.ocd-composition {
  display: flex;
  overflow: hidden;
  width: 100%;
  height: 8px;
  border-radius: 999px;
  background: var(--ocd-track);
}

.ocd-composition-segment {
  min-width: 2px;
  height: 100%;
}

.ocd-bucket-list,
.ocd-request-list,
.ocd-model-table {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.ocd-bucket-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ocd-bucket-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 8px;
  align-items: center;
  font-size: 11px;
}

.ocd-bucket-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-bucket-name i {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  border-radius: 2px;
}

.ocd-bucket-head strong {
  font-weight: 650;
}

.ocd-bucket-share {
  width: 34px;
  color: var(--ocd-faint);
  text-align: right;
}

.ocd-bucket-items {
  overflow: hidden;
  padding-left: 13px;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-grid-two {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px 12px;
}

.ocd-request-row {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  padding: 7px;
  border: 1px solid var(--ocd-border);
  border-radius: 7px;
}

.ocd-request-row > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ocd-request-row > div:last-child {
  flex: 0 0 auto;
  text-align: right;
}

.ocd-request-row strong {
  overflow: hidden;
  font-size: 11px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-request-row span {
  font-size: 10px;
}

.ocd-request-row-large {
  flex-direction: column;
}

.ocd-session-button {
  width: 100%;
  border: 1px solid var(--ocd-border);
  color: inherit;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.ocd-session-button:hover {
  background: color-mix(in srgb, var(--ocd-text) 4%, transparent);
}


.ocd-request-main {
  min-width: 0;
}

.ocd-request-metrics {
  display: flex !important;
  flex-direction: row !important;
  flex-wrap: wrap;
  gap: 5px 10px !important;
  text-align: left !important;
}

.ocd-request-metrics em {
  color: var(--ocd-muted);
  font-size: 10px;
  font-style: normal;
}

.ocd-request-metrics em.danger {
  color: var(--ocd-danger);
}

.ocd-segmented {
  display: flex;
  gap: 3px;
  padding: 2px;
  border: 1px solid var(--ocd-border);
  border-radius: 7px;
}

.ocd-segmented button {
  padding: 3px 7px;
  font-size: 10px;
}


.ocd-policy-detail {
  margin: 0;
  color: var(--ocd-muted);
  font-size: 11px;
}

.ocd-policy-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.ocd-policy-grid button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  min-width: 0;
  padding: 7px 8px;
  border: 1px solid var(--ocd-border);
  border-radius: 8px;
  color: var(--ocd-muted);
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.ocd-policy-grid button.active {
  border-color: color-mix(in srgb, var(--ocd-success) 55%, transparent);
  color: var(--ocd-text);
  background: color-mix(in srgb, var(--ocd-success) 9%, transparent);
}

.ocd-policy-grid button:disabled {
  cursor: default;
  opacity: 0.72;
}

.ocd-policy-grid strong {
  font-size: 11px;
}

.ocd-policy-grid span,
.ocd-policy-notes span,
.ocd-policy-model-row span {
  color: var(--ocd-muted);
  font-size: 10px;
}

.ocd-policy-notes,
.ocd-policy-models {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ocd-policy-models-title {
  color: var(--ocd-faint);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.ocd-policy-model-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.ocd-policy-model-row span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-policy-model-row strong {
  flex: 0 0 auto;
  font-size: 10px;
  font-weight: 500;
}

.ocd-policy-model-row strong em {
  color: var(--ocd-warning);
  font-style: normal;
}

.ocd-link-button {
  padding: 0;
  color: var(--ocd-muted);
  font-size: 11px;
  text-decoration: underline;
}

.ocd-model-row {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 8px;
  border: 1px solid var(--ocd-border);
  border-radius: 8px;
}

.ocd-model-row > div:first-child {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.ocd-model-row strong {
  overflow: hidden;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-model-row span {
  flex: 0 0 auto;
  font-size: 10px;
}

.ocd-model-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ocd-model-list li {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  font-size: 11px;
}

.ocd-model-list code {
  overflow: hidden;
  color: var(--ocd-text);
  font-family: inherit;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-model-list span {
  flex: 0 0 auto;
  color: var(--ocd-muted);
}

.ocd-activity {
  display: flex;
  align-items: end;
  gap: 4px;
  height: 74px;
}

.ocd-activity-day {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  align-items: center;
  justify-content: end;
  gap: 4px;
  min-width: 0;
  height: 100%;
}

.ocd-activity-day i {
  width: 100%;
  min-height: 3px;
  border-radius: 3px 3px 0 0;
  background: var(--ocd-success);
}

.ocd-activity-day span {
  overflow: hidden;
  max-width: 100%;
  color: var(--ocd-faint);
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-quota-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

@media (max-width: 520px) {
  .ocd-stat-grid,
  .ocd-grid-two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
`
