// The top bar: Sentai Studio brand and clock, Antigravity quota pill, PC telemetry pill, theme badge, Alpha chat, replay, settings, night switch.
// Static markup: the studio code (src/studio) finds these elements by id and fills them in.
import SettingsPanel from './SettingsPanel';
import { getT } from '@/i18n/server';

export default async function TopBar() {
  const t = await getT();
  const isVi = t.lang === 'vi';
  return (
    <header className="topbar">
      <div className="tb-brand">
        <span className="logo" data-icon="logo"></span>
        <span>Sentai Studio</span>
        <span className="tb-clock" id="clock">--:--</span>
        <span className="demo-chip" id="theme-pill" title={isVi ? 'Chủ đề không gian 3D' : '3D world theme'}>Sentai HQ</span>
        <span className="demo-chip" id="demo-chip" hidden>DEMO<span className="demo-more"> · {t('ui.topBar.sampleData')}</span></span>
        <span className="demo-chip replay-chip" id="replay-chip" hidden></span>
        <span className="demo-chip megazord-pill" id="megazord-pill" hidden aria-live="polite">
          <i className="mz-dot" aria-hidden="true"></i>
          <span id="megazord-text">{t('ui.topBar.megazordLabel')}</span>
        </span>
      </div>
      <div className="tb-view" role="group" aria-label={t('ui.topBar.view')}>
        <button type="button" data-view="3d" aria-pressed="true" title={t('ui.topBar.view3d')}>3D</button>
        <button type="button" data-view="2d" aria-pressed="false" title={t('ui.topBar.view2d')}>2D</button>
      </div>
      <div className="tb-actions">
        <div className="pop-wrap">
          <button id="btn-plan" className="tb-btn mac-pill plan-pill" type="button" data-level="normal" aria-expanded="false" aria-controls="pop-plan">
            <i className="lvl"></i>
            <span className="mp-label">Antigravity</span>
            <span className="mp-val" id="plan-mini">{t('ui.topBar.reading')}</span>
            <span className="mp-bar"><b id="plan-bar"></b></span>
          </button>
          <div className="pop pop-plan" id="pop-plan" hidden role="dialog" aria-label={isVi ? 'Hạn mức Antigravity' : 'Antigravity Quota'}>
            <div className="plan-card" id="plan-card">
              <span className="hl-head">
                <b id="plan-title">{isVi ? 'Hạn mức Antigravity' : 'Antigravity Quota'}</b>
                <span className="pl-at" id="plan-at"></span>
              </span>
              <div className="plan-pane" id="plan-pane-ag" role="region">
                <span className="plan-acct" id="plan-acct" hidden></span>
                <div className="plan-rows" id="plan-rows"></div>
                <p className="plan-empty" id="plan-empty">{isVi ? 'Đang đọc hạn mức Antigravity…' : 'Reading Antigravity quota…'}</p>
                <p className="plan-foot">{isVi ? 'Dữ liệu đọc trực tiếp từ state.vscdb cục bộ.' : 'Read directly from local state.vscdb.'}</p>
              </div>
              <div className="plan-ai" id="plan-ai" hidden></div>
            </div>
          </div>
        </div>
        <button id="btn-mac" className="tb-btn mac-pill" type="button" data-level="normal" title={t('ui.topBar.macTitle')}>
          <i className="lvl"></i>
          <span className="mp-label">PC</span>
          <span className="mp-val" id="mac-mini">{t('ui.topBar.measuring')}</span>
          <span className="mp-bar"><b id="ml-ram"></b></span>
          <i className="mp-tip" id="mac-tip" hidden></i>
        </button>
        <button id="btn-chat" className="tb-btn tb-chat" type="button" aria-pressed="false" title={isVi ? 'Mở Alpha Chat' : 'Open Alpha Chat'}>
          <span data-icon="chat"></span>
          <span className="lbl">Alpha Chat</span>
          <i className="tb-badge" id="chat-badge" hidden></i>
        </button>
        <button id="btn-replay" className="tb-btn" type="button" aria-pressed="false" title={t('ui.topBar.replayTitle')}>
          <span data-icon="rewind"></span>
          <span className="lbl">{t('ui.topBar.replay')}</span>
        </button>
        <div className="pop-wrap">
          <button id="btn-look" className="tb-btn" type="button" aria-expanded="false" aria-controls="pop-look" title={t('ui.topBar.settingsTitle')}>
            <span data-icon="gear"></span>
            <span className="lbl">{t('ui.topBar.settings')}</span>
          </button>
          <SettingsPanel />
        </div>
        <button id="btn-phone-top" className="tb-btn tb-icon" type="button" hidden aria-label={t('ui.topBar.phone')} title={t('ui.topBar.phoneTitle')}>
          <span data-icon="phone"></span>
        </button>
        <button id="btn-night" className="tb-btn tb-icon" type="button" aria-pressed="false" aria-label={t('ui.topBar.nightLabel')} title={t('ui.topBar.nightTitle')}>
          <span data-icon="moon"></span>
        </button>
      </div>
    </header>
  );
}
