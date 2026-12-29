// The right column: today's numbers, the timeline button, filters and the activity feed.
// Static markup: the studio code (src/studio) finds these elements by id and fills them in.
import { getT } from '@/i18n/server';

export default async function ActivityPanel() {
  const t = await getT();
  return (
    <aside className="side side-right" id="feed" aria-label={t('ui.activityPanel.title')}>
      <button className="act-head" id="feed-toggle" type="button" aria-expanded="false">
        <span className="act-title">{t('ui.activityPanel.title')}</span>
        <span className="live-tag" id="live-tag"><i></i><span>{t('ui.activityPanel.live')}</span></span>
      </button>
      <div className="side-tabs" role="tablist" aria-label={t('ui.activityPanel.title')}>
        <button type="button" id="tab-act" className="side-tab" role="tab" aria-selected="true" aria-controls="act-pane">
          <span>{t('ui.activityPanel.tabAct')}</span>
        </button>
        <button type="button" id="tab-kanban" className="side-tab" role="tab" aria-selected="false" aria-controls="kanban-pane">
          <span>{t('ui.activityPanel.tabKanban')}</span>
          <b className="side-tab-badge" id="kanban-count" hidden>0</b>
        </button>
      </div>
      <div className="side-pane" id="act-pane" role="tabpanel" aria-labelledby="tab-act">
        <div className="kpis" id="feed-stats" aria-label={t('ui.activityPanel.today')}></div>
        <button type="button" className="tl-open" id="tl-open">
          <span data-icon="timeline"></span>
          <b>{t('ui.activityPanel.timeline')}</b>
          <span className="tl-open-v" id="tl-open-v">{t('ui.activityPanel.timelineSub')}</span>
        </button>
        <div className="seg" role="group" aria-label={t('ui.activityPanel.filter')}>
          <button type="button" id="flt-all" aria-pressed="true"><span data-icon="list"></span><span>{t('ui.activityPanel.all')}</span></button>
          <button type="button" id="flt-att" aria-pressed="false"><i className="red-dot"></i><span>{t('ui.activityPanel.attention')}</span><b id="att-count" hidden></b></button>
        </div>
        <div className="type-chips" id="type-chips" role="group" aria-label={t('ui.activityPanel.types')}>
          <button type="button" data-k="cmd" aria-pressed="false"><span data-icon="terminal"></span>{t('ui.activityPanel.cmd')}</button>
          <button type="button" data-k="edit" aria-pressed="false"><span data-icon="pencil"></span>{t('ui.activityPanel.edit')}</button>
          <button type="button" data-k="read" aria-pressed="false"><span data-icon="file"></span>{t('ui.activityPanel.read')}</button>
          <button type="button" data-k="web" aria-pressed="false"><span data-icon="globe"></span>{t('ui.activityPanel.web')}</button>
          <button type="button" data-k="agent" aria-pressed="false"><span data-icon="users"></span>{t('ui.activityPanel.agent')}</button>
        </div>
        <ul className="feed-list" id="feed-list"><li className="fi-empty">{t('ui.activityPanel.empty')}</li></ul>
      </div>
      <div className="side-pane kanban-pane" id="kanban-pane" role="tabpanel" aria-labelledby="tab-kanban" hidden>
        <form className="kb-form" id="kb-form">
          <div className="kb-form-title">{t('ui.activityPanel.kanban.composerTitle')}</div>
          <textarea id="kb-prompt" className="kb-input kb-textarea" rows={2} maxLength={4000} placeholder={t('ui.activityPanel.kanban.promptPlaceholder')} required></textarea>
          <div className="kb-row">
            <select id="kb-ws-select" className="kb-select" aria-label={t('ui.activityPanel.kanban.workspaceLabel')}>
              <option value="">{t('ui.activityPanel.kanban.workspaceAuto')}</option>
            </select>
            <select id="kb-ranger" className="kb-select kb-select-ranger" aria-label={t('ui.activityPanel.kanban.rangerLabel')}>
              <option value="">{t('ui.activityPanel.kanban.rangerAuto')}</option>
              <option value="red">Red</option>
              <option value="blue">Blue</option>
              <option value="yellow">Yellow</option>
              <option value="green">Green</option>
              <option value="pink">Pink</option>
            </select>
          </div>
          <input id="kb-ws-custom" className="kb-input" type="text" placeholder={t('ui.activityPanel.kanban.workspaceCustomPlaceholder')} aria-label={t('ui.activityPanel.kanban.workspaceCustomPlaceholder')} />
          <button type="submit" id="kb-submit" className="kb-submit">{t('ui.activityPanel.kanban.submit')}</button>
        </form>
        <div className="kb-board" id="kb-board"></div>
      </div>
    </aside>
  );
}
