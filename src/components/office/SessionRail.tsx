// The left column: session counts, squad filters, search and the session list.
// Static markup: the studio code (src/studio) finds these elements by id and fills them in.
import { getT } from '@/i18n/server';

export default async function SessionRail() {
  const t = await getT();
  const isVi = t.lang === 'vi';
  return (
    <aside className="side side-left" aria-label={t('ui.sessionRail.title')}>
      <div className="lp-head">
        <div className="lp-title">
          <h2>{t('ui.sessionRail.title')}</h2>
          <p className="conn" id="conn" data-state="off"><i></i><span>{t('ui.sessionRail.connecting')}</span></p>
        </div>
        <p className="lp-sub" id="active-count">{t('ui.sessionRail.loading')}</p>
        <div className="st-row" role="group" aria-label={t('ui.sessionRail.statusFilter')}>
          <button type="button" className="st" data-st="work" aria-pressed="false"><i></i><b id="st-work">0</b><span>{t('ui.sessionRail.work')}</span></button>
          <button type="button" className="st" data-st="wait" aria-pressed="false"><i></i><b id="st-wait">0</b><span>{t('ui.sessionRail.wait')}</span></button>
          <button type="button" className="st" data-st="rest" aria-pressed="false"><i></i><b id="st-rest">0</b><span>{t('ui.sessionRail.rest')}</span></button>
        </div>
        <div className="squad-row" id="squad-filter" role="group" aria-label={isVi ? 'Lọc theo đội' : 'Filter by squad'}>
          <button type="button" className="sq-chip" data-squad="all" aria-pressed="true">{isVi ? 'Tất cả' : 'All'}</button>
          <button type="button" className="sq-chip" data-squad="dev" aria-pressed="false" style={{ ['--sq' as string]: '#1E88E5' }}><i></i>DEV</button>
          <button type="button" className="sq-chip" data-squad="content" aria-pressed="false" style={{ ['--sq' as string]: '#FB8C00' }}><i></i>CONTENT</button>
          <button type="button" className="sq-chip" data-squad="support" aria-pressed="false" style={{ ['--sq' as string]: '#8E24AA' }}><i></i>SUPPORT</button>
        </div>
        <label className="search">
          <span data-icon="search"></span>
          <input id="sess-search" type="search" placeholder={t('ui.sessionRail.search')} autoComplete="off" aria-label={t('ui.sessionRail.searchLabel')} />
        </label>
      </div>
      <ul className="sess-list" id="rail-list"></ul>
    </aside>
  );
}
