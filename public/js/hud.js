// 화면 가장자리 패널: 엘리베이터(층 선택), 활동 기록, 범례, 직원 상세, 기록 관찰(observe-panel.js).
import {
  ROOM_THEMES, DEFAULT_ROOM_THEME, roomThemeOf, CHAR_THEMES, charThemeOf, setCharTheme,
  activeLlmCharMapOf, setLlmCharMap, resetLlmCharMap,
  VOICE_MODES, voiceModeOf, setVoiceMode, COLOR_THEMES, colorThemeOf, setColorTheme,
  llmFilterOf, setLlmFilter, isLlmVisible, langOf, detectLang, applyRoomTheme, uiText, renderLegend,
  postureModeOf, setPostureMode, motionModeOf, setMotionMode,
} from './rooms.js';
import { ObservePanel } from './observe-panel.js';
import { setSoundEnabled, soundPrefOn } from './sound.js';
import {
  STORE, LEGACY_STORE, agentLabel, agentBadge, DEFAULT_CONTROL_PRESET, CONTROL_PRESETS, controlPresetOf,
  replayText, migratePrefs, loadPrefs, savePrefs, renderFloorNav, renderFloorStats, renderLogEntry, renderInspector,
} from './hud-prefs.js';

export {
  ROOM_THEMES, DEFAULT_ROOM_THEME, roomThemeOf, langOf,
  STORE, LEGACY_STORE, migratePrefs, loadPrefs, agentLabel, agentBadge,
  CONTROL_PRESETS, DEFAULT_CONTROL_PRESET, controlPresetOf,
};

const closestEl = (t, sel) => (typeof t?.closest === 'function' ? t.closest(sel) : null);

export class Hud {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      source: $('source'), sub: $('sub'), speed: $('speed'), interval: $('interval'),
      roomTheme: $('room-theme'), themeLabel: $('theme-label'), charTheme: $('char-theme'), charLabel: $('char-label'),
      posture: $('posture-mode'), postureLabel: $('posture-label'), motion: $('motion-mode'), motionLabel: $('motion-label'),
      voice: $('voice-mode'), voiceLabel: $('voice-label'), llmFilter: $('llm-filter'), colorBtn: $('color-theme'), resetCastBtn: $('reset-llm-map'),
      preset: $('control-preset'), controlLabel: $('control-label'), soundBtn: $('sound-toggle'), langBtn: $('lang-toggle'), tail: $('tail'),
      logBtn: $('toggle-log'), legendBtn: $('toggle-legend'), floors: $('floors'),
      log: $('log'), list: $('log-list'), legend: $('legend'), legendControls: $('legend-controls'), insp: $('inspector'),
    };
    const p = (this.prefs = loadPrefs());
    this.roomTheme = roomThemeOf(p.roomTheme);
    this.charTheme = setCharTheme(p.charTheme ?? this.roomTheme);
    this.llmCharMap = setLlmCharMap(p.llmCharMap);
    this.postureMode = setPostureMode(p.postureMode);
    this.motionMode = setMotionMode(p.motionMode);
    this.voiceMode = setVoiceMode(p.voiceMode);
    this.colorTheme = setColorTheme(p.colorTheme);
    this.llmFilter = setLlmFilter(p.llmFilter);
    this.soundOn = setSoundEnabled(soundPrefOn(p.soundOn, this.voiceMode));
    const urlLang = new URLSearchParams(globalThis.location?.search || '').get('lang');
    this.lang = langOf(urlLang ?? p.lang ?? detectLang());
    this.controlPreset = controlPresetOf(p.controlPreset);
    this.pings = new Map();
    this.keys = new Set();
    this.statT = 0;
    applyRoomTheme(this.roomTheme, this.lang);
    this.applyColorScheme(this.colorTheme);
    this.populateCharSelect(this.el.charTheme);
    this.buildLegend();
    this.observe = new ObservePanel($('toggle-observe'), $('observe'), { announce: $('observe-announce') });
  }

  populateCharSelect(sel) {
    if (!sel) return;
    sel.replaceChildren(...Object.entries(CHAR_THEMES).map(([k, v]) => Object.assign(document.createElement('option'), { value: k, textContent: v[this.lang] || v.ko })));
    sel.value = this.charTheme;
  }

  applyColorScheme(mode) {
    this.colorTheme = setColorTheme(colorThemeOf(mode));
    if (this.colorTheme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = this.colorTheme;
    if (this.el.colorBtn) this.el.colorBtn.textContent = uiText(this.lang).colorLabel[this.colorTheme];
  }

  bind(office, cfg, getSource) {
    this.office = office;
    this.cfg = cfg;
    const { el, prefs } = this;
    const save = () => savePrefs(prefs);
    cfg.speed = prefs.speed || 1;
    cfg.intervalMs = prefs.intervalMs || 250;

    const setSpeed = (s) => {
      cfg.speed = s;
      for (const b of el.speed.querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === s));
    };
    setSpeed(cfg.speed);
    el.speed.addEventListener('click', (e) => {
      const b = closestEl(e.target, 'button');
      if (b) { setSpeed(Number(b.dataset.speed)); prefs.speed = cfg.speed; save(); }
    });

    const setInterval = (ms) => {
      cfg.intervalMs = Math.min(5000, Math.max(50, Math.round(ms / 50) * 50 || 250));
      el.interval.value = String(cfg.intervalMs);
      if (!this.replay) el.sub.textContent = uiText(this.lang).subInterval(cfg.intervalMs);
    };
    setInterval(cfg.intervalMs);
    el.interval.addEventListener('change', () => { setInterval(Number(el.interval.value)); getSource()?.setInterval?.(cfg.intervalMs); prefs.intervalMs = cfg.intervalMs; save(); });

    const applyPreset = (id) => {
      this.controlPreset = controlPresetOf(id);
      const spec = uiText(this.lang).controls[this.controlPreset];
      if (el.preset) { el.preset.value = this.controlPreset; el.preset.title = spec.hint; }
      if (el.legendControls) el.legendControls.textContent = spec.hint.split(' · ').join('\n');
      office.stage.setControlPreset?.(this.controlPreset);
    };
    const syncSoundBtn = () => {
      if (!el.soundBtn) return;
      el.soundBtn.setAttribute('aria-pressed', String(this.soundOn));
      el.soundBtn.textContent = uiText(this.lang).soundLabel[this.soundOn ? 'on' : 'off'];
    };
    const syncLlmFilter = (f) => {
      this.llmFilter = setLlmFilter(llmFilterOf(f));
      if (el.llmFilter) {
        const allBtn = el.llmFilter.querySelector('[data-llm="all"]');
        if (allBtn) allBtn.textContent = uiText(this.lang).llmAll;
        for (const b of el.llmFilter.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.llm === this.llmFilter));
      }
      if (el.list) for (const li of el.list.children) { const a = office.agents.get(li.dataset.sid); if (a) li.hidden = !isLlmVisible(a); }
      office.refreshVisibility?.();
    };
    const restore = document.getElementById('restore-provider');
    this.revealAgent = a => {
      if (isLlmVisible(a)) return;
      syncLlmFilter('all');
      restore.hidden = false;
    };
    restore?.addEventListener('click', () => {
      syncLlmFilter(prefs.llmFilter);
      restore.hidden = true;
      if (office.selected && !isLlmVisible(office.selected)) office.select(null);
      el.llmFilter.querySelector('[aria-pressed=true]')?.focus();
    });
    const fillSelect = (sel, map, val) => {
      if (!sel) return;
      for (const opt of sel.options) opt.textContent = map(opt.value) || opt.textContent;
      if (val !== undefined) sel.value = val;
    };
    const applyThemeAndLang = (themeId, langId, postureChanged = false) => {
      this.roomTheme = roomThemeOf(themeId);
      this.lang = langOf(langId);
      applyRoomTheme(this.roomTheme, this.lang);
      const t = uiText(this.lang);
      if (restore) restore.textContent = this.lang === 'ko' ? '필터 복원' : 'Restore filter';
      const empty = document.getElementById('log-empty');
      if (empty) empty.textContent = this.lang === 'ko' ? '현재 보기에 새 활동이 없습니다.' : 'No new activity in this view.';
      this.renderCoverage();
      if (el.langBtn) el.langBtn.textContent = this.lang.toUpperCase();
      if (el.themeLabel) el.themeLabel.textContent = t.themeLabel;
      if (el.charLabel) el.charLabel.textContent = t.charLabel;
      if (el.postureLabel) el.postureLabel.textContent = t.postureLabel;
      if (el.motionLabel) el.motionLabel.textContent = t.motionLabel;
      if (el.voiceLabel) el.voiceLabel.textContent = t.voiceLabel;
      if (el.controlLabel) el.controlLabel.textContent = t.controlLabel;
      fillSelect(el.roomTheme, (v) => ROOM_THEMES[v]?.name?.[this.lang], this.roomTheme);
      this.populateCharSelect(el.charTheme);
      fillSelect(el.posture, (v) => t.postures[v], this.postureMode);
      fillSelect(el.motion, (v) => t.motions[v], this.motionMode);
      fillSelect(el.voice, (v) => t.voices[v], this.voiceMode);
      fillSelect(el.preset, (v) => t.controls[v]?.label);
      this.applyColorScheme(this.colorTheme);
      syncSoundBtn();
      syncLlmFilter(this.llmFilter);
      el.legendBtn.textContent = t.legendBtn;
      el.logBtn.textContent = t.logBtn;
      el.log.querySelector('h2').textContent = t.logTitle;
      const petBtn = el.insp.querySelector('[data-act="pet"]');
      if (petBtn) petBtn.textContent = t.petBtn;
      fillSelect(el.insp.querySelector('[data-act="motion"]'), (v) => t.motions[v], office.selected?.motionOverride || 'auto');
      el.insp.querySelector('[data-act="follow"]').textContent = t.follow;
      el.insp.querySelector('[data-act="close"]').textContent = t.close;
      this.buildLegend();
      applyPreset(this.controlPreset);
      el.sub.textContent = this.replay ? t.subReplay(this.replay.speed) : t.subInterval(cfg.intervalMs);
      this.setSource(el.source.dataset.state || 'demo');
      office.refreshLabels?.(t.globalFloor, this.roomTheme, postureChanged);
      this.renderFloors(office);
      if (office.selected) this.inspect(office.selected, office);
    };
    applyThemeAndLang(this.roomTheme, this.lang);
    const refreshCast = () => { office.refreshCharacters?.(); this.buildLegend(); if (office.selected) this.inspect(office.selected, office); save(); };
    el.roomTheme?.addEventListener('change', () => { applyThemeAndLang(el.roomTheme.value, this.lang); prefs.roomTheme = this.roomTheme; save(); });
    el.charTheme?.addEventListener('change', () => { this.charTheme = setCharTheme(charThemeOf(el.charTheme.value)); prefs.charTheme = this.charTheme; refreshCast(); });
    el.posture?.addEventListener('change', () => { this.postureMode = setPostureMode(postureModeOf(el.posture.value)); prefs.postureMode = this.postureMode; refreshCast(); });
    el.motion?.addEventListener('change', () => {
      this.motionMode = setMotionMode(motionModeOf(el.motion.value));
      prefs.motionMode = this.motionMode;
      office.selected?.pet?.(this.motionMode === 'auto' ? '' : this.motionMode);
      if (office.selected) this.inspect(office.selected, office);
      save();
    });
    el.voice?.addEventListener('change', () => {
      this.voiceMode = setVoiceMode(voiceModeOf(el.voice.value));
      this.soundOn = setSoundEnabled(this.voiceMode !== 'mute');
      syncSoundBtn();
      prefs.voiceMode = this.voiceMode;
      prefs.soundOn = this.soundOn;
      save();
    });
    el.llmFilter?.addEventListener('click', (e) => {
      const b = closestEl(e.target, 'button');
      if (!b) return;
      if (restore) restore.hidden = true;
      syncLlmFilter(b.dataset.llm);
      prefs.llmFilter = this.llmFilter;
      save();
    });
    el.colorBtn?.addEventListener('click', () => { this.applyColorScheme(COLOR_THEMES[(COLOR_THEMES.indexOf(this.colorTheme) + 1) % COLOR_THEMES.length]); prefs.colorTheme = this.colorTheme; save(); });
    el.resetCastBtn?.addEventListener('click', () => { this.llmCharMap = resetLlmCharMap(); prefs.llmCharMap = this.llmCharMap; refreshCast(); });
    el.soundBtn?.addEventListener('click', () => { this.soundOn = setSoundEnabled(!this.soundOn); syncSoundBtn(); prefs.soundOn = this.soundOn; save(); });
    el.langBtn?.addEventListener('click', () => { applyThemeAndLang(this.roomTheme, this.lang === 'ko' ? 'en' : 'ko'); getSource()?.setLang?.(this.lang); prefs.lang = this.lang; save(); });
    el.preset?.addEventListener('change', () => { applyPreset(el.preset.value); prefs.controlPreset = this.controlPreset; save(); });

    const narrow = window.matchMedia('(max-width: 720px)').matches;
    const toggle = (btn, panel, key, fallback) => {
      const apply = (open) => { btn.setAttribute('aria-pressed', String(open)); panel.hidden = !open; };
      apply(this.fleet ? false : prefs[key] ?? fallback);
      btn.addEventListener('click', () => { const open = btn.getAttribute('aria-pressed') !== 'true'; apply(open); if (this.fleet) return; prefs[key] = open; save(); });
    };
    toggle(el.logBtn, el.log, 'log', !narrow);
    toggle(el.legendBtn, el.legend, 'legend', false);
    el.legend?.querySelector('#close-legend')?.addEventListener('click', () => el.legendBtn?.click());

    el.floors.addEventListener('click', (e) => { const b = closestEl(e.target, 'button'); if (b) office.focus(b.dataset.i === 'all' ? 'all' : Number(b.dataset.i)); });
    el.list.addEventListener('click', (e) => {
      const li = closestEl(e.target, 'li');
      const a = li && office.agents.get(li.dataset.sid);
      if (!a) return;
      if (a.floor.index !== office.focusIndex || office.overview) office.focus(a.floor.index);
      office.select(a);
    });
    el.insp.querySelector('[data-act="motion"]')?.addEventListener('change', (e) => {
      const a = office.selected;
      if (!a) return;
      a.motionOverride = motionModeOf(e.target.value);
      a.pet?.(a.motionOverride === 'auto' ? '' : a.motionOverride);
      this.inspect(a, office);
    });
    el.insp.querySelector('[data-act="pet"]')?.addEventListener('click', () => { office.selected?.pet?.(); if (office.selected) this.inspect(office.selected, office); });
    el.insp.querySelector('[data-act="follow"]').addEventListener('click', () => { office.follow = !office.follow; if (!office.follow) office.layout({ snapPan: true }); this.inspect(office.selected, office); });
    el.insp.querySelector('[data-act="close"]').addEventListener('click', () => office.select(null));

    const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
    const resetCamera = () => { office.follow = false; office.layout({ snapPan: true }); office.stage.resetView?.(); if (office.selected) this.inspect(office.selected, office); };
    window.addEventListener('keydown', (e) => {
      if (closestEl(e.target, 'input, textarea, select, [contenteditable]')) return;
      if ((e.metaKey || e.ctrlKey) && ['+', '=', '-', '_'].includes(e.key)) { e.preventDefault(); office.stage.zoomBy?.(e.key === '-' || e.key === '_' ? 1 / 1.2 : 1.2); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space' && e.target?.tagName === 'BUTTON') return;
      if (e.code === 'Space') { e.preventDefault(); office.stage.setSpaceDown?.(true); return; }
      const k = e.key.toLowerCase();
      if (e.shiftKey && this.controlPreset === 'map' && k.startsWith('arrow')) {
        e.preventDefault();
        const rot = { arrowleft: [-0.28, 0], arrowright: [0.28, 0], arrowup: [0, -0.14], arrowdown: [0, 0.14] }[k];
        if (rot) office.stage.rotateBy?.(...rot);
        return;
      }
      if (e.shiftKey && this.controlPreset === 'figma' && ['Digit0', 'Digit1', 'Digit2'].includes(e.code)) {
        e.preventDefault();
        if (e.code === 'Digit2' && office.selected) { office.select(office.selected, { focusPan: true, silent: true }); office.stage.zoomTo?.(1.6); }
        else resetCamera();
        return;
      }
      if (MOVE_KEYS.has(k)) { this.keys.add(k); if (k.startsWith('arrow')) e.preventDefault(); return; }
      if (e.key === 'Escape') { if (!el.legend?.hidden) el.legendBtn?.click(); else office.select(null); }
      else if (e.key === '0') office.focus('all');
      else if (/^[1-9]$/.test(e.key) && Number(e.key) <= office.floors.length) office.focus(Number(e.key) - 1);
      else if ((e.key === '[' || e.key === 'PageDown') && office.floors.length) { e.preventDefault(); office.focus(office.overview ? 0 : Math.max(0, office.focusIndex - 1)); }
      else if ((e.key === ']' || e.key === 'PageUp') && office.floors.length) { e.preventDefault(); office.focus(office.overview ? office.floors.length - 1 : Math.min(office.floors.length - 1, office.focusIndex + 1)); }
      else if (k === 'q') office.stage.rotateBy?.(-0.35);
      else if (k === 'e') office.stage.rotateBy?.(0.35);
      else if (e.key === '+' || e.key === '=') office.stage.zoomBy?.(1.2);
      else if (e.key === '-' || e.key === '_') office.stage.zoomBy?.(1 / 1.2);
      else if (k === 'r' || e.key === 'Home') resetCamera();
      else if ((k === 'f' || e.key === '.') && office.selected) {
        if (e.key === '.') office.select(office.selected, { focusPan: true, silent: true });
        else { office.follow = !office.follow; if (!office.follow) office.layout({ snapPan: true }); this.inspect(office.selected, office); }
      }
    });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') office.stage.setSpaceDown?.(false); this.keys.delete(e.key.toLowerCase()); });
    window.addEventListener('blur', () => { office.stage.setSpaceDown?.(false); this.keys.clear(); });
  }

  setLive(live) { this.el.speed.hidden = live; this.observe.setLive(live); }

  renderCoverage() {
    if (!this.coverage) return;
    const { active, missing } = this.coverage;
    const details = document.getElementById('coverage');
    const ko = this.lang === 'ko';
    const disabled = [];
    for (const b of this.el.llmFilter.querySelectorAll('button')) {
      const id = b.dataset.llm;
      if (id === 'all') continue;
      b.hidden = !active.includes(id);
      if (b.hidden && !missing.includes(id)) disabled.push(id);
    }
    if (this.llmFilter !== 'all' && !active.includes(this.llmFilter)) this.el.llmFilter.querySelector('[data-llm="all"]').click();
    details.hidden = false;
    const list = ids => ids.map(id => agentLabel(id)).join(', ') || '—';
    const windowLabel = ko ? `최근 ${this.activeMinutes}분` : `Last ${this.activeMinutes} min`;
    const warning = missing.length ? (ko ? ` · 미연결 ${missing.length}` : ` · ${missing.length} unavailable`) : '';
    details.querySelector('summary').textContent = (ko ? `${active.length}개 감시 중` : `Monitoring ${active.length} providers`) + ' · ' + windowLabel + warning;
    details.querySelector('span').textContent = [
      (ko ? '감시 중 · ' : 'Monitoring · ') + list(active),
      (ko ? '기록 폴더 확인 필요 · ' : 'Check log folders · ') + list(missing),
      (ko ? '꺼짐 · ' : 'Disabled · ') + list(disabled),
    ].join('\n');
  }

  applyConfig(cfg, msg) {
    if (msg?.coverage) {
      this.coverage = msg.coverage;
      this.activeMinutes = msg.activeMinutes;
      this.renderCoverage();
    }
    if (Number.isFinite(msg?.intervalMs)) {
      cfg.intervalMs = msg.intervalMs;
      this.el.interval.value = String(msg.intervalMs);
      this.el.sub.textContent = uiText(this.lang).subInterval(msg.intervalMs);
    }
    if (msg?.replay) this.setReplay(msg.replay);
  }

  setReplay(r) {
    this.replay = r;
    this.el.interval.closest('label').hidden = true;
    this.el.sub.textContent = uiText(this.lang).subReplay(r.speed);
    if (this.el.source.dataset.state !== 'retry') this.setSource('replay');
  }

  setSource(state) {
    if (state === 'live' && this.replay) state = 'replay';
    this.observe.setConnected(state !== 'retry');
    const t = uiText(this.lang);
    this.el.source.dataset.state = state;
    this.el.source.querySelector('span').textContent = state === 'replay' ? replayText(this.replay, this.lang) : t.source[state] || state;
    const baseTitle = state === 'demo' || state === 'down' ? (this.demoNote?.(this.lang) ?? t.sourceTitle.demo) : state === 'replay' ? t.sourceTitle.replay : t.sourceTitle.live; // demoNote: empty-state.js
    this.el.source.title = this.rendererNote ? `${baseTitle} · ${this.rendererNote(this.lang)}` : baseTitle;
  }

  flashTail(n) {
    const t = this.el.tail;
    t.textContent = `+${n}`;
    t.classList.remove('on');
    void t.offsetWidth;
    t.classList.add('on');
  }

  buildLegend() {
    const closeBtn = this.el.legend?.querySelector?.('#close-legend');
    if (closeBtn) closeBtn.textContent = uiText(this.lang).close;
    renderLegend(this.el.legend, this.roomTheme, this.lang, (slotOrKind, val) => {
      if (slotOrKind === 'charTheme') {
        this.charTheme = setCharTheme(val);
        this.prefs.charTheme = this.charTheme;
        if (this.el.charTheme) this.el.charTheme.value = this.charTheme;
      } else {
        this.llmCharMap = activeLlmCharMapOf();
        this.prefs.llmCharMap = this.llmCharMap;
      }
      savePrefs(this.prefs);
      this.office?.refreshCharacters?.();
      this.buildLegend();
      if (this.office?.selected) this.inspect(this.office.selected, this.office);
    });
  }

  renderFloors(office) { renderFloorNav(this, office); }

  floorStats(office) { renderFloorStats(this, office); }

  ping(floor, kind) {
    if (!this.office || this.office.overview || floor.index === this.office.focusIndex) return;
    const prev = this.pings.get(floor);
    this.pings.set(floor, kind === 'error' || prev === 'error' ? 'error' : 'activity');
  }

  clearPing(floor) { if (floor) this.pings.delete(floor); }

  log(agent, text, kind) { renderLogEntry(this, agent, text, kind); }

  inspect(a, office) { renderInspector(this, a, office); }

  tick(realDt, office) {
    if (this.keys.size && office?.stage?.panBy) {
      const rx = (this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0) - (this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0);
      const fz = (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0) - (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0);
      if (rx || fz) office.stage.panBy(rx * 11 * realDt, fz * 11 * realDt);
    }
    if ((this.statT -= realDt) > 0) return;
    this.statT = 0.5;
    this.observe.tick();
    this.floorStats(office);
    if (office.selected && !(globalThis.document?.activeElement?.tagName === 'SELECT' && this.el.insp?.contains?.(globalThis.document.activeElement))) this.inspect(office.selected, office);
  }
}
