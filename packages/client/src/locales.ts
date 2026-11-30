/**
 * Copy of the Fusion client surfaces.
 *
 * English and Chinese dictionaries share one namespace (`fusion`). The client
 * locale service resolves the active language and falls back through the
 * native chain, so no component hardcodes user-visible English.
 *
 * @module @dsh-fusion-mode/client/locales
 */

/** Locale namespace owned by this plugin. */
export const FUSION_NS = 'fusion'

/** Every user-visible string of the Foundation client surfaces. */
export interface FusionStrings {
  /** Name of the mode. */
  modeLabel: string
  /** Lead role label. */
  leadLabel: string
  /** Sidekick role label. */
  sidekickLabel: string
  /** Sidekick pane title. */
  sidekickPaneTitle: string
  /** Read-only composer notice. */
  readOnlyNotice: string
  /** Read-only composer hint. */
  readOnlyHint: string
  /** Control panel heading. */
  panelTitle: string
  /** Phase label. */
  phaseLabel: string
  /** State version label. */
  stateVersionLabel: string
  /** Epoch label. */
  epochLabel: string
  /** Approval heading. */
  approvalTitle: string
  /** Operation facts label. */
  operationLabel: string
  /** Shown when the native request exposes no operation facts. */
  operationUnavailable: string
  /** The asker's explanation label. */
  reasonLabel: string
  /** Shown when the native callback is gone and the approval is audit-only. */
  approvalNotDecidable: string
  /** Allow-once action. */
  allowOnce: string
  /** Deny action. */
  deny: string
  /** Recovery heading. */
  recoveryTitle: string
  /** Recovery version input label. */
  recoveryVersionLabel: string
  /** Recovery confirm action. */
  confirmRecovery: string
  /** Stop action. */
  stop: string
  /** Pause action. */
  pause: string
  /** Resume action. */
  resume: string
  /** Show Sidekick action. */
  showSidekick: string
  /** Hide Sidekick action. */
  hideSidekick: string
  /** Model menu action. */
  model: string
  /** Lead route label. */
  leadModel: string
  /** Sidekick route label. */
  sidekickModel: string
  /** Plan heading. */
  plan: string
  /** Handoff heading. */
  handoffs: string
  /** Statistics heading. */
  stats: string
  /** No Sidekick yet. */
  noSidekick: string
  /** Command failed prefix. */
  commandFailed: string
  /** Usage hint shown when the control panel cannot act. */
  noLegalAction: string
  /** Approval queue note. */
  approvalQueue: string
  /** Unknown phase fallback. */
  unknown: string
}

/** English dictionary. */
export const en: FusionStrings = {
  modeLabel: 'Fusion',
  leadLabel: 'Lead',
  sidekickLabel: 'Sidekick',
  sidekickPaneTitle: 'Fusion Sidekick',
  readOnlyNotice: 'Fusion Sidekick — read-only',
  readOnlyHint: 'Direct prompts are refused. Use the Lead to correct or continue the work.',
  panelTitle: 'Fusion',
  phaseLabel: 'Phase',
  stateVersionLabel: 'State',
  epochLabel: 'Epoch',
  approvalTitle: 'Approval required',
  operationLabel: 'Operation',
  operationUnavailable: 'The native request did not expose operation facts; it is refused rather than shown as informed consent.',
  reasonLabel: 'Model-provided reason',
  approvalNotDecidable: 'This occurrence has no live native callback and cannot be decided.',
  allowOnce: 'Allow once',
  deny: 'Deny',
  recoveryTitle: 'Recovery review',
  recoveryVersionLabel: 'Observed state version',
  confirmRecovery: 'Confirm',
  stop: 'Stop',
  pause: 'Pause',
  resume: 'Resume',
  showSidekick: 'Show Sidekick',
  hideSidekick: 'Hide Sidekick',
  model: 'Model',
  leadModel: 'Lead',
  sidekickModel: 'Sidekick',
  plan: 'Task',
  handoffs: 'Handoffs',
  stats: 'Stats',
  noSidekick: 'No Sidekick yet',
  commandFailed: 'The control command failed',
  noLegalAction: 'No control action is available in this state',
  approvalQueue: 'Pending approvals',
  unknown: 'unknown',
}

/** Chinese dictionary. */
export const zh: FusionStrings = {
  modeLabel: '融合',
  leadLabel: '主导智能体',
  sidekickLabel: '协作智能体',
  sidekickPaneTitle: '融合协作智能体',
  readOnlyNotice: '融合协作智能体 — 只读',
  readOnlyHint: '不接受直接输入。请通过主导智能体纠正或继续工作。',
  panelTitle: '融合',
  phaseLabel: '阶段',
  stateVersionLabel: '状态版本',
  epochLabel: '代际',
  approvalTitle: '需要审批',
  operationLabel: '实际操作',
  operationUnavailable: '原生请求未提供实际操作事实；系统会拒绝该请求，而不是把它展示为知情授权。',
  reasonLabel: '模型提供的理由',
  approvalNotDecidable: '该请求已没有可结算的原生回调，不能决议。',
  allowOnce: '允许一次',
  deny: '拒绝',
  recoveryTitle: '恢复确认',
  recoveryVersionLabel: '你观察到的状态版本',
  confirmRecovery: '确认',
  stop: '停止',
  pause: '暂停',
  resume: '恢复',
  showSidekick: '显示协作智能体',
  hideSidekick: '隐藏协作智能体',
  model: '模型',
  leadModel: '主导',
  sidekickModel: '协作',
  plan: '任务',
  handoffs: '交接',
  stats: '统计',
  noSidekick: '尚无协作智能体',
  commandFailed: '控制命令失败',
  noLegalAction: '当前状态没有可用的控制操作',
  approvalQueue: '待处理审批',
  unknown: '未知',
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Fusion client copy. */
    fusion: keyof FusionStrings
  }
}
