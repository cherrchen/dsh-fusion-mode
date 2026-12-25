/**
 * Copy of the Fusion client surfaces.
 *
 * English and Chinese dictionaries share one namespace (`fusion`). The client
 * locale service resolves the active language and falls back through the
 * native chain, so no component hardcodes user-visible English. Internal
 * control terms (epoch, state version, effect journal) are deliberately absent:
 * they are diagnostics, not product copy.
 *
 * @module @dsh-fusion-preset/client/locales
 */

/** Locale namespace owned by this plugin. */
export const FUSION_NS = 'fusion'

/** Every user-visible string of the Fusion client surfaces. */
export interface FusionStrings {
  /** Name of the mode. */
  modeLabel: string
  /** Hero chip hint: the run mode applies to a new session and is fixed after its first turn. */
  heroSeatHint: string
  /** Menu-row fallback when a preset ships no description. */
  heroNoDescription: string
  /** Lead role label. */
  leadLabel: string
  /** Sidekick role label. */
  sidekickLabel: string
  /** Panel heading. */
  panelTitle: string
  /** Unknown fallback. */
  unknown: string
  /** Command failed prefix. */
  commandFailed: string

  /** No collaboration is running. */
  statusIdle: string
  /** The Lead is executing. */
  statusLeadActive: string
  /** The Sidekick is executing. */
  statusSidekickActive: string
  /** A Sidekick approval waits for the user. */
  statusWaitingApproval: string
  /** A handoff is waiting for its safety boundary. */
  statusHandoffPending: string
  /** The Sidekick finished and the Lead must accept. */
  statusWaitingAcceptance: string
  /** The user task remains open but no role is currently executing. */
  statusTaskPending: string
  /** The user task completed authoritatively. */
  statusTaskCompleted: string
  /** The domain is paused. */
  statusPaused: string
  /** A cancellation is converging. */
  statusInterrupting: string
  /** The domain was stopped permanently. */
  statusStopped: string
  /** The outcome is uncertain and needs review. */
  statusUncertain: string
  /** Role activity: running. */
  statusRunning: string
  /** Role activity: idle. */
  statusEnded: string
  /** Role activity: unknown. */
  statusUnknown: string
  /** The native workspace holds this Session in its archive set. */
  archivedNotice: string
  /** Connection is not live; the view is a snapshot. */
  offlineNotice: string
  /** The transport reconnected and the Session projection is being confirmed. */
  syncingNotice: string
  /** Heading for an older queued occurrence blocking task admission. */
  queueWaitingTitle: string
  /** Explains that queue order is preserved while an older occurrence waits. */
  queueWaitingBody: string

  /** Sidekick pane title. */
  sidekickPaneTitle: string
  /** Read-only composer notice. */
  readOnlyNotice: string
  /** Read-only composer hint. */
  readOnlyHint: string
  /** History menu label. */
  history: string
  /** Return to the current Sidekick. */
  returnToCurrent: string
  /** Shown while a historical Sidekick is displayed. */
  viewingHistory: string
  /** No historical Sidekick exists yet. */
  noHistory: string
  /** A historical Sidekick Session is read-only. */
  historyReadOnly: string
  /** Sidekick lifecycle labels. */
  sidekickLive: string
  /** Sidekick is retained for a same-batch resume. */
  sidekickRetained: string
  /** Sidekick ended. */
  sidekickEnded: string
  /** Batch attribution label. */
  batchLabel: string

  /** Approval heading. */
  approvalTitle: string
  /** Operation facts label. */
  operationLabel: string
  /** Shown when the native request exposes no operation facts. */
  operationUnavailable: string
  /** Shown when the operation facts are incomplete and only Deny or Stop is permitted. */
  operationIncomplete: string
  /** The asker's explanation label. */
  reasonLabel: string
  /** Shown when the native callback is gone and the approval is audit-only. */
  approvalNotDecidable: string
  /** Allow-once action. */
  allowOnce: string
  /** Deny action. */
  deny: string
  /** Approval queue note. */
  approvalQueue: string

  /** Recovery heading. */
  recoveryTitle: string
  /** Recovery confirm action. */
  confirmRecovery: string
  /** Explains that the user must submit the version they observed. */
  recoveryHint: string

  /** Stop action. */
  stop: string
  /** Stop the entire Fusion collaboration. */
  stopFusion: string
  stopFusionHint: string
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
  /** Deployment default submenu label. */
  deploymentDefaults: string
  /** Set the deployment default of one role. */
  setDefaultRole: string
  /** Reset this Session's routing to the deployment defaults. */
  resetSessionRouting: string
  /** Effort label. */
  effortLabel: string
  /** Default effort option. */
  defaultEffort: string
  /** No control action is available in this state. */
  noLegalAction: string
  /** No Sidekick yet. */
  noSidekick: string

  /** Global Plan heading. */
  plan: string
  /** Plan counter, for example "3/5 tasks completed". */
  planCompleted: string
  /** Expanded plan task list heading. */
  planTasks: string
  /** Plan task statuses. */
  planPending: string
  planRunning: string
  planImplemented: string
  planAccepted: string
  planBlocked: string
  planCancelled: string
  planSuperseded: string
  /** All tasks are accepted but the global acceptance is still pending. */
  planAwaitingGlobal: string

  /** Statistics heading. */
  stats: string
  /** Overview tab label. */
  statsOverview: string
  /** Overall statistics row. */
  statsOverall: string
  /** Per-role statistics row. */
  statsByRole: string
  /** Turns label. */
  turns: string
  /** Tool steps label. */
  steps: string
  /** Tokens label. */
  tokens: string
  /** Cache hit label. */
  cacheHit: string
  /** Generation rate label. */
  rate: string
  /** A statistic the native data cannot provide. */
  unavailable: string
  /** Model an actual request used. */
  modelInUse: string
  /** Activity and performance section of a role dialog. */
  statsActivityPerformance: string
  /** Token usage section of a role dialog. */
  statsTokenUsage: string
  /** Return from a role dialog to the Fusion summary. */
  statsBack: string
  /** Model execution time. */
  statsLlmTime: string
  /** Tool execution time. */
  statsToolTime: string
  /** Average first-token latency. */
  statsTtft: string
  /** Uncached input tokens. */
  statsInput: string
  /** Cache read tokens. */
  statsCacheRead: string
  /** Cache write tokens. */
  statsCacheWrite: string
  /** Output tokens. */
  statsOutput: string
  /** Total billed tokens. */
  statsTotal: string
  /** Millisecond unit for performance readings. */
  statsMs: string
  /** Second unit for performance readings. */
  statsSeconds: string
  /** Minute unit for performance readings. */
  statsMinutes: string
  /** Current Lead Session scope. */
  statsLeadScope: string
  /** All historical Sidekick identity scope. */
  statsSidekickScope: string
  /** Context occupancy label. */
  contextUsed: string
  /** System-prompt context bucket. */
  contextSystem: string
  /** Tool-schema context bucket. */
  contextTools: string
  /** Conversation context bucket. */
  contextMessages: string

  /** Model menu role headings and effort labels. */
  leadEffort: string
  sidekickEffort: string
  /** Sidekick rows inside the native Model Selector. */
  sidekickModelLabel: string
  sidekickEffortLabel: string
  sidekickResetLabel: string
  sidekickMenuUnset: string
  sidekickMenuLoading: string
  sidekickMenuCatalogFailed: string
  sidekickMenuLocked: string
  sidekickMenuArchived: string
  /** Settings page copy. */
  settingsUnavailable: string
  settingsReadOnly: string
  settingsSave: string
  settingsSaving: string
  settingsSaveFailed: string
  settingsResetField: string
  settingsDefaultsTitle: string
  settingsDefaultsHint: string
  settingsLoading: string
  settingsCatalogFailed: string
  settingsInvalid: string
  settingsProvider: string
  settingsModel: string
  settingsEffort: string
  settingsUnavailableModel: string
  settingsUnset: string
  settingsInterfaceTitle: string
  settingsAutoOpen: string
  settingsAutoOpenHint: string
  settingsAboutTitle: string
  settingsVersion: string
  settingsDshSupport: string
  /** Statistics coverage notice. */
  statsPartial: string
  statsSessions: string
  /** Scope caption atop the statistics dialog; `{count}` is the Sidekick session count. */
  statsScopeNote: string
  /** Exact Fusion pill label; `{count}` is the Sidekick count. */
  statsPill: string
  /** Recovery observation copy. */
  recoveryObserved: string
  recoveryStale: string
  recoveryRefresh: string
  /** Handoff card headings per kind. */
  handoffDelegate: string
  handoffEscalate: string
  handoffReturn: string
  handoffRework: string
  handoffComplete: string
  handoffInterrupt: string
  handoffForced: string
  /** Handoff delivery states. */
  handoffPrepared: string
  handoffCommitted: string
  handoffDelivered: string
  handoffRejected: string
  handoffCancelled: string
  handoffUncertain: string
  /** Fallback handoff heading. */
  handoffOther: string
}

/** English dictionary. */
export const en: FusionStrings = {
  modeLabel: 'Fusion',
  heroSeatHint: "Choose this new session's run mode; it is fixed once the first turn starts",
  heroNoDescription: 'No description',
  leadLabel: 'Lead',
  sidekickLabel: 'Sidekick',
  panelTitle: 'Fusion',
  unknown: 'unknown',
  commandFailed: 'The control command failed',
  statusIdle: 'Idle',
  statusLeadActive: 'Lead is working',
  statusSidekickActive: 'Sidekick is working',
  statusWaitingApproval: 'Waiting for your approval',
  statusHandoffPending: 'Handing over',
  statusWaitingAcceptance: 'Waiting for the Lead review',
  statusTaskPending: 'Task awaiting continuation',
  statusTaskCompleted: 'Task completed',
  statusPaused: 'Paused',
  statusInterrupting: 'Stopping',
  statusStopped: 'Stopped',
  statusUncertain: 'Needs review',
  statusRunning: 'running',
  statusEnded: 'ended',
  statusUnknown: 'unknown',
  archivedNotice: 'This conversation is archived — restore it, then resume the collaboration to continue.',
  offlineNotice: 'Disconnected — showing the last known state; decisions are disabled until the connection returns.',
  syncingNotice: 'Reconnected — confirming the authoritative state before any decision is offered.',
  queueWaitingTitle: 'Queued input is waiting',
  queueWaitingBody: 'An earlier message is ahead of the admitted input. Queue order is preserved; no message will be released automatically.',

  sidekickPaneTitle: 'Fusion Sidekick',
  readOnlyNotice: 'Fusion Sidekick — read-only',
  readOnlyHint: 'Direct prompts are refused. Use the Lead to correct or continue the work.',
  history: 'History',
  returnToCurrent: 'Back to current',
  viewingHistory: 'Reading a historical Sidekick',
  noHistory: 'No earlier Sidekick',
  historyReadOnly: 'Historical Sidekick — read-only',
  sidekickLive: 'live',
  sidekickRetained: 'retained',
  sidekickEnded: 'ended',
  batchLabel: 'Batch',
  approvalTitle: 'Approval required',
  operationLabel: 'Operation',
  operationUnavailable: 'The native request did not expose operation facts; it is refused rather than shown as informed consent.',
  operationIncomplete: 'The complete operation is not displayed. You can deny this request or stop the collaboration.',
  reasonLabel: 'Model-provided reason',
  approvalNotDecidable: 'This occurrence has no live native callback and cannot be decided.',
  allowOnce: 'Allow once',
  deny: 'Deny',
  approvalQueue: 'Pending approvals',
  recoveryTitle: 'Recovery review',
  confirmRecovery: 'Confirm',
  recoveryHint: 'This confirms the case exactly as you observed it. If the collaboration state changes first, the confirmation is refused and you must review the refreshed state.',
  stop: 'Stop',
  stopFusion: 'Stop Fusion',
  stopFusionHint: 'Stop the entire Fusion collaboration, including the Lead and Sidekick.',
  pause: 'Pause',
  resume: 'Resume',
  showSidekick: 'Show Sidekick',
  hideSidekick: 'Hide Sidekick',
  model: 'Model',
  leadModel: 'Lead',
  sidekickModel: 'Sidekick',
  deploymentDefaults: 'Deployment defaults',
  setDefaultRole: 'Set deployment default',
  resetSessionRouting: 'Reset this session\'s Sidekick to the deployment default',
  effortLabel: 'Effort',
  defaultEffort: 'Default',
  noLegalAction: 'No control action is available in this state',
  noSidekick: 'No Sidekick yet',
  plan: 'Tasks',
  planCompleted: 'tasks completed',
  planTasks: 'Tasks',
  planPending: 'pending',
  planRunning: 'in progress',
  planImplemented: 'implemented',
  planAccepted: 'accepted',
  planBlocked: 'blocked',
  planCancelled: 'cancelled',
  planSuperseded: 'superseded',
  planAwaitingGlobal: 'All tasks are accepted; the overall acceptance is still pending',
  stats: 'Statistics',
  statsOverview: 'Overview',
  statsOverall: 'Fusion overall',
  statsByRole: 'By role',
  turns: 'turns',
  steps: 'steps',
  tokens: 'tokens',
  cacheHit: 'cache hit',
  rate: 'tok/s',
  unavailable: 'unavailable',
  modelInUse: 'model',
  statsActivityPerformance: 'Activity & performance',
  statsTokenUsage: 'Token usage',
  statsBack: 'Back to Fusion',
  statsLlmTime: 'LLM time',
  statsToolTime: 'Tool time',
  statsTtft: 'Avg. first token',
  statsInput: 'Input',
  statsCacheRead: 'Cache read',
  statsCacheWrite: 'Cache write',
  statsOutput: 'Output',
  statsTotal: 'Total',
  statsMs: 'ms',
  statsSeconds: 's',
  statsMinutes: 'm',
  statsLeadScope: 'Current Lead Session only.',
  statsSidekickScope: 'All legal historical Sidekick identities; independent of Workbench selection.',
  contextUsed: 'context used',
  contextSystem: 'System prompt',
  contextTools: 'Tools',
  contextMessages: 'Conversation',
  leadEffort: 'Lead effort',
  sidekickEffort: 'Sidekick effort',
  sidekickModelLabel: 'Sidekick model',
  sidekickEffortLabel: 'Sidekick effort',
  sidekickResetLabel: 'Reset sidekick',
  sidekickMenuUnset: 'Not configured',
  sidekickMenuLoading: 'Loading the native model catalog…',
  sidekickMenuCatalogFailed: 'The native model catalog is unavailable.',
  sidekickMenuLocked: 'Wait for the current selection to settle.',
  sidekickMenuArchived: 'This session is archived.',

  settingsUnavailable: 'The Fusion settings are not served by this deployment.',
  settingsReadOnly: 'This deployment stores settings read-only.',
  settingsSave: 'Save',
  settingsSaving: 'Saving…',
  settingsSaveFailed: 'The host did not accept the change. Your edits are kept.',
  settingsResetField: 'Reset',
  settingsDefaultsTitle: 'Default model configuration',
  settingsDefaultsHint: 'The Lead default only initializes a genuinely new Fusion session that has no native model selection; after that the native model selector owns the Lead. The Sidekick default is frozen for the session and can be copied again with Sidekick Reset.',
  settingsLoading: 'Loading the native model catalog…',
  settingsCatalogFailed: 'The native model catalog is unavailable, so the defaults cannot be edited right now.',
  settingsInvalid: 'One of the selected values is not offered by the native model catalog.',
  settingsProvider: 'Provider',
  settingsModel: 'Model',
  settingsEffort: 'Reasoning effort',
  settingsUnavailableModel: 'No longer offered by this deployment',
  settingsUnset: 'Not configured',
  settingsInterfaceTitle: 'Interface preferences',
  settingsAutoOpen: 'Open the Sidekick workbench automatically',
  settingsAutoOpenHint: 'Applies the first time a Sidekick is created. A session you closed yourself stays closed.',
  settingsAboutTitle: 'About',
  settingsVersion: 'Plugin version',
  settingsDshSupport: 'Supported DSH release',
  statsPartial: 'partial coverage',
  statsSessions: 'sessions',
  statsScopeNote: 'Folds this Lead and all {count} Sidekick sessions. The native Activity and Usage pills show this Lead only.',
  statsPill: 'Fusion - {count} Sidekicks',
  recoveryObserved: 'You observed this case at state version',
  recoveryStale: 'The collaboration state changed after you observed this case. Review the refreshed state and confirm again.',
  recoveryRefresh: 'Review refreshed state',
  handoffDelegate: 'Delegated to the Sidekick',
  handoffEscalate: 'Sidekick requested a decision',
  handoffReturn: 'Sidekick continues the batch',
  handoffRework: 'Returned to the Sidekick for rework',
  handoffComplete: 'Sidekick completed',
  handoffInterrupt: 'Execution interrupted',
  handoffForced: 'Runtime handoff after an abnormal end',
  handoffPrepared: 'preparing',
  handoffCommitted: 'committed',
  handoffDelivered: 'delivered',
  handoffRejected: 'rejected',
  handoffCancelled: 'cancelled',
  handoffUncertain: 'outcome unknown',
  handoffOther: 'Collaboration event',
}

/** Chinese dictionary. */
export const zh: FusionStrings = {
  modeLabel: '融合',
  heroSeatHint: '选择新会话的运行模式；首轮开始后固定',
  heroNoDescription: '无说明',
  leadLabel: '主导智能体',
  sidekickLabel: '协作智能体',
  panelTitle: '融合',
  unknown: '未知',
  commandFailed: '控制命令失败',
  statusIdle: '空闲',
  statusLeadActive: '主导智能体执行中',
  statusSidekickActive: '协作智能体执行中',
  statusWaitingApproval: '等待你的审批',
  statusHandoffPending: '正在交接',
  statusWaitingAcceptance: '等待主导智能体验收',
  statusTaskPending: '任务尚未结束，等待继续',
  statusTaskCompleted: '任务已完成',
  statusPaused: '已暂停',
  statusInterrupting: '正在中断',
  statusStopped: '已停止',
  statusUncertain: '需要核验',
  statusRunning: '执行中',
  statusEnded: '已结束',
  statusUnknown: '未知',
  archivedNotice: '该会话已归档 — 请先恢复会话，再恢复协作以继续。',
  offlineNotice: '连接已断开 — 当前显示上次已知状态；连接恢复前不提供决议操作。',
  syncingNotice: '已重新连接 — 正在确认权威状态，确认前不提供决议操作。',
  queueWaitingTitle: '排队输入等待中',
  queueWaitingBody: '较早的消息排在后进入的输入之前。系统保留队列顺序，不会自动放行任何消息。',

  sidekickPaneTitle: '融合协作智能体',
  readOnlyNotice: '融合协作智能体 — 只读',
  readOnlyHint: '不接受直接输入。请通过主导智能体纠正或继续工作。',
  history: '历史',
  returnToCurrent: '返回当前',
  viewingHistory: '正在查看历史协作智能体',
  noHistory: '没有更早的协作智能体',
  historyReadOnly: '历史协作智能体 — 只读',
  sidekickLive: '进行中',
  sidekickRetained: '已保留',
  sidekickEnded: '已结束',
  batchLabel: '批次',
  approvalTitle: '需要审批',
  operationLabel: '实际操作',
  operationUnavailable: '原生请求未提供实际操作事实；系统会拒绝该请求，而不是把它展示为知情授权。',
  operationIncomplete: '未展示完整操作。你可以拒绝此请求或停止协作。',
  reasonLabel: '模型提供的理由',
  approvalNotDecidable: '该请求已没有可结算的原生回调，不能决议。',
  allowOnce: '允许一次',
  deny: '拒绝',
  approvalQueue: '待处理审批',
  recoveryTitle: '恢复确认',
  confirmRecovery: '确认',
  recoveryHint: '该确认只作用于你观察到的这个恢复项。若状态先发生变化，确认会被拒绝，需要查看刷新后的状态再确认。',
  stop: '停止',
  stopFusion: '停止 Fusion 协作',
  stopFusionHint: '停止整个 Fusion 协作，包括 Lead 与 Sidekick。',
  pause: '暂停',
  resume: '恢复',
  showSidekick: '显示协作智能体',
  hideSidekick: '隐藏协作智能体',
  model: '模型',
  leadModel: '主导',
  sidekickModel: '协作',
  deploymentDefaults: '部署默认值',
  setDefaultRole: '设为部署默认',
  resetSessionRouting: '将本会话协作智能体重置为部署默认值',
  effortLabel: '推理强度',
  defaultEffort: '默认',
  noLegalAction: '当前状态没有可用的控制操作',
  noSidekick: '尚无协作智能体',
  plan: '任务',
  planCompleted: '项已完成',
  planTasks: '任务列表',
  planPending: '待开始',
  planRunning: '进行中',
  planImplemented: '已实现',
  planAccepted: '已验收',
  planBlocked: '被阻塞',
  planCancelled: '已取消',
  planSuperseded: '已被替代',
  planAwaitingGlobal: '所有任务已验收，整体验收仍待完成',
  stats: '统计',
  statsOverview: '概览',
  statsOverall: 'Fusion 整体',
  statsByRole: '分角色',
  turns: '轮',
  steps: '步',
  tokens: 'Token',
  cacheHit: '缓存命中',
  rate: 'tok/s',
  unavailable: '不可用',
  modelInUse: '模型',
  statsActivityPerformance: '活动与性能',
  statsTokenUsage: 'Token 用量',
  statsBack: '返回 Fusion 汇总',
  statsLlmTime: '模型耗时',
  statsToolTime: '工具耗时',
  statsTtft: '平均首 Token 延迟',
  statsInput: '输入',
  statsCacheRead: '缓存读取',
  statsCacheWrite: '缓存写入',
  statsOutput: '输出',
  statsTotal: '总计',
  statsMs: '毫秒',
  statsSeconds: '秒',
  statsMinutes: '分',
  statsLeadScope: '仅当前 Lead 会话。',
  statsSidekickScope: '覆盖全部合法历史 Sidekick 身份，不随工作台选择变化。',
  contextUsed: '上下文已用',
  contextSystem: '系统提示',
  contextTools: '工具',
  contextMessages: '对话',
  leadEffort: '主导推理强度',
  sidekickEffort: '协作推理强度',
  sidekickModelLabel: '协作模型',
  sidekickEffortLabel: '协作推理强度',
  sidekickResetLabel: '重置协作模型',
  sidekickMenuUnset: '未配置',
  sidekickMenuLoading: '正在读取原生模型目录…',
  sidekickMenuCatalogFailed: '原生模型目录不可用。',
  sidekickMenuLocked: '请等待当前选择完成后重试。',
  sidekickMenuArchived: '该会话已归档。',

  settingsUnavailable: '当前部署没有提供融合设置。',
  settingsReadOnly: '当前部署以只读方式保存设置。',
  settingsSave: '保存',
  settingsSaving: '正在保存…',
  settingsSaveFailed: '宿主未接受该修改，你的编辑已保留。',
  settingsResetField: '恢复',
  settingsDefaultsTitle: '默认模型配置',
  settingsDefaultsHint: '主导默认值只用于初始化没有原生模型选择的新融合会话；之后主导由原生模型选择器管理。协作默认值会随会话冻结，并可通过协作重置再次复制。',
  settingsLoading: '正在读取原生模型目录…',
  settingsCatalogFailed: '原生模型目录不可用，暂时无法编辑默认值。',
  settingsInvalid: '所选值不在原生模型目录中。',
  settingsProvider: '提供方',
  settingsModel: '模型',
  settingsEffort: '推理强度',
  settingsUnavailableModel: '当前部署已不再提供',
  settingsUnset: '未配置',
  settingsInterfaceTitle: '界面偏好',
  settingsAutoOpen: '自动打开协作工作台',
  settingsAutoOpenHint: '仅在首次创建协作智能体时生效；你手动关闭过的会话保持关闭。',
  settingsAboutTitle: '关于',
  settingsVersion: '插件版本',
  settingsDshSupport: '支持的 DSH 版本',
  statsPartial: '部分覆盖',
  statsSessions: '会话',
  statsScopeNote: '汇总当前 Lead 与全部 {count} 个 Sidekick 会话；原生 Activity 与 Usage 仅展示当前 Lead。',
  statsPill: 'Fusion - {count}个Sidekick',
  recoveryObserved: '你观察到的状态版本为',
  recoveryStale: '该恢复项在你观察后状态已变化。请查看刷新后的状态并重新确认。',
  recoveryRefresh: '查看刷新后的状态',
  handoffDelegate: '已委派给协作智能体',
  handoffEscalate: '协作智能体请求决策',
  handoffReturn: '协作智能体继续执行',
  handoffRework: '已交回协作智能体返工',
  handoffComplete: '协作智能体已完成',
  handoffInterrupt: '当前执行已中断',
  handoffForced: '异常结束后由运行时交接',
  handoffPrepared: '准备中',
  handoffCommitted: '已提交',
  handoffDelivered: '已交付',
  handoffRejected: '已拒绝',
  handoffCancelled: '已取消',
  handoffUncertain: '结果未知',
  handoffOther: '协作事件',
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Fusion client copy. */
    fusion: keyof FusionStrings
  }
}
