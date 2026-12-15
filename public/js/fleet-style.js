// The fleet roster occupies the log column. Keep the scene usable on narrow screens.
export const fleetStyle = `
.fleet .controls > :is(#source,#tail,#speed,#llm-filter,#sound-toggle,#capture-clip,#toggle-overlay,#toggle-legend,#toggle-log,.interval:not([for="room-theme"])),
.fleet :is(#legend,#log,#inspector,#observe) {display:none!important}
.fleet .controls {min-width:0;max-width:100%}
.fleet .controls :is(button,select) {min-height:36px;max-width:100%;font: 500 13px var(--font-ui);cursor:pointer}
.fleet button:not(#needs-you), .fleet .controls select {color:var(--fg);background:var(--panel-solid);border:1px solid var(--line);border-radius:8px;padding:7px 10px}
#hud.fleet #fleet-toggle, #hud.fleet #fleet-panel button[aria-pressed=true] {background:var(--accent);color:var(--accent-ink)}
.fleet .fleet-status {position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.fleet #sub {display:block}
.fleet #fleet-panel {grid-column:3;grid-row:2/4;align-self:start;max-height:100%;overflow:auto;width:min(350px,34vw);padding:16px;box-sizing:border-box;font-size:14px;line-height:1.5;background:var(--panel-solid);overflow-wrap:anywhere;font-variant-numeric:tabular-nums;overscroll-behavior:contain}
#fleet-panel h2 {font:600 18px/1.4 var(--font-ui);letter-spacing:0;color:var(--fg)}
#fleet-panel p {text-wrap:pretty;margin:6px 0 12px}
#fleet-panel p:nth-of-type(2) {padding:10px;background:var(--ask);color:var(--ask-ink);border-radius:8px}
#fleet-panel div {display:grid;gap:6px;grid-template-columns:minmax(0,1fr)}
#fleet-panel div+div {margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
#fleet-panel button {text-align:left;cursor:pointer;font:inherit;min-height:44px;overflow-wrap:anywhere}
#fleet-panel button:hover {border-color:var(--accent)}
#fleet-panel span {display:block;font-size:13px}
.fleet :focus-visible {outline:3px solid var(--accent);outline-offset:2px}
@media(max-width:720px){
.fleet #fleet-panel {grid-column:1;grid-row:4;width:100%;max-height:41dvh;padding:12px}
.fleet .controls :is(button,select) {min-height:44px}
.fleet .bar {max-height:35dvh;overflow:auto}
.fleet #floors {max-height:12dvh}
}`;
