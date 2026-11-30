/**
 * Copy of the Fusion client surfaces.
 *
 * English and Chinese dictionaries share one namespace (`fusion`). The client
 * locale service resolves the active language and falls back through the
 * native chain, so no component hardcodes user-visible English. Internal
 * control terms (epoch, state version, effect journal) are deliberately absent:
 * they are diagnostics, not product copy.
 *
 * @module @dsh-fusion-mode/client/locales
 */

/** Locale namespace owned by this plugin. */
export const FUSION_NS = 'fusion'

/** Every user-visible string of the Fusion client surfaces. */
export interface FusionStrings {
  /** Name of the mode. */
  modeLabel: string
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
  /** Connection is not live; the view is a snapshot. */
  offlineNotice: string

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
  /** Recovery version input label. */
  recoveryVersionLabel: string
  /** Recovery confirm action. */
  confirmRecovery: string
  /** Explains that the user must submit the version they observed. */
  recoveryHint: string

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
  /** A complete handoff waits for the Lead acceptance. */
  handoffAwaitingAcceptance: string
  /** Fallback handoff heading. */
  handoffOther: string
}

/** English dictionary. */
export const en: FusionStrings = {
  modeLabel: 'Fusion',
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
  statusPaused: 'Paused',
  statusInterrupting: 'Stopping',
  statusStopped: 'Stopped',
  statusUncertain: 'Needs review',
  statusRunning: 'running',
  statusEnded: 'ended',
  statusUnknown: 'unknown',
  offlineNotice: 'Disconnected — showing the last known state; decisions are disabled until the connection returns.',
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
  reasonLabel: 'Model-provided reason',
  approvalNotDecidable: 'This occurrence has no live native callback and cannot be decided.',
  allowOnce: 'Allow once',
  deny: 'Deny',
  approvalQueue: 'Pending approvals',
  recoveryTitle: 'Recovery review',
  recoveryVersionLabel: 'Observed state version',
  confirmRecovery: 'Confirm',
  recoveryHint: 'Enter the state version shown with this case when you observed it. A stale version is refused.',
  stop: 'Stop',
  pause: 'Pause',
  resume: 'Resume',
  showSidekick: 'Show Sidekick',
  hideSidekick: 'Hide Sidekick',
  model: 'Model',
  leadModel: 'Lead',
  sidekickModel: 'Sidekick',
  deploymentDefaults: 'Deployment defaults',
  setDefaultRole: 'Set deployment default',
  resetSessionRouting: 'Reset this session to the deployment defaults',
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
  statsOverall: 'Overall',
  statsByRole: 'By role',
  turns: 'turns',
  steps: 'steps',
  tokens: 'tokens',
  cacheHit: 'cache hit',
  rate: 'tok/s',
  unavailable: 'unavailable',
  modelInUse: 'model',
  handoffDelegate: 'Delegated to the Sidekick',
  handoffEscalate: 'Sidekick asked the Lead to decide',
  handoffReturn: 'Sidekick continues the batch',
  handoffRework: 'Returned to the Sidekick for rework',
  handoffComplete: 'Sidekick delivered its work',
  handoffInterrupt: 'Execution interrupted',
  handoffForced: 'Runtime handoff after an abnormal end',
  handoffPrepared: 'preparing',
  handoffCommitted: 'committed',
  handoffDelivered: 'delivered',
  handoffRejected: 'rejected',
  handoffCancelled: 'cancelled',
  handoffUncertain: 'outcome unknown',
  handoffAwaitingAcceptance: 'the Sidekick reported completion — acceptance is a separate Lead decision',
  handoffOther: 'Collaboration event',
}

/** Chinese dictionary. */
export const zh: FusionStrings = {
  modeLabel: '融合',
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
  statusPaused: '已暂停',
  statusInterrupting: '正在中断',
  statusStopped: '已停止',
  statusUncertain: '需要核验',
  statusRunning: '执行中',
  statusEnded: '已结束',
  statusUnknown: '未知',
  offlineNotice: '连接已断开 — 当前显示上次已知状态；连接恢复前不提供决议操作。',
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
  reasonLabel: '模型提供的理由',
  approvalNotDecidable: '该请求已没有可结算的原生回调，不能决议。',
  allowOnce: '允许一次',
  deny: '拒绝',
  approvalQueue: '待处理审批',
  recoveryTitle: '恢复确认',
  recoveryVersionLabel: '你观察到的状态版本',
  confirmRecovery: '确认',
  recoveryHint: '请填写你看到该恢复项时的状态版本；陈旧版本会被拒绝。',
  stop: '停止',
  pause: '暂停',
  resume: '恢复',
  showSidekick: '显示协作智能体',
  hideSidekick: '隐藏协作智能体',
  model: '模型',
  leadModel: '主导',
  sidekickModel: '协作',
  deploymentDefaults: '部署默认值',
  setDefaultRole: '设为部署默认',
  resetSessionRouting: '将本会话重置为部署默认值',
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
  statsOverall: '整体',
  statsByRole: '分角色',
  turns: '轮',
  steps: '步',
  tokens: 'Token',
  cacheHit: '缓存命中',
  rate: 'tok/s',
  unavailable: '不可用',
  modelInUse: '模型',
  handoffDelegate: '已委派给协作智能体',
  handoffEscalate: '协作智能体请求主导决策',
  handoffReturn: '协作智能体继续执行',
  handoffRework: '已交回协作智能体返工',
  handoffComplete: '协作智能体已交接执行结果',
  handoffInterrupt: '当前执行已中断',
  handoffForced: '异常结束后由运行时交接',
  handoffPrepared: '准备中',
  handoffCommitted: '已提交',
  handoffDelivered: '已交付',
  handoffRejected: '已拒绝',
  handoffCancelled: '已取消',
  handoffUncertain: '结果未知',
  handoffAwaitingAcceptance: '协作智能体已报告完成 — 验收由主导智能体独立决定',
  handoffOther: '协作事件',
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Fusion client copy. */
    fusion: keyof FusionStrings
  }
}
