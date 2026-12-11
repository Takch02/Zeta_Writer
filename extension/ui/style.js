(() => {
  ZW.styles = `
  :host {all:initial;display:block;flex:0 0 auto;width:100%;box-sizing:border-box;position:relative;
    color-scheme:dark;--bg:#202126;--edge:#38393f;--fg:#f2f2f6;--sub:#a9aab6;--active:#c8baff;
    --tone:#39334c;--hover:#303138;--field:#17181d;--mint:#91e6ca;color:var(--fg);
    font: 13px/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;
    letter-spacing:-.025em;text-align:left;z-index:5}
  :host([data-light]) {color-scheme:light;--bg:#fff;--edge:#e3e3ed;--fg:#1d1d29;--sub:#65667a;--active:#6246cf;
    --tone:#ece7ff;--hover:#f3f2f9;--field:#f6f6fa;--mint:#11765d}
  *{box-sizing:border-box} [hidden]{display:none!important}
  button,input,textarea {font:inherit;letter-spacing:inherit;color:inherit}
  button{border:0;cursor:pointer;padding:0;background:none;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:28px;border-radius:8px}
  button:hover{background:var(--hover);color:var(--fg)}
  button:focus-visible,input:focus,textarea:focus{outline:2px solid var(--active);outline-offset:-2px}
  svg{flex:none;width:16px;height:16px}
  .bar{display:flex;align-items:center;container-type:inline-size;gap:3px;padding:4px 10px 1px;color:var(--sub)}
  .bar button{font-weight:600;font-size:12px;padding:0 8px;white-space:nowrap}
  kbd{font:11px/16px ui-monospace,monospace;color:inherit;border:1px solid color-mix(in srgb,currentColor 27%, transparent);padding:0 4px;border-radius:5px}
  button.active,.bar .mark {color:var(--active);background:var(--tone)}
  .bar .mark{gap:6px;padding:0 6px 0 8px}
  .bar .mark-label{display:inline-flex;align-items:center;gap:2px;font-weight:650}
  .bar .mark-label svg{width:10px;height:10px}
  .bar .mark-label path{stroke-width:3.4}
  .bar .mark kbd{background:var(--bg);border-color:transparent}
  .bar .mark:hover{box-shadow:inset 0 0 0 1px var(--active)}
  .bar .mark.active{background:var(--active);color:var(--field)}
  .bar .mark.active kbd{color:var(--active);background:var(--field)}
  .bar .mark.active:hover{box-shadow:inset 0 0 0 1px var(--fg)}
  .bar .mark.active:focus-visible{outline-color:var(--field)}
  .bar .end{margin-left:auto}
  .panel,.tip{position:absolute;bottom:calc(100% + 4px);left:9px;right:9px;background:var(--bg);border:1px solid var(--edge);
    border-radius:17px;box-shadow:0 12px 35px #0003,0 2px 8px #0002;overflow:hidden;display:flex;flex-direction:column;
    max-height:min(430px,56vh)}
  .head,.foot,.row,.line{display:flex;align-items:center;gap:7px}
  .head{padding:10px 14px 8px;border-bottom:1px solid var(--edge);font-size:14px;font-weight:700}
  .head,.foot,.reader-actions{flex:none}
  .head span{flex:1;min-width:0;overflow-wrap:anywhere;line-height:1.4;max-height:4.2em;overflow:auto}
  .head button{width:28px;flex:none;color:var(--sub)}
  .head .back{order:-2;width:auto;font-size:12px;padding:0 8px 0 4px;gap:2px;background:var(--hover)}
  .foot{padding:8px 14px;border-top:1px solid var(--edge);font-size:11px;color:var(--sub);overflow-wrap:anywhere}
  .rows,.bio{min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
  .rows{padding:5px}
  .rows.direct{display:contents}
  .row{border-radius:11px;gap:4px;padding-right:8px}
  .row:hover{background:var(--hover)}
  .row.selected{background:var(--tone);color:var(--active)}
  .item{display:flex;flex:1;min-width:0;gap:9px;justify-content:flex-start;text-align:left;padding:10px 4px 10px 9px}
  .item:hover{background:none}
  .item>svg{width:18px;height:18px;color:var(--active)}
  .item:hover>svg{transform:translateX(2px)}
  .item b{font-size:13.5px;overflow-wrap:anywhere}
  .avatar{display:grid;place-items:center;border-radius:50%;flex:0 0 30px;height:30px;font-weight:700;color:var(--mint);background:color-mix(in srgb,var(--mint) 12%, transparent)}
  .copy{min-width:0;flex:1;display:flex;align-items:baseline;gap:0 7px;flex-wrap:wrap}
  .item .copy em.cue{display:inline-block;border-radius:5px;padding:1px 6px;color:var(--mint);
    background:color-mix(in srgb,var(--mint) 9%,transparent);font-weight:600;vertical-align:1px}
  .copy .excerpt{flex-basis:100%}
  .copy b em{font-size:10.5px}.copy b em.basics{font-size:11.5px;letter-spacing:0}
  .excerpt{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:normal;overflow-wrap:anywhere;word-break:keep-all;color:var(--sub);font-size:12.5px;line-height:1.52;margin-top:3px}
  .item em{font-size:11px;color:var(--sub);font-style:normal;margin-left:7px;font-weight:400}
  .head .roster-title{order:-1}
  .search{width:40%;max-width:165px;min-width:70px;border:1px solid var(--edge);background:var(--field);padding:5px 9px;border-radius:8px;font-weight:400;font-size:12px}
  .count.fresh:after{content:'';display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--mint);margin:0 1px 2px 5px}
  .item .badge{color:var(--mint);font-weight:600}
  .bio{padding:13px 17px 18px;line-height:1.72;font-size:14px;overflow-wrap:anywhere;word-break:keep-all;user-select:text;cursor:text}
  .bio:focus{outline:none}
  .bio:focus-visible{box-shadow:inset 0 0 0 1px var(--edge)}
  .bio .source{color:var(--mint);font-size:11px;font-weight:600;letter-spacing:.02em;margin-bottom:7px}
  .part{display:grid;grid-template-columns:minmax(54px,19%) minmax(0,1fr);gap:9px}
  .part+.part{margin-top:11px;padding-top:11px;border-top:1px solid var(--edge)}
  .term{font-size:12px;line-height:1.6;color:var(--active);padding-top:2px}
  .part.stacked{grid-template-columns:minmax(0,1fr);gap:4px}
  .part.stacked .term{padding-top:0;word-break:keep-all}
  .description,.original{white-space:pre-wrap}
  .original{line-height:1.85}
  .original strong{color:var(--active);font-weight:700}
  .source-bullet::before{content:'• ';color:var(--active)}
  .bullets{margin:0;padding-inline-start:1.2em;list-style:disc}
  .bullet::marker{color:var(--active)}
  .bullet+.bullet{margin-top:4px}
  .bio .source{display:flex;align-items:center;justify-content:space-between;gap:10px}
  .switch-view{font-size:11px;background:var(--hover);color:var(--active);padding:3px 9px}
  .description:only-child{grid-column:1/-1}
  .reader-actions{display:flex;justify-content:center;align-items:center;gap:7px;padding:8px 13px;border-top:1px solid var(--edge)}
  .nav{width:30px;height:30px;background:var(--hover)}
  .nav:hover{color:var(--active);background:var(--tone)}
  .page{color:var(--sub);font-size:12px;font-variant-numeric:tabular-nums}
  @media(max-width:340px){.avatar{display:none}.part{display:block}.term{display:block;margin-bottom:4px}.item{gap:3px}.bio{padding:10px 13px}}
  .empty{color:var(--sub);padding:18px;text-align:center;line-height:1.7}
  .count{border-radius:7px;background:var(--hover);padding:1px 5px;color:var(--active);font-size:11px}
  .state{font-size:11px;color:var(--active);margin-left:5px;white-space:nowrap}
  .row.self{border:1px solid var(--edge);margin-bottom:5px}
  .row.self .avatar{color:var(--active);background:var(--tone)}
  .row.self em{color:var(--mint)}
  .state{color:var(--sub);overflow:hidden;text-overflow:ellipsis}
  @media(max-width:390px){.bar .mark{gap:4px;padding:0 5px}.bar .mark-label{gap:1px}}
  @media(max-width:325px){.bar .mark kbd,.bar .count{display:none}}
  .toast{position:absolute;bottom:calc(100% + 4px);right:9px;left:9px;margin:auto;width:fit-content;
    border:1px solid var(--edge);border-radius:10px;padding:7px 14px;background:var(--bg);box-shadow:0 3px 12px #0002;z-index:10}
  .tip{position:fixed;right:auto;bottom:auto;width:min(300px,92vw);padding:14px;pointer-events:none;color:var(--fg);font-size:13px;line-height:1.65;overflow-wrap:anywhere}
  .tip strong{font-size:15px}.tip small{color:var(--mint);font-weight:600}.tip .line{margin-bottom:4px}
  @media(max-width:370px){.bar{gap:0;padding:3px 5px}.bar button{padding:0 6px;font-size:11px}.bar kbd{font-size:10px}}
  @media(max-width:300px){.bar button kbd{display:none}}
  .advance-hint{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:1px 8px;
    margin-left:5px;min-width:0;line-height:14px;white-space:nowrap;cursor:default}
  .advance-label{display:inline-flex;align-items:center;gap:5px;color:var(--fg);font-size:12px;font-weight:600}
  .advance-label::before{content:'';width:8px;height:10px;background:var(--active);
    clip-path:polygon(0 0,100% 50%,0 100%)}
  .advance-keys{display:inline-flex;align-items:center;gap:3px;letter-spacing:0;font-size:11px}
  .advance-keys kbd{background:var(--tone);color:var(--active);font:600 11px/17px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
    padding:0 5px;border:1px solid color-mix(in srgb,var(--active) 32%,transparent);border-radius:5px}
  @container (max-width:435px){
    .advance-hint{flex-direction:column;flex-wrap:nowrap;gap:1px;margin-left:3px}
    .advance-label{font-size:11px;line-height:13px;gap:4px}
    .advance-label::before{width:6px;height:8px}
    .advance-keys kbd{font-size:10px;line-height:12px;padding:0 4px;border-radius:4px}
  }
  @container (max-width:270px){
    .bar button kbd,.bar .count{display:none}
    .advance-label::before{display:none}
  }
  `;
})();
