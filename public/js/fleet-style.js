// The fleet roster occupies the log column. Keep the scene usable on narrow screens.
export const fleetStyle = `
.fleet .controls > :is(#source,#tail,#speed,#llm-filter,label[for="interval"]),
.fleet #observe, .fleet:has(#log:not([hidden])) #fleet-panel,
.fleet:has(#inspector:not([hidden])) :is(#log,#fleet-panel) {display:none!important}
.fleet #inspector dd {overflow-wrap:anywhere}
.fleet .controls {min-width:0;max-width:100%}
.fleet .controls :is(button,select) {min-height:36px;max-width:100%;font: 500 13px var(--font-ui);cursor:pointer}
.fleet #fleet-panel button, .fleet .controls select {color:var(--fg);background:var(--panel-solid);border:1px solid var(--line);border-radius:8px;padding:7px 10px}
#hud.fleet #fleet-toggle, #hud.fleet #fleet-panel button[aria-pressed=true] {background:var(--accent);color:var(--accent-ink)}
.fleet .fleet-status {position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.fleet #sub {display:block}
.fleet #inspector {grid-column:3;grid-row:2/4;width:min(360px,35vw);align-self:start}
.fleet #inspector[data-waiting=true] dd[data-row=activity] {background:var(--ask);color:var(--ask-ink);padding:6px}
.fleet #fleet-panel button[data-waiting=true]:not([aria-pressed=true]) {background:var(--ask);color:var(--ask-ink)}
.fleet .controls[data-more=collapsed] :is(#capture-clip,#toggle-overlay) {display:none}
.fleet .bar {max-height:36dvh;overflow:auto}
.fleet #fleet-panel .machine-chip {font-size:12px}
.fleet .fl .ag .machine-chip {font-size:11px}
.fleet #fleet-panel {grid-column:3;grid-row:2/4;align-self:start;max-height:100%;overflow:auto;width:min(350px,34vw);padding:16px;box-sizing:border-box;font-size:14px;line-height:1.5;background:var(--panel-solid);overflow-wrap:anywhere;font-variant-numeric:tabular-nums;overscroll-behavior:contain}
#fleet-panel h2 {font:600 18px/1.4 var(--font-ui);letter-spacing:0;color:var(--fg)}
#fleet-project {background:var(--panel-solid);color:var(--fg);padding:6px;border:1px solid var(--line);border-radius:7px;width:100%;font:600 15px var(--font-ui);min-height:44px}
#fleet-panel p {text-wrap:pretty;margin:6px 0 12px}

#fleet-panel div {display:grid;gap:6px;grid-template-columns:minmax(0,1fr)}
#fleet-panel div+div {margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
#fleet-panel button {text-align:left;cursor:pointer;font:inherit;min-height:44px;overflow-wrap:anywhere}
#fleet-panel button:hover {border-color:var(--accent)}
#fleet-panel span {display:block;font-size:13px}
.fleet :focus-visible {outline:3px solid var(--accent);outline-offset:2px}
body:has(#hud.fleet) #replay-scrubber {display:none!important}
.machine-chip {display:inline-block;vertical-align:middle;flex:none;padding:2px 5px;border-radius:4px;background:#194aa5;color:white;font:700 11px/1.2 var(--font-mono);letter-spacing:.02em}
.machine-chip[data-color=purple] {background:#6b36a4}
.machine-chip[data-color=teal] {background:#00665f}
.machine-chip[data-color=amber] {background:#924700}
#fleet-panel .machine-chip {margin-right:6px}
.fleet .fl .ag[data-chips] {display:flex;gap:3px;flex-wrap:wrap;white-space:normal}
.fleet .fl .ag .machine-chip {padding:1px 3px}
.stack:has(.tag[data-waiting=true]) {bottom:30px}
.tag[data-waiting=true] {background:var(--ask);color:var(--ask-ink);border-color:var(--ask-line)}
.tag:has(.machine-chip) :is(.ab,span) {font-size:11px}
.tag:has(.machine-chip) {padding-left:3px;border-radius:7px;gap:4px}
.tag:has(.machine-chip) :is(i,b), .tag.compact:not(:hover,:focus) span {display:none}
@media(max-width:720px){
body:has(#hud.fleet) .sign, .tag:has(.machine-chip) span {display:none}
.fleet .fl:not(.all) {min-width:175px}
.fleet #fleet-panel {grid-column:1;grid-row:4;width:100%;max-height:43dvh;padding:10px}
.fleet #fleet-panel h2 {font-size:15px;margin:0 0 6px}
.fleet #fleet-panel p {font-size:13px;margin:4px 0 8px}
.fleet #fleet-panel button {padding:6px 8px}
.fleet #fleet-panel button[data-waiting=true] span {font-size:12px}
.fleet .controls :is(button,select) {min-height:44px}
.fleet .bar {max-height:33dvh;overflow:auto}
#hud.fleet #inspector {grid-column:1;grid-row:4;width:100%;max-height:40dvh}
#hud.fleet:has(#legend:not([hidden])) :is(#inspector,#fleet-panel,#log) {display:none!important}
.fleet .controls[data-more=collapsed] :is(#toggle-log,#pip-open) {display:none}
.fleet #legend {max-height:42dvh}
.fleet #floors {max-height:12dvh}
}`;
