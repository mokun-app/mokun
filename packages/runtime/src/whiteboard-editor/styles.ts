/**
 * Editor chrome styles, scoped to the editor's shadow root. Board contents use
 * WHITEBOARD_BOARD_CSS from the renderer, so the live board and the saved
 * file look the same.
 */

export const EDITOR_CSS = `
:host{all:initial;display:block;position:relative;width:100%;height:100%;}
.wb{
  --accent:#c27a36;--accent-soft:rgba(194,122,54,.14);--accent-ring:rgba(194,122,54,.3);
  --bg:#fffdf9;--panel:#fffdf9;--muted-bg:#f3eee7;--ink:#241c15;--ink2:#5a4d42;--muted:#8d8074;
  --line:rgba(70,48,28,.13);--shadow:0 12px 32px -10px rgba(40,24,12,.28),0 2px 6px rgba(40,24,12,.08);
  --canvas:#f4f0e8;--dot:rgba(90,62,40,.12);--grid-dot:rgba(90,62,40,.3);--danger:#cf4336;--ok:#3f9a55;
  position:absolute;inset:0;overflow:hidden;color:var(--ink);
  font:13px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Inter,Roboto,sans-serif;
  -webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none;outline:none;
}
.wb[data-scheme="dark"]{
  --bg:#262320;--panel:#2b2825;--muted-bg:#34302c;--ink:#f3eee8;--ink2:#cfc5ba;--muted:#a3988d;
  --line:rgba(255,255,255,.12);--shadow:0 14px 36px -10px rgba(0,0,0,.6),0 2px 6px rgba(0,0,0,.4);
  --dot:rgba(255,255,255,.07);--grid-dot:rgba(255,255,255,.2);
}
.wb *{box-sizing:border-box;}
.wb button{font:inherit;color:inherit;}
.wb svg{display:block;}
.wb-viewport{position:absolute;inset:0;overflow:hidden;background:var(--canvas);touch-action:none;
  background-image:radial-gradient(circle,var(--dot) .9px,transparent 1.2px);}
.wb-board{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform;}
.wb-board [data-mokun-id],.wb-board [data-mokun-frame]{cursor:default;}
.wb-board a{cursor:pointer;}
.wb-viewport.is-grid{background-image:radial-gradient(circle,var(--grid-dot) 1.1px,transparent 1.4px);}
.wb-overlay{position:absolute;inset:0;pointer-events:none;}
.wb-sel{position:absolute;border:2px solid var(--accent);border-radius:6px;pointer-events:none;}
.wb-sel.is-group{border-style:dashed;}
.wb-hover{position:absolute;border:1.5px solid var(--accent);opacity:.45;border-radius:6px;}
.wb-handle{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;background:#fff;border:2px solid var(--accent);
  border-radius:6px;box-shadow:0 1px 3px rgba(20,12,4,.25);pointer-events:auto;}
.wb-link-dot{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:var(--accent);
  border:2px solid #fff;box-shadow:0 1px 3px rgba(20,12,4,.3);pointer-events:auto;cursor:crosshair;opacity:.9;
  display:flex;align-items:center;justify-content:center;color:#fff;font:700 0/1 -apple-system,sans-serif;
  transition:transform .12s ease-out,opacity .12s;}
.wb-link-dot::after{content:"+";}
.wb-link-dot:hover,.wb-link-dot.is-hot{transform:scale(1.65);opacity:1;font-size:9px;}
.wb-anchor{position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#fff;
  border:2px solid var(--accent);pointer-events:none;transition:transform .1s ease-out;}
.wb-anchor.is-active{background:var(--accent);transform:scale(1.35);box-shadow:0 0 0 4px var(--accent-ring);}
.wb-target{position:absolute;border:2px solid var(--accent);border-radius:8px;background:var(--accent-soft);pointer-events:none;}
.wb-end-handle{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#fff;
  border:2px solid var(--accent);box-shadow:0 1px 3px rgba(20,12,4,.3);pointer-events:auto;cursor:move;
  transition:transform .1s ease-out;}
.wb-end-handle:hover{transform:scale(1.25);}
.wb-end-handle.is-free{background:var(--accent);border-color:#fff;}
.wb-rotate{position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:#fff;border:2px solid var(--accent);
  box-shadow:0 1px 3px rgba(20,12,4,.25);pointer-events:auto;cursor:grab;display:flex;align-items:center;justify-content:center;}
.wb-rotate::after{content:"";width:7px;height:7px;border:2px solid var(--accent);border-top-color:transparent;border-radius:50%;}
.wb-mid{position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#fff;border:1.5px solid var(--accent);
  pointer-events:auto;cursor:move;opacity:.85;transition:transform .1s;}
.wb-mid:hover{transform:scale(1.35);opacity:1;}
.wb-bend{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:var(--accent);border:2px solid #fff;
  box-shadow:0 1px 3px rgba(20,12,4,.3);pointer-events:auto;cursor:move;}
.wb-reactions{position:absolute;display:flex;gap:4px;transform:translate(4px,-50%);pointer-events:none;}
.wb-reaction{display:inline-flex;align-items:center;gap:3px;height:24px;padding:0 7px 0 5px;border-radius:12px;border:1px solid var(--line);
  background:var(--panel);box-shadow:0 1px 3px rgba(20,12,4,.15);font-size:13px;cursor:pointer;pointer-events:auto;color:var(--ink);}
.wb-reaction b{font-size:11px;font-weight:700;color:var(--ink2);}
.wb-reaction:hover{border-color:var(--accent);}
.wb-found{position:absolute;border:2px dashed #f2a33a;border-radius:8px;pointer-events:none;}
.wb-found.is-current{border-style:solid;box-shadow:0 0 0 4px rgba(242,163,58,.3);}
.wb-lock{position:absolute;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:11px;background:var(--panel);color:var(--ink2);
  border:1px solid var(--line);box-shadow:0 1px 3px rgba(20,12,4,.2);display:flex;align-items:center;justify-content:center;pointer-events:none;}
.wb-eraser{position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:1.5px solid var(--ink2);
  background:rgba(255,255,255,.5);pointer-events:none;}
.wb-search{left:50%;top:64px;transform:translateX(-50%);display:flex;align-items:center;gap:4px;padding:5px;border-radius:14px;width:min(420px,calc(100% - 28px));}
.wb-search .wb-input{flex:1;height:30px;}
.wb-search-count{min-width:58px;text-align:center;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums;}
.wb-emoji-grid{display:grid;grid-template-columns:repeat(4,36px);gap:2px;}
.wb-emoji-grid.is-wide{grid-template-columns:repeat(6,36px);}
.wb-emoji{width:36px;height:36px;border:0;border-radius:10px;background:transparent;font-size:20px;cursor:pointer;line-height:1;
  font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif;}
.wb-emoji:hover,.wb-emoji.is-active{background:var(--muted-bg);}
.wb-card-form{width:260px;}
.wb-card-form .wb-field{min-height:64px;}
.wb-halo{opacity:.3;}
.wb-halo-hover{opacity:.18;}
.wb-marquee{position:absolute;border:1.5px solid var(--accent);background:var(--accent-soft);border-radius:4px;}
.wb-guide{position:absolute;background:#e0501a;pointer-events:none;}
.wb-ghost{position:absolute;border:1.5px dashed var(--accent);background:var(--accent-soft);border-radius:8px;}
.wb-vote{position:absolute;min-width:24px;height:24px;padding:0 7px;border-radius:12px;background:#2f6fde;color:#fff;
  font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.25);
  transform:translate(-50%,-50%);}
.wb-pin{position:absolute;width:30px;height:30px;margin-top:-30px;border-radius:15px 15px 15px 4px;background:var(--accent);
  color:#fff;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;
  box-shadow:0 4px 12px rgba(20,12,4,.24);pointer-events:auto;cursor:pointer;transform-origin:0 100%;transition:transform .12s;}
.wb-pin:hover{transform:scale(1.1);}
.wb-pin.is-active{transform:scale(1.14);box-shadow:0 0 0 4px var(--accent-ring),0 6px 16px rgba(20,12,4,.3);}
.wb-pin.is-mokun{background:#2f6fde;}
.wb-pin.is-muted{background:var(--muted);}
.wb-editor-field{position:absolute;margin:0;padding:0;border:0;outline:none;box-shadow:none;border-radius:0;resize:none;
  overflow:hidden;background:transparent;color:inherit;pointer-events:auto;user-select:text;-webkit-user-select:text;
  line-height:1.3;white-space:pre-wrap;overflow-wrap:break-word;word-break:normal;caret-color:currentColor;
  font-kerning:normal;-webkit-font-smoothing:antialiased;appearance:none;-webkit-appearance:none;}
.wb-editor-field::placeholder{color:currentColor;opacity:.38;}
.wb-editor-field.is-rich{display:block;cursor:text;}
.wb-editor-field.is-rich.is-empty::before{content:attr(data-placeholder);opacity:.38;pointer-events:none;}
.wb-editor-field.is-rich a{color:inherit;text-decoration:underline;}
.wb-editor-field.is-cell,.wb-editor-field.is-card{background:#fff;border-radius:3px;box-shadow:0 0 0 2px var(--accent-ring);}
.wb-editor-field::selection{background:var(--accent-ring);}
.wb-editor-field.is-pill{padding:3px 8px;border-radius:9px;background:var(--panel);color:var(--ink);
  outline:2px solid var(--accent);outline-offset:0;box-shadow:var(--shadow);}
.wb-surface{position:absolute;background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);
  pointer-events:auto;}
.wb-rail{left:14px;top:50%;transform:translateY(-50%);padding:6px;display:flex;flex-direction:column;gap:4px;}
.wb-bar{display:flex;align-items:center;gap:2px;padding:4px;border-radius:14px;}
.wb-btn{width:36px;height:36px;border:0;padding:0;border-radius:11px;background:transparent;color:var(--ink2);cursor:pointer;
  display:flex;align-items:center;justify-content:center;transition:background .1s,color .1s;flex:none;position:relative;}
.wb-btn:hover{background:var(--muted-bg);color:var(--ink);}
.wb-btn.is-active{background:var(--accent-soft);color:var(--accent);}
.wb-btn.is-danger:hover{background:rgba(207,67,54,.1);color:var(--danger);}
.wb-btn:disabled{opacity:.35;cursor:default;background:transparent;}
.wb-btn.is-small{width:28px;height:28px;border-radius:8px;}
.wb-badge{position:absolute;top:-3px;right:-3px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:var(--accent);
  color:#fff;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;border:1.5px solid var(--panel);}
.wb-sep{width:1px;height:22px;background:var(--line);margin:0 3px;flex:none;}
.wb-rail .wb-sep{width:22px;height:1px;margin:3px auto;}
.wb-text-btn{height:32px;padding:0 12px;border-radius:10px;border:0;background:transparent;cursor:pointer;font-weight:500;
  color:var(--ink2);white-space:nowrap;}
.wb-text-btn:hover{background:var(--muted-bg);color:var(--ink);}
.wb-primary{height:32px;padding:0 14px;border-radius:16px;border:0;background:var(--accent);color:#fff;font-weight:600;cursor:pointer;
  white-space:nowrap;display:inline-flex;align-items:center;gap:6px;}
.wb-primary:hover{filter:brightness(1.07);}
.wb-primary:disabled{opacity:.45;cursor:default;filter:none;}
.wb-status{display:flex;align-items:center;gap:8px;padding:0 12px;height:38px;border-radius:19px;color:var(--ink2);font-weight:500;}
.wb-dot{width:7px;height:7px;border-radius:4px;background:var(--ok);flex:none;}
.wb-dot.is-dirty{background:var(--accent);}.wb-dot.is-error{background:var(--danger);}
.wb-pop{position:absolute;padding:8px;border-radius:14px;display:flex;gap:4px;z-index:5;}
.wb-shape-grid{display:grid;grid-template-columns:repeat(4,36px);}
.wb-pop-col{flex-direction:column;align-items:stretch;gap:8px;}
.wb-pop-label{font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;padding:0 4px;}
.wb-seg{display:flex;gap:2px;padding:2px;border-radius:11px;background:var(--muted-bg);}
.wb-seg .wb-btn{width:32px;height:30px;border-radius:9px;}
.wb-seg .wb-btn.is-active{background:var(--panel);color:var(--accent);box-shadow:0 1px 2px rgba(20,12,4,.12);}
.wb-ring-btn span{background:transparent !important;border-width:3px !important;}
.wb-menu{position:absolute;min-width:210px;padding:6px;border-radius:12px;z-index:20;display:flex;flex-direction:column;}
.wb-menu button{display:flex;align-items:center;gap:10px;width:100%;height:32px;padding:0 10px;border:0;border-radius:8px;
  background:transparent;cursor:pointer;text-align:left;color:var(--ink);}
.wb-menu button:hover{background:var(--muted-bg);}
.wb-menu button.is-danger{color:var(--danger);}
.wb-menu .wb-key{margin-left:auto;color:var(--muted);font-size:11px;}
.wb-menu hr{border:0;border-top:1px solid var(--line);margin:4px 2px;}
.wb-swatches{display:grid;grid-template-columns:repeat(6,26px);gap:8px;padding:4px;}
.wb-swatch{width:26px;height:26px;border-radius:13px;border:1px solid var(--line);cursor:pointer;padding:0;}
.wb-swatch.is-active{box-shadow:0 0 0 2px var(--panel),0 0 0 4px var(--accent);}
.wb-color-btn{width:36px;height:36px;border:0;background:transparent;border-radius:11px;cursor:pointer;display:flex;
  align-items:center;justify-content:center;}
.wb-color-btn:hover{background:var(--muted-bg);}
.wb-color-btn span{width:20px;height:20px;border-radius:10px;border:1px solid var(--line);}
.wb-glyph{width:32px;height:36px;border:0;border-radius:10px;background:transparent;cursor:pointer;color:var(--ink2);
  font:600 15px Georgia,serif;}
.wb-glyph:hover{background:var(--muted-bg);color:var(--ink);}
.wb-glyph.is-active{background:var(--accent-soft);color:var(--accent);}
.wb-select{height:32px;border-radius:10px;border:0;background:transparent;color:var(--ink);padding:0 8px;font:inherit;cursor:pointer;
  display:inline-flex;align-items:center;gap:6px;min-width:44px;font-variant-numeric:tabular-nums;}
.wb-caret{width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-top:5px solid var(--muted);}
.wb-font span:first-child{font-size:15px;font-weight:600;min-width:22px;text-align:center;}
.wb-link-pop{width:300px;}
.wb-link-row{display:flex;align-items:center;gap:6px;}
.wb-link-row .wb-primary{height:30px;}
.wb-text-btn.is-danger{color:var(--danger);}
.wb-menu.is-compact{min-width:112px;max-height:300px;overflow:auto;}
.wb-menu.is-compact button{height:28px;font-variant-numeric:tabular-nums;}
.wb-select:hover{background:var(--muted-bg);}
.wb-panel{width:312px;max-height:calc(100% - 120px);display:flex;flex-direction:column;border-radius:18px;overflow:hidden;}
.wb-panel-head{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;border-bottom:1px solid var(--line);font-weight:650;}
.wb-panel-head .wb-count{color:var(--muted);font-weight:600;font-size:12px;}
.wb-panel-body{overflow:auto;padding:8px;display:flex;flex-direction:column;gap:6px;}
.wb-panel-foot{padding:12px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:8px;}
.wb-hint{color:var(--muted);font-size:11.5px;}
.wb-row{display:flex;gap:10px;align-items:flex-start;padding:10px;border-radius:13px;cursor:pointer;}
.wb-row:hover{background:var(--muted-bg);}
.wb-row.is-active{background:var(--accent-soft);}
.wb-row-badge{flex:none;width:24px;height:24px;border-radius:12px 12px 12px 3px;background:var(--accent);color:#fff;font-size:11px;
  font-weight:700;display:flex;align-items:center;justify-content:center;}
.wb-row-badge.is-mokun{background:#2f6fde;}.wb-row-badge.is-muted{background:var(--muted);}
.wb-row-main{flex:1;min-width:0;}
.wb-row-sub{color:var(--muted);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wb-row-text{white-space:pre-wrap;overflow-wrap:anywhere;}
.wb-row-text.is-empty{color:var(--muted);font-style:italic;}
.wb-card{position:absolute;width:300px;padding:12px;border-radius:18px;z-index:6;animation:wb-in .16s ease-out;}
@keyframes wb-in{from{opacity:0;transform:translateY(6px) scale(.98);}to{opacity:1;transform:none;}}
.wb-card textarea,.wb-field{width:100%;min-height:70px;max-height:200px;resize:none;border-radius:12px;border:1px solid var(--line);
  background:var(--muted-bg);color:var(--ink);font:inherit;padding:9px 11px;outline:none;user-select:text;-webkit-user-select:text;}
.wb-card textarea:focus,.wb-field:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-ring);background:var(--panel);}
.wb-input{height:30px;border-radius:9px;border:1px solid var(--line);background:var(--muted-bg);color:var(--ink);font:inherit;
  padding:0 9px;outline:none;width:100%;user-select:text;-webkit-user-select:text;}
.wb-input:focus{border-color:var(--accent);background:var(--panel);}
.wb-card-head{display:flex;align-items:center;gap:10px;margin-bottom:10px;}
.wb-card-foot{display:flex;align-items:center;justify-content:space-between;margin-top:10px;gap:8px;}
.wb-check{display:flex;align-items:center;gap:7px;color:var(--muted);font-size:12px;cursor:pointer;}
.wb-check input{accent-color:var(--accent);margin:0;}
.wb-frame-card{padding:10px;border-radius:14px;background:var(--muted-bg);display:flex;flex-direction:column;gap:6px;}
.wb-frame-card.is-active{box-shadow:inset 0 0 0 2px var(--accent);}
.wb-frame-title{display:flex;align-items:center;gap:2px;}
.wb-frame-title input{flex:1;min-width:0;height:28px;border:0;background:transparent;font:inherit;font-weight:650;color:var(--ink);
  border-radius:7px;padding:0 6px;outline:none;user-select:text;-webkit-user-select:text;}
.wb-frame-title input:focus{background:var(--panel);box-shadow:0 0 0 2px var(--accent-ring);}
.wb-toast{left:50%;bottom:74px;transform:translateX(-50%);padding:10px 16px;border-radius:14px;font-weight:500;max-width:80%;
  text-align:center;}
.wb-limit{display:none;left:50%;bottom:122px;transform:translateX(-50%);padding:5px 11px;border-radius:10px;
  color:var(--muted);font-size:11.5px;font-variant-numeric:tabular-nums;pointer-events:none;}
.wb-limit.is-full{color:var(--danger);font-weight:600;}
.wb-banner{left:50%;top:64px;transform:translateX(-50%);padding:8px 8px 8px 14px;border-radius:16px;display:flex;align-items:center;
  gap:10px;}
.wb-empty{left:50%;top:50%;transform:translate(-50%,-50%);padding:28px;border-radius:24px;width:min(640px,calc(100% - 48px));
  text-align:center;}
.wb-empty h2{margin:0 0 6px;font-size:20px;}
.wb-templates{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-top:18px;text-align:left;}
.wb-template{padding:14px;border-radius:14px;border:1px solid var(--line);background:var(--muted-bg);cursor:pointer;}
.wb-template:hover{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-ring);}
.wb-template b{display:block;margin-bottom:3px;}
.wb-minimap{left:14px;bottom:70px;width:200px;height:140px;border-radius:14px;overflow:hidden;cursor:pointer;}
.wb-minimap canvas{width:100%;height:100%;display:block;}
.wb-timer{left:50%;top:14px;transform:translateX(-50%);display:flex;align-items:center;gap:6px;padding:4px 4px 4px 14px;
  border-radius:19px;font:600 18px ui-monospace,SFMono-Regular,Menlo,monospace;}
.wb-timer.is-done{color:var(--danger);}
.wb-present-nav{left:50%;bottom:18px;transform:translateX(-50%);display:flex;align-items:center;gap:4px;padding:4px;border-radius:18px;}
.wb-present-nav span{padding:0 10px;font-weight:600;color:var(--ink2);min-width:110px;text-align:center;}
.wb[data-presenting] .wb-chrome > :not(.wb-present-nav):not(.wb-timer){display:none !important;}
.wb[data-readonly] .wb-edit-only{display:none;}
@media (max-width:640px){.wb-panel{width:calc(100% - 28px);}.wb-minimap{display:none;}}
`;
