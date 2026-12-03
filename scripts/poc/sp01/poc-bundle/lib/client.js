/**
 * Browser face of the isolated SP-01 PoC bundle (test infrastructure only).
 *
 * This module is served to a real DSH 0.2.2-rc.5 Web client because the profile
 * mounts the package at its bare name and the package declares dsh.client. It
 * registers three entries into the native model menu options slot
 * (conversation.input.model.options) that render only for a Fusion Session,
 * and a Fusion-owned secondary panel that reuses the native model catalog.
 * Selections are submitted through the production /fusion route trusted
 * command, so the PoC exercises the real Host routing authority and never a
 * second configuration store.
 *
 * Every registration rides the caller fiber's effect: removing the profile
 * bundle live unloads the entries, the panel and the diagnostics face.
 *
 * @module dsh-fusion-sp01-poc/client
 */
window.__ModuleLoader__.load({
  id: 'dsh-fusion-sp01-poc',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')
    var primitives = require('@deepseek-ai/dsh-client-ui-primitives')
    var h = React.createElement
    var NS = 'sp01'
    var inject = ['slots', 'locale', 'sessions', 'remote', 'remote.commands', 'modelDirectories']

    var ZH = {
      lead: '融合 · 主导模型',
      sidekick: '融合 · 协作模型',
      reset: '融合 · 重置会话模型配置',
      panelLead: '主导模型',
      panelSidekick: '协作模型',
      unavailable: '未配置',
      effort: '推理等级',
      defaultEffort: '默认',
      close: '关闭',
      search: '搜索模型…',
      loading: '正在加载模型目录…',
      noModels: '没有匹配的模型。',
      failed: '操作失败',
      resetDone: '会话模型配置已重置',
    }
    var EN = {
      lead: 'Fusion · Lead model',
      sidekick: 'Fusion · Sidekick model',
      reset: 'Fusion · Reset session model configuration',
      panelLead: 'Lead model',
      panelSidekick: 'Sidekick model',
      unavailable: 'not configured',
      effort: 'Reasoning effort',
      defaultEffort: 'Default',
      close: 'Close',
      search: 'Search models…',
      loading: 'Loading the model catalog…',
      noModels: 'No matching model.',
      failed: 'Operation failed',
      resetDone: 'Session model configuration reset',
    }

    var ROW_LABEL = { flex: '0 0 auto', whiteSpace: 'nowrap' }
    var ROW_VALUE = {
      flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
      whiteSpace: 'nowrap', textAlign: 'right', color: 'var(--dsw-alias-label-tertiary)',
    }
    var ROW_CHEVRON = { flex: '0 0 auto', width: '12px', color: 'var(--dsw-alias-menu-icon)', textAlign: 'center' }
    var OPTION_ROW = {
      boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '6px',
      width: 'auto', minWidth: '100%', height: '34px', padding: '0 8px', border: 'none',
      borderRadius: 'var(--dsw-radius-md)', background: 'transparent',
      color: 'var(--dsw-alias-label-primary)', fontSize: '13px', lineHeight: '20px',
      textAlign: 'left', cursor: 'pointer', outline: 'none',
    }
    var PANEL = {
      boxSizing: 'border-box', position: 'fixed', zIndex: 1200, display: 'flex',
      flexDirection: 'column', width: 'min(420px, calc(100vw - 24px))',
      maxHeight: 'min(440px, calc(100dvh - 96px))', padding: '4px',
      color: 'var(--dsw-alias-label-primary)',
    }
    var PANEL_HEADER = { display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 8px 4px' }
    var PANEL_TITLE = { flex: '0 0 auto', fontSize: '12px', fontWeight: 600 }
    var PANEL_ROUTE = {
      flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
      whiteSpace: 'nowrap', textAlign: 'right', fontSize: '11px',
      color: 'var(--dsw-alias-label-tertiary)',
    }
    var PANEL_CLOSE = {
      flex: '0 0 auto', width: '22px', height: '22px', padding: 0, border: 'none',
      borderRadius: '50%', background: 'transparent', color: 'var(--dsw-alias-label-secondary)',
      fontSize: '14px', lineHeight: '22px', cursor: 'pointer',
    }
    var PANEL_BODY = { display: 'flex', flexDirection: 'column', minHeight: 0, overflowY: 'auto' }
    var PANEL_SEARCH = {
      boxSizing: 'border-box', margin: '2px 0 4px', padding: '5px 7px', border: '0 solid transparent',
      borderRadius: 'var(--dsw-radius-md)', background: 'transparent',
      color: 'var(--dsw-alias-label-primary)', fontSize: '12px', outline: 'none',
    }
    var GROUP_LABEL = {
      padding: '6px 8px 2px', fontSize: '11px', lineHeight: '16px',
      color: 'var(--dsw-alias-label-tertiary)',
    }
    var MODEL_ROW = {
      display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
      minHeight: '34px', padding: '5px 7px', border: 'none',
      borderRadius: 'var(--dsw-radius-md)', background: 'transparent',
      color: 'inherit', textAlign: 'left', cursor: 'pointer', fontSize: '13px',
      lineHeight: '18px', outline: 'none',
    }
    var MODEL_ROW_SELECTED = { background: 'var(--dsw-alias-interactive-bg-hover)' }
    var MODEL_NAME = { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
    var CHECK = { flex: '0 0 14px', textAlign: 'center', color: 'var(--dsw-alias-label-primary)' }
    var STATUS = { padding: '8px', fontSize: '12px', lineHeight: '18px', color: 'var(--dsw-alias-label-tertiary)' }
    var ERROR = {
      margin: '3px 0', padding: '6px 7px', borderRadius: 'var(--dsw-radius-md)',
      background: 'var(--dsw-alias-interactive-bg-hover-danger)',
      color: 'var(--dsw-alias-state-error-primary)', fontSize: '11px', lineHeight: '16px',
    }
    var OK = {
      margin: '3px 0', padding: '6px 7px', borderRadius: 'var(--dsw-radius-md)',
      background: 'var(--dsw-alias-interactive-bg-hover)',
      color: 'var(--dsw-alias-label-secondary)', fontSize: '11px', lineHeight: '16px',
    }

    /**
     * Read one role's configured route as menu copy.
     * @param route - the Fusion projection routing entry, or null.
     * @param t - localized dictionary.
     * @returns the label shown in the row or panel header.
     */
    function routeLabel(route, t) {
      if (route === null || route === undefined) return t('unavailable')
      var label = (route.provider === undefined ? '' : route.provider + '/') + route.model
      return route.reasoningEffort === undefined ? label : label + ' · ' + route.reasoningEffort
    }

    /**
     * Register the isolated SP-01 PoC against one real DSH Web client.
     * @param ctx - client Context.
     */
    function apply(ctx) {
      ctx.effect(function () { return ctx.locale.register(NS, { zh: ZH, en: EN }) }, 'sp01:locale')
      var t = ctx.locale.bind(NS)
      var sessions = ctx.get('sessions')
      var directories = ctx.get('modelDirectories')

      var state = { open: null, view: null, catalog: null, status: 'idle', error: null, lastResult: null }
      var listeners = new Set()
      var fusionUnsubscribe = null
      var panelOpen = false

      function set(patch) {
        state = Object.assign({}, state, patch)
        for (var listener of Array.from(listeners)) listener()
      }
      function subscribe(listener) {
        listeners.add(listener)
        return function () { listeners.delete(listener) }
      }
      function getSnapshot() { return state }

      var diagnostics = {
        version: 'sp01-poc/1',
        observations: [],
        note: function (name, data) {
          diagnostics.observations.push({ name: name, at: Date.now(), data: data })
        },
        composition: function () {
          try { return ctx.slots.snapshot('conversation.input.model') } catch (error) { return { error: String(error) } }
        },
        optionsOccupants: function () {
          try {
            return ctx.slots.entries('conversation.input.model.options').map(function (entry) {
              return {
                id: entry.options.id === undefined ? null : entry.options.id,
                priority: entry.options.priority === undefined ? 0 : entry.options.priority,
                registrant: entry.registrant === undefined ? null : entry.registrant,
              }
            })
          } catch (error) { return { error: String(error) } }
        },
        panelState: function () {
          return {
            open: state.open === null ? null : { role: state.open.role, sessionId: state.open.sessionId },
            status: state.status,
            catalogGroups: state.catalog === null ? 0 : state.catalog.groups.length,
            catalogModels: state.catalog === null ? 0 : state.catalog.groups.reduce(function (sum, group) { return sum + group.models.length }, 0),
            routing: state.view === null || state.view.routing === undefined ? null : state.view.routing,
            lastResult: state.lastResult,
          }
        },
        fusionView: function (sessionId) { return readFusion(sessionId) },
        projectionProbe: function () {
          try {
            var list = sessions.list.getSnapshot()
            var ids = Array.isArray(list.ids) ? list.ids : []
            return ids.slice(0, 5).map(function (id) {
              var binding = sessions.binding(id)
              var face = binding === undefined ? undefined : binding.session.projections.faceOf('fusion')
              var value = face === undefined ? undefined : face.getSnapshot()
              return {
                id: String(id),
                binding: binding !== undefined,
                value: value === undefined ? 'undefined' : value === null ? 'null' : value.present,
                keys: value === undefined || value === null ? null : Object.keys(value),
              }
            })
          } catch (error) { return { error: String(error) } }
        },
        activeSessionId: null,
        currentRouting: function () {
          var view = diagnostics.activeSessionId === null ? null : readFusion(diagnostics.activeSessionId)
          return view === null || view.routing === undefined ? null : view.routing
        },
        nativeTrigger: function () {
          var trigger = findTrigger()
          return trigger === null ? null : {
            ariaLabel: trigger.getAttribute('aria-label'),
            title: trigger.getAttribute('title'),
            text: (trigger.innerText || '').trim().replace(/\s+/g, ' '),
          }
        },
      }
      window.__SP01_POC__ = diagnostics
      ctx.effect(function () {
        return function () {
          diagnostics.note('dispose', { at: Date.now() })
          if (window.__SP01_POC__ === diagnostics) delete window.__SP01_POC__
        }
      }, 'sp01:diagnostics')

      /**
       * Locate the native model selector trigger in the resident composer.
       * @returns the trigger button, or null while no composer is mounted.
       */
      function findTrigger() {
        var candidates = document.querySelectorAll('button[aria-haspopup="menu"][aria-expanded]')
        for (var i = 0; i < candidates.length; i++) {
          var label = candidates[i].getAttribute('aria-label') || ''
          if (label.indexOf('模型') >= 0 || /model/i.test(label)) return candidates[i]
        }
        return candidates.length > 0 ? candidates[0] : null
      }

      /**
       * Read the validated Fusion projection of one Session through the native
       * projection face.
       * @param sessionId - Native Session identity.
       * @returns the projection view when the Session is a Fusion Lead, else null.
       */
      function readFusion(sessionId) {
        try {
          var binding = sessions.binding(sessionId)
          if (binding === undefined) return null
          var face = binding.session.projections.faceOf('fusion')
          if (face === undefined) return null
          var value = face.getSnapshot()
          return value !== undefined && value !== null && value.present === true ? value : null
        } catch (error) {
          diagnostics.note('readFusion:error', String(error))
          return null
        }
      }

      function watchFusion(sessionId) {
        if (fusionUnsubscribe !== null) { fusionUnsubscribe(); fusionUnsubscribe = null }
        try {
          var binding = sessions.binding(sessionId)
          if (binding === undefined) return
          var face = binding.session.projections.faceOf('fusion')
          if (face === undefined) return
          var accept = function () {
            var value = face.getSnapshot()
            if (value !== undefined && value !== null && value.present === true) set({ view: value })
          }
          fusionUnsubscribe = face.subscribe(accept)
          accept()
        } catch (error) {
          diagnostics.note('watchFusion:error', String(error))
        }
      }

      function loadCatalog(sessionId) {
        try {
          var directory = directories.directoryFor(sessionId)
          directory.load().then(function (value) {
            set({ catalog: { groups: value.groups }, status: 'ready', error: null })
            diagnostics.note('catalog', { groups: value.groups.length })
          }, function (error) {
            set({ status: 'error', error: String(error && error.message ? error.message : error) })
          })
        } catch (error) {
          set({ status: 'error', error: String(error && error.message ? error.message : error) })
        }
      }

      function runCommand(sessionId, line) {
        set({ status: 'executing', error: null })
        return Promise.resolve(ctx.remote.commands.execute(sessionId, line, [])).then(function (result) {
          var outcome = null
          if (result === undefined || result.ok !== true) {
            var message = result !== undefined && result.error !== undefined
              ? result.error.code + ': ' + result.error.message
              : t('failed')
            outcome = { ok: false, text: message }
          } else {
            var execution = result.value
            var commandResult = execution === undefined ? undefined : execution.result
            outcome = {
              ok: commandResult !== undefined && commandResult.kind === 'success',
              text: commandResult === undefined ? '' : String(commandResult.text || ''),
            }
          }
          set({ status: 'ready', lastResult: outcome })
          diagnostics.note('command', { line: line, ok: outcome.ok, text: outcome.text })
          return outcome
        }, function (error) {
          var outcome = { ok: false, text: String(error && error.message ? error.message : error) }
          set({ status: 'ready', lastResult: outcome })
          diagnostics.note('command', { line: line, ok: false, text: outcome.text })
          return outcome
        })
      }

      function closePanel(restoreFocus) {
        panelOpen = false
        if (fusionUnsubscribe !== null) { fusionUnsubscribe(); fusionUnsubscribe = null }
        set({ open: null, view: null, catalog: null, status: 'idle', error: null, lastResult: null })
        if (restoreFocus === true) {
          var trigger = findTrigger()
          if (trigger !== null) trigger.focus()
        }
      }

      function openPanel(role, sessionId) {
        var rect = null
        var trigger = findTrigger()
        if (trigger !== null) {
          var box = trigger.getBoundingClientRect()
          rect = { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height }
        }
        var id = String(sessionId)
        panelOpen = true
        set({ open: { role: role, sessionId: id, rect: rect }, view: readFusion(id), catalog: null, status: 'loading', error: null, lastResult: null })
        watchFusion(id)
        loadCatalog(id)
      }

      function selectModel(role, provider, model) {
        if (state.open === null) return
        runCommand(state.open.sessionId, '/fusion route ' + role + ' ' + provider + ' ' + model)
      }

      function selectEffort(role, effort) {
        if (state.open === null || state.view === null) return
        var route = state.view.routing === undefined ? null : state.view.routing[role]
        if (route === null || route === undefined || route.provider === undefined) return
        runCommand(state.open.sessionId, '/fusion route ' + role + ' ' + route.provider + ' ' + route.model + ' ' + (effort === null ? '-' : effort))
      }

      function handleOptionClick(role, props) {
        var sessionId = String(props.sessionId)
        props.dismiss()
        var active = document.activeElement
        diagnostics.note('dismiss', {
          role: role,
          activeTag: active === null ? null : active.tagName,
          activeAria: active === null ? null : active.getAttribute('aria-label'),
          menuOpen: document.querySelector('[role="menu"]') !== null,
        })
        queueMicrotask(function () {
          var later = document.activeElement
          diagnostics.note('dismiss-settled', {
            menuOpen: document.querySelector('[role="menu"]') !== null,
            activeAria: later === null ? null : later.getAttribute('aria-label'),
          })
        })
        if (role === 'reset') {
          runCommand(sessionId, '/fusion route-reset').then(function (outcome) {
            if (!outcome.ok) props.reportFailure(outcome.text === '' ? t('failed') : outcome.text)
            else diagnostics.note('reset', { text: outcome.text })
          })
          return
        }
        openPanel(role, sessionId)
      }

      function optionEntry(role) {
        function OptionEntry(props) {
          React.useEffect(function () { diagnostics.activeSessionId = String(props.sessionId) }, [props.sessionId])
          var view = props.useProjection('fusion')
          diagnostics.note('entry-render', {
            role: role,
            sessionId: String(props.sessionId),
            view: view === undefined ? 'undefined' : view === null ? 'null' : { present: view.present, keys: Object.keys(view) },
          })
          if (view === null || view === undefined || view.present !== true) return null
          var route = view.routing === undefined ? null : view.routing[role]
          var label = role === 'lead' ? t('lead') : role === 'sidekick' ? t('sidekick') : t('reset')
          return h('button', {
            type: 'button',
            role: 'menuitem',
            'data-sp01-model-option': role,
            disabled: props.locked === true,
            style: props.locked === true
              ? Object.assign({}, OPTION_ROW, { color: 'var(--dsw-alias-label-dimmed)', cursor: 'default' })
              : OPTION_ROW,
            onClick: function () { handleOptionClick(role, props) },
          },
            h('span', { style: ROW_LABEL }, label),
            h('span', { style: ROW_VALUE, 'data-sp01-option-value': role }, routeLabel(route, t)),
            h('span', { style: ROW_CHEVRON }, role === 'reset' ? '' : '›'))
        }
        OptionEntry.displayName = 'Sp01OptionEntry(' + role + ')'
        return OptionEntry
      }

      function PanelView() {
        var snapshot = React.useSyncExternalStore(subscribe, getSnapshot)
        var open = snapshot.open
        var queryState = React.useState('')
        var query = queryState[0]
        var setQuery = queryState[1]
        var panelRef = React.useRef(null)
        var openRole = open === null ? null : open.role
        React.useEffect(function () {
          function onKeyDown(event) {
            if (event.key === 'Escape' && panelOpen) {
              event.preventDefault()
              event.stopPropagation()
              closePanel(true)
            }
          }
          function onMouseDown(event) {
            if (!panelOpen) return
            if (panelRef.current !== null && panelRef.current.contains(event.target)) return
            closePanel(false)
          }
          document.addEventListener('keydown', onKeyDown, true)
          document.addEventListener('mousedown', onMouseDown)
          return function () {
            document.removeEventListener('keydown', onKeyDown, true)
            document.removeEventListener('mousedown', onMouseDown)
          }
        }, [])
        if (open === null) return null
        var role = open.role
        var route = snapshot.view === null || snapshot.view.routing === undefined ? null : snapshot.view.routing[role]
        var groups = snapshot.catalog === null ? [] : snapshot.catalog.groups
        var needle = query.trim().toLowerCase()
        var filtered = groups.map(function (group) {
          return {
            id: group.id,
            name: group.name,
            models: group.models.filter(function (model) {
              if (needle === '') return true
              return model.id.toLowerCase().indexOf(needle) >= 0 || String(model.name).toLowerCase().indexOf(needle) >= 0
            }),
          }
        }).filter(function (group) { return group.models.length > 0 })
        var efforts = []
        if (route !== null && route !== undefined) {
          for (var groupIndex = 0; groupIndex < groups.length; groupIndex++) {
            if (groups[groupIndex].id !== route.provider) continue
            for (var modelIndex = 0; modelIndex < groups[groupIndex].models.length; modelIndex++) {
              var model = groups[groupIndex].models[modelIndex]
              if (model.id !== route.model) continue
              efforts = model.reasoning === undefined || model.reasoning.efforts === undefined ? [] : model.reasoning.efforts
            }
          }
        }
        var style = Object.assign({}, PANEL)
        var rect = open.rect
        if (rect !== null) {
          style.left = Math.max(12, Math.min(rect.left, window.innerWidth - 444)) + 'px'
          style.bottom = Math.max(12, window.innerHeight - rect.top + 8) + 'px'
        } else {
          style.left = '50%'
          style.bottom = '96px'
          style.transform = 'translateX(-50%)'
        }
        var title = role === 'lead' ? t('panelLead') : t('panelSidekick')
        var children = [
          h('div', { key: 'header', style: PANEL_HEADER },
            h('span', { style: PANEL_TITLE, 'data-sp01-panel-title': '' }, title),
            h('span', { style: PANEL_ROUTE, 'data-sp01-panel-route': '' }, routeLabel(route, t)),
            h('button', {
              key: 'close', type: 'button', 'aria-label': t('close'), style: PANEL_CLOSE,
              onClick: function () { closePanel(true) },
            }, '×')),
          h('div', { key: 'body', style: PANEL_BODY },
            h('input', {
              type: 'text', role: 'searchbox', 'aria-label': t('search'), placeholder: t('search'),
              'data-sp01-panel-search': '', value: query, style: PANEL_SEARCH,
              onChange: function (event) { setQuery(event.target.value) },
            }),
            snapshot.status === 'loading' ? h('div', { key: 'loading', style: STATUS }, t('loading')) : null,
            snapshot.error !== null ? h('div', { key: 'error', style: ERROR, 'data-sp01-panel-error': '' }, snapshot.error) : null,
          ),
        ]
        var listItems = []
        for (var filteredIndex = 0; filteredIndex < filtered.length; filteredIndex++) {
          var visibleGroup = filtered[filteredIndex]
          var rows = [h('div', { key: 'group-' + visibleGroup.id, style: GROUP_LABEL }, visibleGroup.name)]
          for (var visibleIndex = 0; visibleIndex < visibleGroup.models.length; visibleIndex++) {
            var visibleModel = visibleGroup.models[visibleIndex]
            var selected = route !== null && route !== undefined && route.provider === visibleGroup.id && route.model === visibleModel.id
            rows.push(h('button', {
              key: visibleGroup.id + '/' + visibleModel.id,
              type: 'button', role: 'menuitemradio', 'aria-checked': selected,
              'data-sp01-panel-model': visibleGroup.id + '/' + visibleModel.id,
              style: selected ? Object.assign({}, MODEL_ROW, MODEL_ROW_SELECTED) : MODEL_ROW,
              onClick: function (provider, modelId) {
                return function () { selectModel(role, provider, modelId) }
              }(visibleGroup.id, visibleModel.id),
            },
              h('span', { style: MODEL_NAME }, visibleModel.name),
              h('span', { style: CHECK }, selected ? '✓' : '')))
          }
          listItems.push(h('div', { key: 'section-' + visibleGroup.id }, rows))
        }
        if (snapshot.status !== 'loading' && filtered.length === 0) {
          listItems.push(h('div', { key: 'empty', style: STATUS }, t('noModels')))
        }
        if (route !== null && route !== undefined) {
          var effortRows = [h('div', { key: 'effort-label', style: GROUP_LABEL }, t('effort'))]
          effortRows.push(h('button', {
            key: 'default', type: 'button', role: 'menuitemradio',
            'aria-checked': route.reasoningEffort === undefined, 'data-sp01-panel-effort': 'default',
            style: MODEL_ROW, onClick: function () { selectEffort(role, null) },
          },
            h('span', { style: MODEL_NAME }, t('defaultEffort')),
            h('span', { style: CHECK }, route.reasoningEffort === undefined ? '✓' : '')))
          for (var effortIndex = 0; effortIndex < efforts.length; effortIndex++) {
            var effort = efforts[effortIndex]
            effortRows.push(h('button', {
              key: effort.id, type: 'button', role: 'menuitemradio',
              'aria-checked': route.reasoningEffort === effort.id, 'data-sp01-panel-effort': effort.id,
              style: MODEL_ROW, onClick: function (id) { return function () { selectEffort(role, id) } }(effort.id),
            },
              h('span', { style: MODEL_NAME }, effort.name),
              h('span', { style: CHECK }, route.reasoningEffort === effort.id ? '✓' : '')))
          }
          listItems.push(h('div', { key: 'efforts' }, effortRows))
        }
        if (snapshot.lastResult !== null) {
          listItems.push(h('div', {
            key: 'result',
            'data-sp01-panel-result': snapshot.lastResult.ok ? 'ok' : 'failed',
            style: snapshot.lastResult.ok ? OK : ERROR,
          }, snapshot.lastResult.text === '' ? (snapshot.lastResult.ok ? t('resetDone') : t('failed')) : snapshot.lastResult.text))
        }
        children.push(h('div', { key: 'list', style: PANEL_BODY }, listItems))
        return h(primitives.MenuSurface, {
          ref: panelRef,
          role: 'dialog',
          'aria-label': title,
          'data-sp01-panel': openRole,
          style: style,
        }, children)
      }
      PanelView.displayName = 'Sp01PanelView'

      ctx.slots.inject('conversation.input.model.options', function () {
        var disposers = [
          ctx.slots.register({ name: 'conversation.input.model.options', id: 'sp01-lead-model', order: 100, locale: NS }, optionEntry('lead')),
          ctx.slots.register({ name: 'conversation.input.model.options', id: 'sp01-sidekick-model', order: 101, locale: NS }, optionEntry('sidekick')),
          ctx.slots.register({ name: 'conversation.input.model.options', id: 'sp01-model-reset', order: 102, locale: NS }, optionEntry('reset')),
        ]
        return disposers
      })
      ctx.slots.inject('shell.overlay', function () {
        return ctx.slots.register({ name: 'shell.overlay', id: 'sp01.panel', priority: 50 }, PanelView)
      })
      diagnostics.note('mounted', { inject: inject })
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
